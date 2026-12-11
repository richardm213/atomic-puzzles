-- Install after discord_shared_wallet.sql. The whole-coin signatures remain
-- available for old bots and wallet operations already in the SQLite outbox.
begin;

create or replace function public.discord_wallet_balances(p_precision integer)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_object_agg(links.discord_id, case p_precision when 2 then floor(coalesce(accounts.balance, 0) * 100) / 100
    else floor(coalesce(accounts.balance, 0)) end), '{}'::jsonb)
  from public.discord_coin_links links
  left join public.coin_accounts accounts using (username)
  where p_precision in (0, 2);
$$;

create or replace function public.apply_discord_wallet_operation(
  p_id uuid, p_operation text, p_entries jsonb, p_precision integer
) returns text language plpgsql security definer set search_path = ''
as $$
declare
  prior public.discord_wallet_operations%rowtype;
  entry record;
  funds numeric;
  result text := 'applied';
  merging boolean := p_operation = 'merge';
begin
  if not coalesce(p_precision in (0, 2), false) or p_id is null or not coalesce(p_operation ~ '^[a-zA-Z.]{1,40}$', false)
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
    as item(username text, "discordId" text, expected numeric, delta numeric) order by username
  loop
    if not exists (select 1 from public.discord_coin_links
        where username = entry.username and discord_id = entry."discordId")
        or entry.delta is null
        or entry.delta <> trunc(entry.delta, p_precision)
        or abs(entry.delta) > 999999999999
        or (entry.expected is not null and entry.expected <> trunc(entry.expected, p_precision))
        or (merging and (entry.expected is not null or entry.delta < 0))
        or (not merging and (entry.expected is null or
          (entry.delta < 0 and entry.expected::numeric + entry.delta < 0))) then
      raise exception 'Invalid Discord wallet entry';
    end if;

    if not merging or entry.delta <> 0 then
      insert into public.coin_accounts(username) values (entry.username) on conflict do nothing;
      select balance into strict funds from public.coin_accounts
        where username = entry.username for update;
      if not merging and entry.expected <>
        (case p_precision when 2 then floor(funds * 100) / 100 else floor(funds) end) then
        result := 'changed';
        exit;
      end if;
    end if;
  end loop;

  if result = 'applied' then
    for entry in select * from jsonb_to_recordset(p_entries)
      as item(username text, "discordId" text, delta numeric) order by username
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

create or replace function public.discord_wallet_balances()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select public.discord_wallet_balances(0);
$$;

create or replace function public.apply_discord_wallet_operation(
  p_id uuid, p_operation text, p_entries jsonb
) returns text language sql security definer set search_path = ''
as $$
  select public.apply_discord_wallet_operation(p_id, p_operation, p_entries, 0);
$$;

revoke all on function public.discord_wallet_balances(integer),
  public.apply_discord_wallet_operation(uuid, text, jsonb, integer) from public, anon, authenticated;
grant execute on function public.discord_wallet_balances(integer),
  public.apply_discord_wallet_operation(uuid, text, jsonb, integer) to service_role;
notify pgrst, 'reload schema';
commit;
