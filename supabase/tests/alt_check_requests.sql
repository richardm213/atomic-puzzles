-- Run against the current database. The fixture rolls back.
begin;
do $$
declare
  buyer text := 'alt_test_' || substr(md5(gen_random_uuid()::text), 1, 12);
  request_id uuid := gen_random_uuid();
  paid jsonb;
  free jsonb;
  rejected boolean := false;
begin
  insert into public.users (id, username) overriding system value
    values (-floor(random() * 9000000000000000)::bigint, buyer);
  insert into public.coin_accounts (username, balance) values (buyer, 26);

  paid := public.request_alt_check(buyer, request_id, 'alts', array['one', 'two']);
  if paid->>'status' is distinct from 'pending' or (paid->>'balance')::numeric is distinct from 6
    or not exists (select 1 from public.shop_redemptions r
      where r.id = (paid->>'redemptionId')::bigint and r.cost = 20
        and r.item_key = 'alt_check' and r.username = buyer
        and r.request_details->'accounts' = '["one","two"]'::jsonb) then
    raise exception 'Paid request did not create a correctly priced redemption';
  end if;
  if public.request_alt_check(buyer, request_id, 'alts', array['one', 'two']) is distinct from paid
    or (select count(*) from public.coin_transactions
      where source_key = 'redemption:' || (paid->>'redemptionId') and amount = -20) <> 1 then
    raise exception 'Retry did not preserve the original charge and redemption';
  end if;

  free := public.request_alt_check(buyer, gen_random_uuid(), 'link_alt', array['one'], 'main', 'Test evidence');
  if free->>'status' is distinct from 'pending' or (free->>'balance')::numeric is distinct from 6
    or not exists (select 1 from public.shop_redemptions r
      where r.id = (free->>'redemptionId')::bigint and r.cost = 0
        and r.request_details @> '{"kind":"link_alt","aliasGroup":"main","reasoning":"Test evidence"}'::jsonb) then
    raise exception 'Free request did not retain its details without charging';
  end if;

  if exists (
    select 1 from (values (paid), (free)) as requests(result)
    where (select count(*) from public.notifications n
      where n.redemption_id = (requests.result->>'redemptionId')::bigint
        and n.recipient_username = 'seaside_tiramisu' and n.actor_username = buyer
        and n.notification_type = 'shop_redemption' and n.shop_item_key = 'alt_check'
        and n.read_at is null) <> 1
  ) then
    raise exception 'Expected one unread shop notification per request';
  end if;

  begin
    perform public.request_alt_check(buyer, gen_random_uuid(), 'alts', array['a', 'b', 'c', 'd']);
  exception when others then
    if sqlerrm not ilike '%not enough coins%' then raise; end if;
    rejected := true;
  end;
  if not rejected
    or (select count(*) from public.shop_redemptions where username = buyer) <> 2
    or (select balance from public.coin_accounts where username = buyer) <> 6 then
    raise exception 'An unaffordable request changed the queue or wallet';
  end if;

  update public.shop_redemptions
  set status = 'fulfilled', fulfilled_by = 'seaside_tiramisu', fulfilled_at = now(),
      alt_check_findings = 'Both names belong to the same player.'
  where id = (paid->>'redemptionId')::bigint and item_key = 'alt_check' and status = 'pending';
  if not found or not exists (
    select 1 from public.shop_redemptions
    where id = (paid->>'redemptionId')::bigint and username = buyer
      and status = 'fulfilled' and alt_check_findings = 'Both names belong to the same player.'
  ) then raise exception 'Findings were not saved on fulfillment'; end if;

  update public.shop_redemptions set status = 'fulfilled' where id = (paid->>'redemptionId')::bigint;
  update public.shop_redemptions set status = 'cancelled' where id = (free->>'redemptionId')::bigint;
  if (select count(*) from public.notifications
      where recipient_username = buyer and feature_key = 'alt-check-fulfilled:' || (paid->>'redemptionId')) <> 1
    or not exists (select 1 from public.notifications
      where recipient_username = buyer and feature_key = 'alt-check-fulfilled:' || (paid->>'redemptionId')
        and feature_message = 'Your alt check is complete. Both names belong to the same player.'
        and feature_path = '/shop' and read_at is null)
    or exists (select 1 from public.notifications
      where recipient_username = buyer and feature_key = 'alt-check-fulfilled:' || (free->>'redemptionId')) then
    raise exception 'Expected one unread fulfillment notification with findings and none for cancellation';
  end if;
end
$$;
rollback;
