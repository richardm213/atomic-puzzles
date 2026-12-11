begin;

create table if not exists public.discord_shop_receipts (
  request_id text primary key,
  discord_id text not null,
  username text not null,
  item text not null,
  quoted_price numeric not null,
  listing_version integer,
  result jsonb not null
);
alter table public.discord_shop_receipts enable row level security;
revoke all on public.discord_shop_receipts from public, anon, authenticated;

-- Enforce the website's monthly Patron limit across both checkout paths.
create unique index if not exists shop_redemptions_patron_month_idx
  on public.shop_redemptions (username, date_trunc('month', created_at at time zone 'UTC'))
  where item_key = 'lichess_patron_month' and status <> 'cancelled';

create or replace function public.buy_discord_shop_item(
  p_request_id text, p_discord_id text, p_username text, p_item text,
  p_quoted_price numeric, p_listing_version integer default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  token text := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-discord-shop-token';
  token_hash text;
  prior public.discord_shop_receipts%rowtype;
  purchase jsonb;
  result jsonb;
  listing public.opening_listings%rowtype;
  owned_opening uuid;
  charged numeric;
  violated text;
begin
  if token is null or token !~ '^[0-9a-f]{64}$' then
    raise insufficient_privilege using message = 'Invalid Discord shop credential';
  end if;
  select decrypted_secret into token_hash
    from vault.decrypted_secrets where name = 'discord_shop_sha256';
  if token_hash is distinct from encode(sha256(convert_to(token, 'UTF8')), 'hex') then
    raise insufficient_privilege using message = 'Invalid Discord shop credential';
  end if;
  if not coalesce(p_request_id ~ '^[0-9]{17,20}$', false)
    or p_quoted_price is null or p_quoted_price not between 0 and 999999999999
    or p_item is null then
    return jsonb_build_object('status', 'invalid');
  end if;
  if not exists (select 1 from public.discord_coin_links
    where discord_id = p_discord_id and username = p_username) then
    return jsonb_build_object('status', 'unlinked');
  end if;
  if not exists (select 1 from public.users where username = p_username) then
    return jsonb_build_object('status', 'site_account_required');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('discord-shop:' || p_request_id, 0));
  select * into prior from public.discord_shop_receipts where request_id = p_request_id;
  if found then
    if (prior.discord_id, prior.username, prior.item, prior.quoted_price, prior.listing_version)
      is distinct from (p_discord_id, p_username, p_item, p_quoted_price, p_listing_version) then
      return jsonb_build_object('status', 'invalid');
    end if;
    return prior.result;
  end if;

  begin
    if p_listing_version is not null then
      if p_listing_version < 1 or p_item !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        return jsonb_build_object('status', 'invalid');
      end if;
      select * into listing from public.opening_listings where id = p_item::uuid for update;
      if not found then return jsonb_build_object('status', 'unavailable'); end if;
      if listing.author = p_username then
        owned_opening := listing.author_copy_id;
      else
        select id into owned_opening from public.opening_copies
          where owner = p_username and source_listing_id = listing.id;
      end if;
      if owned_opening is not null then
        return jsonb_build_object('status', 'owned', 'openingId', owned_opening);
      end if;
      purchase := public.opening_command(p_username, 'buy', jsonb_build_object(
        'id', listing.id, 'version', p_listing_version, 'quotedPrice', p_quoted_price
      ));
      result := jsonb_build_object('status', 'fulfilled', 'openingId', purchase->>'id');
    else
      if p_item in ('theme_red_charcoal', 'theme_amethyst') then
        -- Reuse the website's ownership lock before checking whether any charge is needed.
        perform pg_advisory_xact_lock(hashtext('shop-theme:' || p_username || ':' || p_item));
        if p_username = 'sichuan_liangfen' or exists (
          select 1 from public.shop_redemptions
          where username = p_username and item_key = p_item and status = 'fulfilled'
        ) then
          return jsonb_build_object('status', 'owned');
        end if;
        purchase := public.purchase_shop_theme(p_username, p_item);
      elsif p_item in ('discord_nitro_month', 'discord_nitro_year', 'discord_nitro_full_month',
                       'discord_nitro_full_year', 'flowers_500', 'lichess_patron_month') then
        purchase := public.redeem_shop_item(p_username, p_item);
      else
        return jsonb_build_object('status', 'unavailable');
      end if;
      select cost into strict charged from public.shop_redemptions
        where id = (purchase->>'redemptionId')::bigint and username = p_username;
      if charged is distinct from p_quoted_price then
        raise exception 'Shop price changed';
      end if;
      result := jsonb_build_object(
        'status', purchase->>'status', 'redemptionId', purchase->'redemptionId'
      );
    end if;
  exception
    when unique_violation then
      get stacked diagnostics violated = constraint_name;
      if violated = 'shop_redemptions_patron_month_idx' then
        return jsonb_build_object('status', 'patron_monthly_limit');
      end if;
      raise;
    when raise_exception then
      if sqlerrm = 'Not enough coins' then return jsonb_build_object('status', 'insufficient'); end if;
      if sqlerrm in ('Opening or price changed', 'Shop price changed') then
        return jsonb_build_object('status', 'quote_changed');
      end if;
      raise;
  end;

  insert into public.discord_shop_receipts
    (request_id, discord_id, username, item, quoted_price, listing_version, result)
    values (p_request_id, p_discord_id, p_username, p_item, p_quoted_price, p_listing_version, result);
  return result;
end;
$$;

revoke all on function public.buy_discord_shop_item(text,text,text,text,numeric,integer)
  from public, anon, authenticated;
grant execute on function public.buy_discord_shop_item(text,text,text,text,numeric,integer) to anon;
notify pgrst, 'reload schema';
commit;
