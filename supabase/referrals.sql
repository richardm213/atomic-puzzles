begin;

create table if not exists public.referral_claims (
  id bigint generated always as identity primary key,
  referrer text not null references public.users(username) on update cascade,
  kind text not null check (kind in ('site', 'discord')),
  referred text not null check (length(referred) between 1 and 100),
  details text not null default '' check (length(details) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reward_transfer_id bigint unique references public.coin_transfers(id),
  check (kind <> 'site' or referrer <> referred),
  check ((status = 'approved') = (reward_transfer_id is not null))
);

create unique index if not exists referral_claims_one_active_referral
  on public.referral_claims (kind, referred) where status <> 'rejected';
create index if not exists referral_claims_referrer on public.referral_claims (referrer, created_at desc);

alter table public.referral_claims enable row level security;
revoke all on public.referral_claims from public, anon, authenticated;
grant select on public.referral_claims to service_role;

-- Include both pending submissions and accepted submissions. The approval notification
-- records the submitter even when another player is credited as the puzzle author.
create or replace function public.referral_site_progress(p_username text)
returns table (attempted_puzzles integer, submitted_puzzle boolean)
language sql stable security definer set search_path = '' as $$
  select
    (select count(distinct puzzle_id)::integer from public.active_puzzle_progress where username = p_username),
    exists (select 1 from public.puzzles_queue where lower(submitted_by) = p_username)
      or exists (select 1 from public.notifications where recipient_username = p_username and notification_type = 'puzzle_approved')
      or exists (select 1 from public.puzzles where lower(author) = p_username and deleted_at is null);
$$;

create or replace function public.submit_referral(p_referrer text, p_kind text, p_referred text, p_details text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  account text := lower(btrim(p_referrer));
  referred_account text := lower(btrim(p_referred));
  claim public.referral_claims%rowtype;
begin
  if p_kind not in ('site', 'discord') or length(referred_account) not between 1 and 100 or length(p_details) > 1000 then
    raise exception 'Invalid referral.' using errcode = '22023';
  end if;
  if account in ('admin', 'prediction_admin') or not exists (select 1 from public.users where username = account) then
    raise exception 'A player account is required.' using errcode = '22023';
  end if;
  if p_kind = 'site' and (account = referred_account or referred_account in ('admin', 'prediction_admin') or
      not exists (select 1 from public.users where username = referred_account)) then
    raise exception 'Enter a different player who has an Atomic Puzzles account.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('referral:' || p_kind || ':' || referred_account, 0));
  select * into claim from public.referral_claims where kind = p_kind and referred = referred_account and status <> 'rejected';
  if found then
    if claim.referrer = account then return; end if;
    raise exception 'A referral for this account is already pending or approved.' using errcode = '22023';
  end if;
  insert into public.referral_claims (referrer, kind, referred, details)
  values (account, p_kind, referred_account, btrim(coalesce(p_details, ''))) returning * into claim;
  insert into public.notifications (recipient_username, notification_type, feature_key, feature_message, feature_path)
  values ('seaside_tiramisu', 'feature', 'referral-request:' || claim.id,
    account || ' submitted a ' || case when p_kind = 'site' then 'site' else 'House Discord' end || ' referral for ' || referred_account || '.',
    '/admin/shop-redemptions');
end;
$$;

create or replace function public.list_referrals(p_referrer text)
returns table (id bigint, referrer text, kind text, referred text, details text, status text,
  created_at timestamptz, attempted_puzzles integer, submitted_puzzle boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.referrer, c.kind, c.referred, c.details, c.status, c.created_at,
    p.attempted_puzzles, p.submitted_puzzle
  from public.referral_claims c
  left join lateral public.referral_site_progress(case when c.kind = 'site' then c.referred end) p on c.kind = 'site'
  where p_referrer is null or c.referrer = p_referrer
  order by (c.status = 'pending') desc, c.created_at desc;
$$;

create or replace function public.review_referral(p_id bigint, p_approved boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  claim public.referral_claims%rowtype;
  progress record;
  transfer jsonb;
begin
  select * into claim from public.referral_claims where id = p_id for update;
  if not found then raise exception 'Referral not found.' using errcode = '22023'; end if;
  if claim.status <> 'pending' then
    if (claim.status = 'approved') = p_approved then return; end if;
    raise exception 'This referral has already been reviewed.' using errcode = '22023';
  end if;
  if p_approved then
    if claim.kind = 'site' then
      select * into progress from public.referral_site_progress(claim.referred);
      if progress.attempted_puzzles < 10 or not progress.submitted_puzzle then
        raise exception 'The referred player needs 10 distinct puzzle attempts and a puzzle submission.' using errcode = '22023';
      end if;
    end if;
    transfer := public.give_coins('admin', claim.referrer, 100,
      'Thanks for referring ' || claim.referred || ' to ' || case when claim.kind = 'site' then 'Atomic Puzzles' else 'The House Discord' end || '!');
    update public.referral_claims set status = 'approved', reviewed_at = clock_timestamp(),
      reward_transfer_id = (transfer->>'transferId')::bigint where id = p_id;
  else
    update public.referral_claims set status = 'rejected', reviewed_at = clock_timestamp() where id = p_id;
  end if;
end;
$$;

revoke all on function public.referral_site_progress(text), public.submit_referral(text,text,text,text),
  public.list_referrals(text), public.review_referral(bigint,boolean) from public, anon, authenticated;
grant execute on function public.submit_referral(text,text,text,text), public.list_referrals(text),
  public.review_referral(bigint,boolean) to service_role;
notify pgrst, 'reload schema';
commit;
