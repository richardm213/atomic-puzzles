begin;

create table if not exists public.discord_coin_returns (
  id text primary key check (id ~ '^[0-9]{17,20}$'),
  username text not null check (username ~ '^[a-z0-9_-]{1,50}$'),
  discord_id text not null check (discord_id ~ '^[0-9]{17,20}$'),
  amount integer not null check (amount > 0),
  status text not null check (status in ('returned', 'rejected')),
  created_at timestamptz not null default now()
);

alter table public.discord_coin_returns
  add column if not exists operator_discord_id text check (operator_discord_id ~ '^[0-9]{17,20}$');

create index if not exists discord_coin_returns_account
  on public.discord_coin_returns (discord_id, username) where status = 'returned';

alter table public.discord_coin_returns enable row level security;
revoke all on public.discord_coin_returns from public, anon, authenticated;

do $constraint$
declare
  current_check text;
begin
  select pg_get_expr(conbin, conrelid) into strict current_check
  from pg_constraint
  where conrelid = 'public.coin_transactions'::regclass and conname = 'coin_transactions_reason_check';
  if strpos(current_check, '''discord_coin_return''') = 0 then
    alter table public.coin_transactions drop constraint coin_transactions_reason_check;
    execute format(
      'alter table public.coin_transactions add constraint coin_transactions_reason_check check ((%s) or reason = %L)',
      current_check, 'discord_coin_return'
    );
  end if;
end;
$constraint$;

drop function if exists public.return_discord_coins(text, text, text, integer);

create or replace function public.return_discord_coins(
  p_id text, p_username text, p_discord_id text, p_amount integer, p_operator_id text default null
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  receipt public.discord_coin_returns%rowtype;
  deposited bigint;
  returned bigint;
  result text;
begin
  if not coalesce(p_id ~ '^[0-9]{17,20}$' and p_username ~ '^[a-z0-9_-]{1,50}$'
    and p_discord_id ~ '^[0-9]{17,20}$' and p_amount > 0
    and (p_operator_id is null or p_operator_id ~ '^[0-9]{17,20}$'), false) then
    raise exception 'Invalid Discord coin return';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('discord-coin-return:' || p_discord_id, 0));
  select * into receipt from public.discord_coin_returns where id = p_id;
  if found then
    if (receipt.username, receipt.discord_id, receipt.amount, receipt.operator_discord_id)
      is distinct from (p_username, p_discord_id, p_amount, p_operator_id) then
      raise exception 'Discord coin return ID already used';
    end if;
    return receipt.status;
  end if;

  if p_operator_id is not null then
    result := case when exists (
      select 1 from public.discord_coin_links
      where discord_id = p_operator_id and username in (
        'seaside_tiramisu', 'maxwellssilvrhammer', 'wolfram_ep',
        'atomicblunder', 'rkrounit', 'rechesster'
      )
    ) and exists (
      select 1 from public.discord_coin_links where username = p_username and discord_id = p_discord_id
    ) then 'returned' else 'rejected' end;
  else
    -- Operator returns can include winnings and must not use up the self-service deposit cap.
    select coalesce(sum(amount), 0) into deposited from public.discord_coin_transfers
    where username = p_username and discord_id = p_discord_id;
    select coalesce(sum(amount), 0) into returned from public.discord_coin_returns
    where username = p_username and discord_id = p_discord_id and status = 'returned'
      and operator_discord_id is null;
    result := case when p_amount <= deposited - returned then 'returned' else 'rejected' end;
  end if;

  insert into public.discord_coin_returns (id, username, discord_id, amount, status, operator_discord_id)
  values (p_id, p_username, p_discord_id, p_amount, result, p_operator_id);
  if result = 'returned' and public.post_coin_transaction(
    p_username, p_amount, 'discord_coin_return', 'discord-coin-return:' || p_id,
    jsonb_build_object('discordId', p_discord_id, 'returnId', p_id, 'operatorReturn', p_operator_id is not null),
    now(), false
  ) <> p_amount then
    raise exception 'Discord coin return credit mismatch';
  end if;
  return result;
end;
$$;

revoke all on function public.return_discord_coins(text, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.return_discord_coins(text, text, text, integer, text) to service_role;
notify pgrst, 'reload schema';

commit;
