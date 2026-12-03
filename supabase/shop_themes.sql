-- Permanent theme and texture purchases share the shop ledger and fulfill immediately.
begin;

do $$
declare
  constraint_name text;
  current_expression text;
  old_expression text;
  texture_predicate constant text := $textures$item_key in (
    'texture_stormlight', 'texture_dream_haze', 'texture_brushed_steel', 'texture_dune'
  )$textures$;
begin
  foreach constraint_name in array array['shop_redemptions_item_key_check', 'shop_redemptions_cost_check'] loop
    select pg_get_expr(conbin, conrelid) into old_expression
    from pg_constraint
    where conrelid = 'public.shop_redemptions'::regclass and conname = constraint_name;
    if old_expression is null then
      raise exception 'Missing shop constraint %', constraint_name;
    end if;
    current_expression := old_expression;
    if strpos(old_expression, 'texture_brushed_steel') = 0 then
      -- Existing Red Charcoal redemptions keep their original price.
      if strpos(old_expression, 'cost = ANY (ARRAY[100, 200])') = 0 then
        old_expression := format(
          '(item_key = ''theme_red_charcoal'' and cost in (100, 200)) or (item_key <> ''theme_red_charcoal'' and (%s))',
          old_expression
        );
      end if;
      old_expression := format(
        'case when %s then cost = 100 else (%s) end', texture_predicate, old_expression
      );
    end if;
    if strpos(old_expression, 'theme_amethyst') = 0 then
      old_expression := format(
        'case when item_key = ''theme_amethyst'' then cost = 100 else (%s) end', old_expression
      );
    end if;
    if old_expression is distinct from current_expression then
      execute format('alter table public.shop_redemptions drop constraint %I', constraint_name);
      execute format(
        'alter table public.shop_redemptions add constraint %I check (%s)',
        constraint_name, old_expression
      );
    end if;
  end loop;
  execute format(
    'create unique index if not exists shop_redemptions_texture_owned_idx on public.shop_redemptions (username, item_key) where (%s) and status = ''fulfilled''',
    texture_predicate
  );
end;
$$;

create unique index if not exists shop_redemptions_theme_owned_idx
  on public.shop_redemptions (username, item_key)
  where item_key = 'theme_red_charcoal' and status = 'fulfilled';

create unique index if not exists shop_redemptions_amethyst_owned_idx
  on public.shop_redemptions (username, item_key)
  where item_key = 'theme_amethyst' and status = 'fulfilled';

create or replace function public.purchase_shop_theme(p_username text, p_item_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  theme_cost constant integer := case
    when p_item_key = 'theme_red_charcoal' then 200
    when p_item_key in (
      'theme_amethyst', 'texture_stormlight', 'texture_dream_haze', 'texture_brushed_steel', 'texture_dune'
    ) then 100
  end;
  normalized_username text := lower(btrim(coalesce(p_username, '')));
  redemption public.shop_redemptions%rowtype;
  current_balance numeric(18, 6);
begin
  if normalized_username !~ '^[a-z0-9_-]{1,100}$' or theme_cost is null then
    raise exception 'Invalid theme purchase';
  end if;

  perform pg_advisory_xact_lock(hashtext('shop-theme:' || normalized_username || ':' || p_item_key));
  select * into redemption from public.shop_redemptions
  where username = normalized_username and item_key = p_item_key and status = 'fulfilled';
  if found then
    select balance into current_balance from public.coin_accounts where username = normalized_username;
    return jsonb_build_object('balance', coalesce(current_balance, 0), 'redemptionId', redemption.id, 'status', 'fulfilled');
  end if;

  insert into public.shop_redemptions (username, item_key, cost, status, fulfilled_at, fulfilled_by)
  values (normalized_username, p_item_key, theme_cost, 'fulfilled', now(), normalized_username)
  returning * into redemption;

  current_balance := public.apply_coin_transaction(
    normalized_username, -theme_cost::numeric, 'shop_redemption', 'redemption:' || redemption.id,
    jsonb_build_object('redemptionId', redemption.id, 'itemKey', p_item_key, 'cost', theme_cost), redemption.created_at
  );
  return jsonb_build_object('balance', current_balance, 'redemptionId', redemption.id, 'status', redemption.status);
end;
$$;

revoke all on function public.purchase_shop_theme(text, text) from public, anon, authenticated;
grant execute on function public.purchase_shop_theme(text, text) to service_role;

notify pgrst, 'reload schema';
commit;
