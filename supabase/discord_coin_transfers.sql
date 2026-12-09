begin;

create table if not exists public.discord_coin_links (
  username text primary key check (username ~ '^[a-z0-9_-]{1,50}$'),
  discord_id text not null unique check (discord_id ~ '^[0-9]{17,20}$'),
  balance bigint not null check (balance >= 0),
  refreshed_at timestamptz not null
);

create table if not exists public.discord_coin_transfers (
  id uuid primary key,
  username text not null,
  discord_id text not null,
  amount integer not null check (amount > 0),
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);

create index if not exists discord_coin_transfers_pending
  on public.discord_coin_transfers (created_at, id) where delivered_at is null;

alter table public.discord_coin_links enable row level security;
alter table public.discord_coin_transfers enable row level security;
revoke all on public.discord_coin_links, public.discord_coin_transfers from public, anon, authenticated;
grant select on public.discord_coin_links to service_role;

create or replace function public.convert_discord_coins(p_username text, p_id uuid, p_amount integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  site_balance numeric;
  recipient text;
  transfer public.discord_coin_transfers;
begin
  if p_id is null or p_amount is null or p_amount < 1 then
    raise exception 'Enter a positive whole number of coins';
  end if;

  select balance into site_balance
  from public.coin_accounts where username = p_username for update;

  select * into transfer from public.discord_coin_transfers where id = p_id;
  if found then
    if transfer.username <> p_username or transfer.amount <> p_amount then
      raise exception 'Transfer ID already used';
    end if;
  else
    select discord_id into recipient from public.discord_coin_links
    where username = p_username and refreshed_at > now() - interval '2 minutes' for share;
    if recipient is null then
      raise exception 'Your Discord link is unavailable';
    end if;
    if coalesce(site_balance, 0) < p_amount then
      raise exception 'Not enough coins';
    end if;

    insert into public.discord_coin_transfers (id, username, discord_id, amount)
    values (p_id, p_username, recipient, p_amount)
    returning * into transfer;
    site_balance := public.apply_coin_transaction(
      p_username, -(p_amount::numeric), 'shop_redemption', 'discord-coins:' || p_id,
      jsonb_build_object('itemKey', 'discord_coins', 'transferId', p_id)
    );
  end if;
  return jsonb_build_object('balance', site_balance, 'delivered', transfer.delivered_at is not null);
end;
$$;

create or replace function public.sync_discord_coins(p_links jsonb, p_delivered uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Replace the private snapshot atomically so relinking cannot misdirect a transfer.
  lock table public.discord_coin_links in share row exclusive mode;
  delete from public.discord_coin_links as existing
  where not exists (
    select 1 from jsonb_to_recordset(p_links) as link(username text, "discordId" text)
    where link.username = existing.username and link."discordId" = existing.discord_id
  );
  insert into public.discord_coin_links (username, discord_id, balance, refreshed_at)
  select username, "discordId", balance, now()
  from jsonb_to_recordset(p_links) as link(username text, "discordId" text, balance bigint)
  on conflict (username) do update set
    balance = excluded.balance,
    refreshed_at = excluded.refreshed_at;

  update public.discord_coin_transfers set delivered_at = now()
  where id = any(p_delivered) and delivered_at is null;

  return coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'discordId', discord_id, 'amount', amount)
      order by created_at, id)
    from (
      select id, discord_id, amount, created_at from public.discord_coin_transfers
      where delivered_at is null order by created_at, id limit 50
    ) pending
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.convert_discord_coins(text, uuid, integer),
  public.sync_discord_coins(jsonb, uuid[]) from public, anon, authenticated;
grant execute on function public.convert_discord_coins(text, uuid, integer),
  public.sync_discord_coins(jsonb, uuid[]) to service_role;

commit;
