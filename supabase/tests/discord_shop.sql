-- Run against the current database with Supabase CLI. All fixtures roll back.
begin;
do $$
declare
  token text := repeat('2', 64);
  token_hash text := encode(sha256(convert_to(token, 'UTF8')), 'hex');
  secret_id uuid;
  buyer text := 'shop_b_' || substr(md5(gen_random_uuid()::text), 1, 11);
  seller text := 'shop_s_' || substr(md5(gen_random_uuid()::text), 1, 11);
  discord text := '93' || to_char(floor(random() * 1e15), 'FM000000000000000');
  order_id text := '94' || to_char(floor(random() * 1e14), 'FM00000000000000');
  author_copy uuid := gen_random_uuid();
  listing_id uuid := gen_random_uuid();
  result jsonb;
  site_result jsonb;
  rejected boolean := false;
begin
  select id into secret_id from vault.secrets where name = 'discord_shop_sha256';
  if found then
    perform vault.update_secret(secret_id, token_hash);
  else
    perform vault.create_secret(token_hash, 'discord_shop_sha256');
  end if;
  perform set_config('request.headers', jsonb_build_object('x-discord-shop-token', token)::text, true);
  insert into public.discord_coin_links (username, discord_id, balance, refreshed_at)
    values (buyer, discord, 0, now());
  if public.buy_discord_shop_item(order_id || '0', discord, buyer, 'theme_amethyst', 100)->>'status'
    is distinct from 'site_account_required' then raise exception 'Missing site account accepted'; end if;
  insert into public.users (id, username) overriding system value values
    (-floor(random() * 9000000000000000)::bigint, buyer),
    (-floor(random() * 9000000000000000)::bigint, seller);
  insert into public.coin_accounts (username, balance) values (buyer, 5000), (seller, 0);

  result := public.buy_discord_shop_item(order_id || '1', discord, buyer, 'theme_amethyst', 100);
  site_result := public.purchase_shop_theme(buyer, 'theme_amethyst');
  if result->>'status' is distinct from 'fulfilled'
    or result->>'redemptionId' is distinct from site_result->>'redemptionId'
    then raise exception 'Website did not see the same theme unlock'; end if;
  if public.buy_discord_shop_item(order_id || '2', discord, buyer, 'theme_amethyst', 100)->>'status'
    is distinct from 'owned' then raise exception 'Owned theme was not recognized'; end if;

  result := public.buy_discord_shop_item(order_id || '3', discord, buyer, 'discord_nitro_full_month', 1200);
  if result->>'status' is distinct from 'pending'
    or not exists (select 1 from public.shop_redemptions
      where id = (result->>'redemptionId')::bigint and cost = 1200 and username = buyer)
    or not exists (select 1 from public.notifications
      where redemption_id = (result->>'redemptionId')::bigint and notification_type = 'shop_redemption')
    then raise exception 'Manual fulfillment did not match the site'; end if;
  if public.buy_discord_shop_item(order_id || '3', discord, buyer, 'discord_nitro_full_month', 1200)
    is distinct from result then raise exception 'Discord purchase retry was not idempotent'; end if;

  if public.buy_discord_shop_item(order_id || '4', discord, buyer, 'discord_nitro_full_month', 1199)->>'status'
    is distinct from 'quote_changed'
    or (select count(*) from public.shop_redemptions where username = buyer and item_key = 'discord_nitro_full_month') <> 1
    then raise exception 'Stale quote created a redemption'; end if;

  if public.buy_discord_shop_item(order_id || '9', discord, buyer, 'flowers_500', 500)->>'status'
    is distinct from 'unavailable' then raise exception 'Retired item was available'; end if;

  if public.buy_discord_shop_item(order_id || '5', discord, buyer, 'lichess_patron_month', 600)->>'status'
    is distinct from 'pending' then raise exception 'Patron request failed'; end if;
  begin
    perform public.redeem_shop_item(buyer, 'lichess_patron_month');
  exception when unique_violation then rejected := true;
  end;
  if not rejected or public.buy_discord_shop_item(
    order_id || '6', discord, buyer, 'lichess_patron_month', 600
  )->>'status' is distinct from 'patron_monthly_limit' then raise exception 'Monthly cap failed'; end if;
  if public.buy_discord_shop_item(order_id || '8', discord, buyer, 'discord_nitro_year', 4000)->>'status'
    is distinct from 'insufficient' then raise exception 'Insufficient balance was not rejected'; end if;

  insert into public.opening_copies (id, owner, title, document)
    values (author_copy, seller, 'Test opening', '{"lines":[]}');
  insert into public.opening_listings (id, author_copy_id, author, title, document, price)
    values (listing_id, author_copy, seller, 'Test opening', '{"lines":[]}', 50);
  result := public.buy_discord_shop_item(order_id || '7', discord, buyer, listing_id::text, 50, 1);
  if result->>'status' is distinct from 'fulfilled' or not exists (
    select 1 from public.opening_copies where owner = buyer and id = (result->>'openingId')::uuid
  ) then raise exception 'Opening was not copied'; end if;
  if (select balance from public.coin_accounts where username = seller) is distinct from 45
    or (select balance from public.coin_accounts where username = buyer) is distinct from 3050
    then raise exception 'Unexpected charge or missing author royalty'; end if;
end
$$;
rollback;
select 'Discord and website checkout parity verified; fixtures rolled back.' as verification;
