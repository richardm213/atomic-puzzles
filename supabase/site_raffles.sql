begin;

create table if not exists public.site_raffles (
  id text primary key,
  draw_at timestamptz not null,
  prize_coins integer not null check (prize_coins > 0),
  winner_count integer not null check (winner_count > 0),
  prize_message text not null,
  drawn_at timestamptz
);

create table if not exists public.site_raffle_entries (
  raffle_id text not null references public.site_raffles(id),
  username text not null references public.users(username) on update cascade on delete cascade,
  registered boolean not null,
  entered_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  winner_rank integer check (winner_rank > 0),
  reward_transfer_id bigint unique references public.coin_transfers(id),
  primary key (raffle_id, username),
  unique (raffle_id, winner_rank)
);

alter table public.site_raffles enable row level security;
alter table public.site_raffle_entries enable row level security;
revoke all on public.site_raffles, public.site_raffle_entries from public, anon, authenticated;
grant select on public.site_raffles, public.site_raffle_entries to service_role;

insert into public.site_raffles (id, draw_at, prize_coins, winner_count, prize_message)
values ('anti-spam-open-2026', '2026-12-27T00:00:00Z', 500, 2,
        'Congratulations! You won 500 coins in the Atomic Anti-Spam Open raffle.')
on conflict (id) do nothing;

create or replace function public.enter_site_raffle(
  p_raffle text, p_username text, p_registered boolean
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  raffle public.site_raffles%rowtype;
  account text := lower(btrim(p_username));
begin
  select * into raffle from public.site_raffles where id = p_raffle for update;
  if not found or raffle.drawn_at is not null or clock_timestamp() >= raffle.draw_at then
    raise exception 'The raffle is closed.' using errcode = '22023';
  end if;
  if account is null or account in ('admin', 'prediction_admin') or
      not exists (select 1 from public.users where username = account) then
    raise exception 'A player account is required to enter the raffle.' using errcode = '22023';
  end if;

  -- One row per canonical login. A later confirmation can update the bonus ticket.
  insert into public.site_raffle_entries (raffle_id, username, registered)
  values (p_raffle, account, p_registered)
  on conflict (raffle_id, username) do update
    set registered = excluded.registered, updated_at = clock_timestamp();
end;
$$;

create or replace function public.site_raffle_status(p_raffle text, p_username text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'open', r.drawn_at is null and now() < r.draw_at,
    'drawn', r.drawn_at is not null,
    'entries', coalesce((select 1 + e.registered::integer from public.site_raffle_entries e
      where e.raffle_id = r.id and e.username = p_username), 0),
    'winners', coalesce((select jsonb_agg(e.username order by e.winner_rank)
      from public.site_raffle_entries e where e.raffle_id = r.id and e.winner_rank is not null), '[]'::jsonb)
  ) from public.site_raffles r where r.id = p_raffle;
$$;

create or replace function public.draw_site_raffle(p_raffle text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  raffle public.site_raffles%rowtype;
  winner record;
  rank integer := 0;
  transfer jsonb;
begin
  select * into raffle from public.site_raffles where id = p_raffle for update;
  if not found or raffle.drawn_at is not null or clock_timestamp() < raffle.draw_at then return; end if;

  -- Assign an independent cryptographically random sort key to each ticket. Taking
  -- each account's best ticket yields a weighted draw without repeat winners.
  for winner in
    select e.username from public.site_raffle_entries e
    cross join lateral generate_series(1, 1 + e.registered::integer) as ticket
    where e.raffle_id = p_raffle
    group by e.username
    order by min(gen_random_uuid()::text)
    limit raffle.winner_count
  loop
    rank := rank + 1;
    transfer := public.give_coins('admin', winner.username, raffle.prize_coins, raffle.prize_message);
    update public.site_raffle_entries set winner_rank = rank,
      reward_transfer_id = (transfer->>'transferId')::bigint
    where raffle_id = p_raffle and username = winner.username;
  end loop;

  update public.site_raffles set drawn_at = clock_timestamp() where id = p_raffle;
end;
$$;

revoke all on function public.enter_site_raffle(text, text, boolean),
  public.site_raffle_status(text, text), public.draw_site_raffle(text) from public, anon, authenticated;
grant execute on function public.enter_site_raffle(text, text, boolean),
  public.site_raffle_status(text, text), public.draw_site_raffle(text) to service_role;

notify pgrst, 'reload schema';
commit;
