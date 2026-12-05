-- Run from the terminal against the current database. All fixture writes roll back.
begin;
do $$
declare
  buyer text := 'theme_test_' || substr(md5(txid_current()::text), 1, 12);
  poor_buyer text := buyer || '_poor';
  legacy_buyer text := buyer || '_legacy';
  amethyst_buyer text := buyer || '_amethyst';
  legacy_redemption_id bigint;
  first_purchase jsonb;
  second_purchase jsonb;
begin
  insert into public.coin_accounts (username, balance)
  values (buyer, 300), (poor_buyer, 199), (legacy_buyer, 50), (amethyst_buyer, 100);
  first_purchase := public.purchase_shop_theme(buyer, 'theme_red_charcoal');
  second_purchase := public.purchase_shop_theme(buyer, 'theme_red_charcoal');
  if first_purchase->>'status' <> 'fulfilled'
    or (first_purchase->>'balance')::numeric <> 100
    or second_purchase is distinct from first_purchase
    or (select count(*) from public.shop_redemptions where username = buyer and cost = 200) <> 1
    or (select count(*) from public.coin_transactions where username = buyer and amount = -200) <> 1 then
    raise exception 'A theme purchase must fulfill immediately and charge exactly once';
  end if;
  begin
    perform public.purchase_shop_theme(poor_buyer, 'theme_red_charcoal');
    raise exception 'Expected insufficient funds rejection';
  exception when others then
    if sqlerrm <> 'Not enough coins' then raise; end if;
  end;
  if (select balance from public.coin_accounts where username = poor_buyer) <> 199
    or exists (select 1 from public.shop_redemptions where username = poor_buyer)
    or exists (select 1 from public.coin_transactions where username = poor_buyer) then
    raise exception 'A failed purchase must not charge coins or unlock the theme';
  end if;
  insert into public.shop_redemptions (username, item_key, cost, status)
  values (legacy_buyer, 'theme_red_charcoal', 100, 'fulfilled')
  returning id into legacy_redemption_id;
  if public.purchase_shop_theme(legacy_buyer, 'theme_red_charcoal') is distinct from
    jsonb_build_object('balance', 50, 'redemptionId', legacy_redemption_id, 'status', 'fulfilled') then
    raise exception 'Existing 100-coin purchases must retain ownership without another charge';
  end if;
  first_purchase := public.purchase_shop_theme(buyer, 'texture_stormlight');
  second_purchase := public.purchase_shop_theme(buyer, 'texture_stormlight');
  if first_purchase->>'status' <> 'fulfilled'
    or (first_purchase->>'balance')::numeric <> 0
    or second_purchase is distinct from first_purchase
    or (select count(*) from public.shop_redemptions
      where username = buyer and item_key = 'texture_stormlight' and cost = 100) <> 1
    or (select count(*) from public.coin_transactions where username = buyer and amount = -100) <> 1 then
    raise exception 'A texture purchase must fulfill immediately and charge 100 coins once';
  end if;
  first_purchase := public.purchase_shop_theme(amethyst_buyer, 'theme_amethyst');
  second_purchase := public.purchase_shop_theme(amethyst_buyer, 'theme_amethyst');
  if first_purchase->>'status' <> 'fulfilled'
    or (first_purchase->>'balance')::numeric <> 0
    or second_purchase is distinct from first_purchase
    or (select count(*) from public.shop_redemptions
      where username = amethyst_buyer and item_key = 'theme_amethyst' and cost = 100) <> 1
    or (select count(*) from public.coin_transactions where username = amethyst_buyer and amount = -100) <> 1 then
    raise exception 'Amethyst must cost 100 coins and charge only once';
  end if;
  if has_function_privilege('anon', 'public.purchase_shop_theme(text,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.purchase_shop_theme(text,text)', 'EXECUTE') then
    raise exception 'Purchases must be restricted to the authenticated server API';
  end if;
end;
$$;
select 'Theme and texture prices, repeat purchase, legacy ownership, insufficient funds, and permissions passed' as result;
rollback;
