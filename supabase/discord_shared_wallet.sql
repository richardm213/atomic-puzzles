-- Apply after the Discord transfer and coin accounting migrations.
begin;

create table if not exists public.discord_wallet_operations (
  id uuid primary key,
  operation text not null,
  entries jsonb not null,
  status text not null check (status in ('applied', 'changed'))
);
alter table public.discord_wallet_operations enable row level security;
revoke all on public.discord_wallet_operations from public, anon, authenticated;

do $$
declare definition text;
begin
  select pg_get_expr(conbin, conrelid) into strict definition
  from pg_constraint
  where conrelid = 'public.coin_transactions'::regclass and conname = 'coin_transactions_reason_check';
  if strpos(definition, '''discord_activity''') = 0 then
    alter table public.coin_transactions drop constraint coin_transactions_reason_check;
    execute format(
      'alter table public.coin_transactions add constraint coin_transactions_reason_check
       check ((%s) or reason in (''discord_activity'', ''discord_wallet_merge''))', definition
    );
  end if;
end;
$$;

-- Seal the deposit queue before the new bot drains it and merges local wallets.
-- Legacy returns remain available to settle reservations already stored in SQLite.
revoke execute on function public.convert_discord_coins(text, uuid, integer) from service_role;
do $$
begin
  if to_regprocedure('public.add_discord_coins(text,text,uuid,integer)') is not null then
    revoke execute on function public.add_discord_coins(text, text, uuid, integer) from service_role;
  end if;
end;
$$;

create or replace function public.discord_wallet_balances()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_object_agg(links.discord_id, floor(coalesce(accounts.balance, 0))), '{}'::jsonb)
  from public.discord_coin_links links
  left join public.coin_accounts accounts using (username);
$$;

create or replace function public.apply_discord_wallet_operation(
  p_id uuid, p_operation text, p_entries jsonb
) returns text language plpgsql security definer set search_path = ''
as $$
declare
  prior public.discord_wallet_operations%rowtype;
  entry record;
  funds numeric;
  result text := 'applied';
  merging boolean := p_operation = 'merge';
begin
  if p_id is null or not coalesce(p_operation ~ '^[a-zA-Z.]{1,40}$', false)
      or jsonb_typeof(p_entries) is distinct from 'array' then
    raise exception 'Invalid Discord wallet operation';
  end if;
  if jsonb_array_length(p_entries) not between 1 and 800 then
    raise exception 'Invalid Discord wallet batch size';
  end if;

  if (select count(distinct item->>'username') from jsonb_array_elements(p_entries) item)
      <> jsonb_array_length(p_entries) then
    raise exception 'Duplicate Discord wallet accounts';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('discord-wallet:' || p_id, 0));
  select * into prior from public.discord_wallet_operations where id = p_id;
  if found then
    if (prior.operation, prior.entries) is distinct from (p_operation, p_entries) then
      raise exception 'Discord wallet ID already used';
    end if;
    return prior.status;
  end if;

  -- Keep link identities stable and take site wallet locks in a consistent order.
  lock table public.discord_coin_links in share row exclusive mode;
  if merging and exists (select 1 from public.discord_coin_transfers where delivered_at is null) then
    raise exception 'Legacy Discord deposits are still pending';
  end if;
  for entry in select * from jsonb_to_recordset(p_entries)
    as item(username text, "discordId" text, expected bigint, delta bigint) order by username
  loop
    if not exists (select 1 from public.discord_coin_links
        where username = entry.username and discord_id = entry."discordId")
        or entry.delta is null
        or (merging and (entry.expected is not null or entry.delta < 0))
        or (not merging and (entry.expected is null or
          (entry.delta < 0 and entry.expected::numeric + entry.delta < 0))) then
      raise exception 'Invalid Discord wallet entry';
    end if;

    if not merging or entry.delta <> 0 then
      insert into public.coin_accounts(username) values (entry.username) on conflict do nothing;
      select balance into strict funds from public.coin_accounts
        where username = entry.username for update;
      if not merging and floor(funds) <> entry.expected then
        result := 'changed';
        exit;
      end if;
    end if;
  end loop;

  if result = 'applied' then
    for entry in select * from jsonb_to_recordset(p_entries)
      as item(username text, "discordId" text, delta bigint) order by username
    loop
      if merging then
        update public.discord_coin_links set balance = 0 where username = entry.username;
      end if;
      if entry.delta <> 0 and public.post_coin_transaction(
        entry.username, entry.delta::numeric,
        case when merging then 'discord_wallet_merge' else 'discord_activity' end,
        'discord-wallet:' || p_id || ':' || entry.username,
        jsonb_build_object('operation', p_operation), now(), false
      ) <> entry.delta then
        raise exception 'Discord wallet credit mismatch';
      end if;
    end loop;
  end if;

  insert into public.discord_wallet_operations values (p_id, p_operation, p_entries, result);
  return result;
end;
$$;

revoke all on function public.discord_wallet_balances(),
  public.apply_discord_wallet_operation(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.discord_wallet_balances(),
  public.apply_discord_wallet_operation(uuid, text, jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
