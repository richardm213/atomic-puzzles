-- Use the existing schedule worker credential, restricted to ASO fixtures and forum posts.
begin;

-- The bracket normally derives later fixtures from the two winning feeders.
-- Expose those pairings to the scheduler and persist only an announced fixture.
create or replace view public.aso_2026_schedule_fixtures with (security_invoker = true) as
with feeders as (
  select "order", round,
    case when s1 > s2 then p1 when s2 > s1 then p2 end as winner,
    case round
      when 'Round of 64' then 'Round of 32'
      when 'Round of 32' then 'Round of 16'
      when 'Round of 16' then 'Quarterfinals'
      when 'Quarterfinals' then 'Semifinals'
      when 'Semifinals' then 'Finals'
    end as next_round
  from public.tournament_matches
  where tournament = 'aso2026' and bracket = 'main'
), next_fixtures as (
  select a.next_round as round, (a."order" + 1) / 2 as "order", a.winner as p1, b.winner as p2,
    'aso2026-' || replace(lower(a.next_round), ' ', '-') || '-m' || ((a."order" + 1) / 2)::int as id
  from feeders a join feeders b on a.round = b.round and b."order" = a."order" + 1
  where a."order" % 2 = 1 and a.next_round is not null and a.winner is not null and b.winner is not null
)
select tournament, id, round, "order", p1, p2, s1, s2, played_on, match_id, outcome_type, scheduled_at
from public.tournament_matches where tournament = 'aso2026'
union all
select 'aso2026', n.id, n.round, n."order", n.p1, n.p2, 0, 0, null, null, null, null
from next_fixtures n
where not exists (
  select 1 from public.tournament_matches m where m.tournament = 'aso2026'
    and (m.id = n.id or (m.bracket = 'main' and m.round = n.round and m."order" = n."order"))
);
revoke all on public.aso_2026_schedule_fixtures from public, anon, authenticated;
grant select on public.aso_2026_schedule_fixtures to anon;

create table if not exists public.aso_2026_schedule_receipts (
  fixture_id text primary key,
  scheduled_at timestamptz not null,
  source_post_id text not null,
  source_posted_at timestamptz not null,
  source_url text not null,
  updated_at timestamptz not null default now()
);
alter table public.aso_2026_schedule_receipts enable row level security;
revoke all on public.aso_2026_schedule_receipts from public, anon, authenticated;

create or replace function public.apply_aso_2026_schedule(
  p_fixture_id text, p_p1 text, p_p2 text,
  p_expected_scheduled_at timestamptz, p_scheduled_at timestamptz,
  p_source_post_id text, p_source_posted_at timestamptz, p_source_url text,
  p_reschedule boolean default false
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  worker_token text := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb ->> 'x-awc-schedule-token';
  token_hash text;
  fixture public.tournament_matches%rowtype;
  receipt public.aso_2026_schedule_receipts%rowtype;
begin
  if worker_token is null or worker_token !~ '^[0-9a-f]{64}$' then
    raise insufficient_privilege using message = 'Invalid ASO scheduling credential';
  end if;
  select decrypted_secret into token_hash from vault.decrypted_secrets
  where name = 'awc_2026_schedule_worker_sha256';
  if token_hash is null or encode(sha256(convert_to(worker_token, 'UTF8')), 'hex') <> token_hash then
    raise insufficient_privilege using message = 'Invalid ASO scheduling credential';
  end if;
  if now() >= timestamptz '2027-02-08 00:00:00+00' then
    raise exception 'ASO scheduling window ended';
  end if;
  -- A live run can verify its restricted credential even when there are no new schedules.
  if p_fixture_id is null and p_p1 is null and p_p2 is null
    and p_expected_scheduled_at is null and p_scheduled_at is null
    and p_source_post_id is null and p_source_posted_at is null
    and p_source_url is null and p_reschedule = false then
    return 'credential verified';
  end if;
  if p_scheduled_at is null or p_scheduled_at <= now() or p_scheduled_at > now() + interval '21 days'
    or p_source_post_id is null or p_source_post_id !~ '^[A-Za-z0-9]{8}$'
    or p_source_posted_at is null or p_source_posted_at < timestamptz '2026-12-27 00:00:00+00'
    or p_source_posted_at > now() + interval '5 minutes'
    or p_source_url is null or p_source_url !~
      '^https://lichess[.]org/forum/team-atomic-chess-tour/2026-atomic-anti-spam-open-rounds-and-results[?]page=[0-9]+#[A-Za-z0-9]{8}$'
    or right(p_source_url, 8) <> p_source_post_id
    or p_reschedule is null
  then raise exception 'Invalid ASO scheduling payload'; end if;

  perform pg_advisory_xact_lock(hashtext('aso-2026-schedule-worker'));
  -- Lock the feeders before deriving a new pairing, so a corrected result cannot race this insert.
  if not exists (select 1 from public.tournament_matches where tournament = 'aso2026' and id = p_fixture_id) then
    perform 1 from public.tournament_matches where tournament = 'aso2026' and bracket = 'main' for update;
    insert into public.tournament_matches (tournament, bracket, round, "order", id, p1, p2, s1, s2, match_id, loser_to)
    select tournament, 'main', round, "order", id, p1, p2, 0, 0, '', ''
    from public.aso_2026_schedule_fixtures where id = p_fixture_id;
  end if;
  select * into strict fixture from public.tournament_matches
  where tournament = 'aso2026' and id = p_fixture_id for update;
  if fixture.p1 is distinct from p_p1 or fixture.p2 is distinct from p_p2
    or coalesce(fixture.p1, '') = '' or coalesce(fixture.p2, '') = ''
    or lower(fixture.p1) in ('bye','tbd') or lower(fixture.p2) in ('bye','tbd')
    or lower(fixture.p1) = lower(fixture.p2)
    or fixture.played_on is not null or coalesce(fixture.match_id, '') <> ''
    or coalesce(fixture.outcome_type, '') <> '' or coalesce(fixture.s1, 0) <> 0 or coalesce(fixture.s2, 0) <> 0
  then raise exception 'ASO match changed or is already played'; end if;

  select * into receipt from public.aso_2026_schedule_receipts where fixture_id = p_fixture_id;
  if receipt.source_posted_at >= p_source_posted_at then
    if receipt.scheduled_at = p_scheduled_at then return 'unchanged'; end if;
    return 'stale announcement';
  end if;
  if fixture.scheduled_at is distinct from p_expected_scheduled_at then
    raise exception 'ASO kickoff changed during polling';
  end if;
  if fixture.scheduled_at is not null and fixture.scheduled_at <> p_scheduled_at and not p_reschedule then
    raise exception 'Changed kickoff requires an explicit reschedule';
  end if;

  if fixture.scheduled_at is distinct from p_scheduled_at then
    update public.tournament_matches set scheduled_at = p_scheduled_at
    where tournament = 'aso2026' and id = p_fixture_id;
  end if;
  insert into public.aso_2026_schedule_receipts
    (fixture_id, scheduled_at, source_post_id, source_posted_at, source_url)
  values (p_fixture_id, p_scheduled_at, p_source_post_id, p_source_posted_at, p_source_url)
  on conflict (fixture_id) do update set
    scheduled_at = excluded.scheduled_at, source_post_id = excluded.source_post_id,
    source_posted_at = excluded.source_posted_at, source_url = excluded.source_url, updated_at = now();
  return 'applied';
end;
$$;
revoke all on function public.apply_aso_2026_schedule(text,text,text,timestamptz,timestamptz,text,timestamptz,text,boolean) from public;
grant execute on function public.apply_aso_2026_schedule(text,text,text,timestamptz,timestamptz,text,timestamptz,text,boolean) to anon;
notify pgrst, 'reload schema';
commit;
