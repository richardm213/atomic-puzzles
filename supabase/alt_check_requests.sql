begin;

alter table public.shop_redemptions
  add column if not exists request_details jsonb not null default '{}'::jsonb,
  add column if not exists alt_check_findings text
    check (alt_check_findings is null or (
      item_key = 'alt_check' and status = 'fulfilled'
      and length(btrim(alt_check_findings, E' \t\r\n')) between 1 and 1000
    ));

-- Keep the existing shop rules and allow the correctly priced alt-check batches.
do $$
declare
  rule record;
begin
  for rule in
    select c.conname, pg_get_expr(c.conbin, c.conrelid) as expression
    from pg_constraint as c
    join pg_attribute as item on item.attrelid = c.conrelid and item.attname = 'item_key'
    where c.conrelid = 'public.shop_redemptions'::regclass and c.contype = 'c'
      and item.attnum = any(c.conkey)
  loop
    -- Preserve existing 2-coin batches while allowing up to 50 names at 10 coins each.
    if strpos(rule.expression, 'link_alt') > 0 then
      if strpos(rule.expression, 'cost <= 100)') > 0 then
        execute format('alter table public.shop_redemptions drop constraint %I', rule.conname);
        execute format('alter table public.shop_redemptions add constraint %I check (%s)',
          rule.conname, replace(rule.expression, 'cost <= 100)', 'cost <= 500)'));
      end if;
      continue;
    end if;
    execute format('alter table public.shop_redemptions drop constraint %I', rule.conname);
    execute format(
      'alter table public.shop_redemptions add constraint %I check (case when item_key = %L then case when request_details->>''kind'' = ''link_alt'' then cost = 0 else cost between 2 and 500 and mod(cost, 2) = 0 end else (%s) end)',
      rule.conname, 'alt_check', rule.expression
    );
  end loop;
end;
$$;

create unique index if not exists shop_redemptions_alt_check_request_idx
  on public.shop_redemptions (username, (request_details->>'requestId'))
  where item_key = 'alt_check';

drop function if exists public.request_alt_check(text, uuid, text, text[], text);

create or replace function public.request_alt_check(
  p_username text, p_request_id uuid, p_kind text, p_accounts text[], p_alias_group text default '',
  p_reasoning text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  username_key text := lower(btrim(coalesce(p_username, '')));
  alias_group text := case when p_kind <> 'alts' then btrim(coalesce(p_alias_group, '')) else '' end;
  reasoning text := btrim(coalesce(p_reasoning, ''), E' \t\r\n');
  free_link boolean := p_kind = 'link_alt';
  request_key text := 'alt-check:' || username_key || ':' || p_request_id;
  request_data jsonb;
  redemption public.shop_redemptions%rowtype;
  current_balance numeric;
begin
  if username_key !~ '^[a-z0-9_-]{1,100}$' or p_request_id is null
    or p_kind is null or p_kind not in ('alts', 'alias_group', 'link_alt')
    or coalesce(cardinality(p_accounts), 0) not between 1 and 50
    or alias_group !~ '^([a-zA-Z0-9_-]{1,50})?$'
    or (free_link and (alias_group = '' or alias_group = any(p_accounts) or length(reasoning) not between 1 and 1000))
    or exists (
      select 1 from unnest(p_accounts) as accounts(name)
      group by name having name is null or name !~ '^[a-zA-Z0-9_-]{1,50}$' or count(*) > 1
    ) then
    raise exception 'Invalid alt check request';
  end if;

  request_data := jsonb_build_object(
    'requestId', p_request_id, 'kind', p_kind, 'accounts', p_accounts, 'aliasGroup', alias_group
  );
  if free_link then
    request_data := request_data || jsonb_build_object('reasoning', reasoning);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(request_key, 0));
  select r.* into redemption
  from public.shop_redemptions as r
  where r.username = username_key and r.item_key = 'alt_check'
    and r.request_details->>'requestId' = p_request_id::text;
  if found then
    if redemption.request_details is distinct from request_data then
      raise exception 'Alt check request ID already used';
    end if;
  else
    insert into public.shop_redemptions (username, item_key, cost, request_details)
    values (username_key, 'alt_check', case when free_link then 0 else 10 * cardinality(p_accounts) end, request_data)
    returning * into redemption;
    if not free_link then
      perform public.apply_coin_transaction(
        username_key, -redemption.cost::numeric, 'shop_redemption', 'redemption:' || redemption.id,
        jsonb_build_object('redemptionId', redemption.id, 'itemKey', redemption.item_key, 'cost', redemption.cost),
        redemption.created_at
      );
    end if;
    insert into public.notifications (
      recipient_username, actor_username, notification_type, shop_item_key, redemption_id
    ) values ('seaside_tiramisu', username_key, 'shop_redemption', redemption.item_key, redemption.id);
  end if;

  select balance into current_balance from public.coin_accounts where username = username_key;
  return jsonb_build_object(
    'balance', coalesce(current_balance, 0), 'redemptionId', redemption.id, 'status', redemption.status
  );
end;
$$;

revoke all on function public.request_alt_check(text, uuid, text, text[], text, text) from public, anon, authenticated;
grant execute on function public.request_alt_check(text, uuid, text, text[], text, text) to service_role;

create or replace function public.notify_fulfilled_alt_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (
    recipient_username, notification_type, feature_key, feature_message, feature_path
  ) values (
    new.username, 'feature', 'alt-check-fulfilled:' || new.id,
    'Your alt check is complete. ' || new.alt_check_findings, '/shop'
  ) on conflict do nothing;
  return new;
end;
$$;

revoke all on function public.notify_fulfilled_alt_check() from public, anon, authenticated;
drop trigger if exists notify_fulfilled_alt_check on public.shop_redemptions;
create trigger notify_fulfilled_alt_check
after update of status on public.shop_redemptions
for each row
when (old.status = 'pending' and new.status = 'fulfilled'
      and new.item_key = 'alt_check' and new.alt_check_findings is not null)
execute function public.notify_fulfilled_alt_check();

notify pgrst, 'reload schema';

commit;
