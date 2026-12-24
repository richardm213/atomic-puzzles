begin;

alter table public.referral_claims
  add column if not exists via_link boolean not null default false,
  add column if not exists submitted_at timestamptz;

-- Attribution and first-time registration are one transaction. An existing
-- canonical account cannot be claimed by a subsequent login or another link.
create or replace function public.register_referred_user(p_username text, p_referrer text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  account text := public.canonical_user_username(p_username);
  referrer_name text := public.canonical_user_username(p_referrer);
  inserted_username text;
begin
  insert into public.users(username) values(account)
  on conflict(username) do nothing returning username into inserted_username;
  if inserted_username is null or account = referrer_name
    or account in ('admin','prediction_admin') or referrer_name in ('admin','prediction_admin')
    or not exists(select 1 from public.users where username = referrer_name) then
    return;
  end if;
  insert into public.referral_claims(referrer,kind,referred,via_link)
  values(referrer_name,'site',account,true)
  on conflict (kind,referred) where status <> 'rejected' do nothing;
end;
$$;

-- A successful submission counts even if it subsequently leaves the queue.
create or replace function public.referral_site_progress(p_username text)
returns table (attempted_puzzles integer, submitted_puzzle boolean)
language sql stable security definer set search_path = '' as $$
  select
    (select count(distinct puzzle_id)::integer from public.active_puzzle_progress where username = p_username),
    exists(select 1 from public.referral_claims where kind='site' and referred=p_username and submitted_at is not null)
      or exists (select 1 from public.puzzles_queue where lower(submitted_by) = p_username)
      or exists (select 1 from public.notifications where recipient_username = p_username and notification_type = 'puzzle_approved')
      or exists (select 1 from public.puzzles where lower(author) = p_username and deleted_at is null);
$$;

-- Lock the claim before checking eligibility so simultaneous puzzle attempts
-- and submissions cannot both miss (or both pay) the completed referral.
create or replace function public.try_complete_site_referral(p_username text, p_submitted boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  claim public.referral_claims%rowtype;
  progress record;
begin
  select * into claim from public.referral_claims
    where kind='site' and referred=p_username and via_link and status='pending'
    for update;
  if not found then return; end if;
  if p_submitted and claim.submitted_at is null then
    update public.referral_claims set submitted_at=now() where id=claim.id;
    claim.submitted_at := now();
  end if;
  if claim.submitted_at is null then return; end if;
  select * into progress from public.referral_site_progress(claim.referred);
  if progress.attempted_puzzles < 10 or not progress.submitted_puzzle then return; end if;
  -- A reward failure must not prevent the user's puzzle attempt or submission.
  -- The pending claim can be retried on the next attempt or referral-page view.
  begin
    perform public.review_referral(claim.id,true);
  exception when others then
    raise warning 'Unable to pay site referral %: %', claim.id, sqlerrm;
  end;
end;
$$;

create or replace function public.track_site_referral_progress()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'puzzles_queue' then
    perform public.try_complete_site_referral(new.submitted_by,true);
  else
    perform public.try_complete_site_referral(new.username,false);
  end if;
  return new;
end;
$$;
drop trigger if exists zz_track_site_referral_progress on public.puzzle_progress;
create trigger zz_track_site_referral_progress after insert on public.puzzle_progress
for each row execute function public.track_site_referral_progress();
drop trigger if exists zz_track_site_referral_submission on public.puzzles_queue;
create trigger zz_track_site_referral_submission after insert on public.puzzles_queue
for each row execute function public.track_site_referral_progress();

create or replace function public.retry_site_referral_rewards(p_referrer text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  account text;
begin
  for account in select referred from public.referral_claims
    where referrer=p_referrer and via_link and kind='site' and status='pending' and submitted_at is not null
    order by id
  loop
    perform public.try_complete_site_referral(account,false);
  end loop;
end;
$$;

drop function if exists public.list_referrals(text);
create function public.list_referrals(p_referrer text)
returns table (id bigint, referrer text, kind text, referred text, details text, status text,
  created_at timestamptz, attempted_puzzles integer, submitted_puzzle boolean, via_link boolean)
language sql stable security definer set search_path = '' as $$
  select c.id,c.referrer,c.kind,c.referred,c.details,c.status,c.created_at,
    p.attempted_puzzles,p.submitted_puzzle,c.via_link
  from public.referral_claims c
  left join lateral public.referral_site_progress(case when c.kind='site' then c.referred end) p on c.kind='site'
  where p_referrer is null or c.referrer=p_referrer
  order by (c.status='pending') desc,c.created_at desc;
$$;

revoke all on function public.register_referred_user(text,text), public.try_complete_site_referral(text,boolean),
  public.track_site_referral_progress(),public.retry_site_referral_rewards(text),public.list_referrals(text)
  from public,anon,authenticated;
grant execute on function public.register_referred_user(text,text), public.retry_site_referral_rewards(text),
  public.list_referrals(text) to service_role;
notify pgrst,'reload schema';
commit;
