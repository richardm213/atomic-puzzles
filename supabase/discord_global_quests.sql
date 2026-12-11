begin;

create table if not exists public.global_quests (
  id text primary key check (id ~ '^[a-z0-9-]{1,30}$'),
  kind text not null check (kind in ('rapid', 'd6')),
  title text not null,
  description text not null,
  reward integer not null default 100 check (reward > 0),
  claim_limit integer not null default 5 check (claim_limit > 0),
  starts_at timestamptz not null default now(),
  active boolean not null default true
);

alter table public.global_quests add column if not exists expires_at timestamptz
  check (expires_at > starts_at);

create table if not exists public.global_quest_claims (
  quest_id text not null references public.global_quests(id),
  username text not null,
  discord_id text not null,
  game_ids text[] not null,
  claimed_at timestamptz not null default now(),
  primary key (quest_id, username),
  unique (quest_id, discord_id)
);
alter table public.global_quests enable row level security;
alter table public.global_quest_claims enable row level security;
revoke all on public.global_quests, public.global_quest_claims from public, anon, authenticated;

insert into public.global_quests (id, kind, title, description) values
  ('rapid', 'rapid', '2 rapid atomic games',
    'Finish two Atomic Rapid games against human opponents rated within 300 points of you. Banned opponents do not qualify.'),
  ('d6', 'd6', 'd6 challenge',
    'Win an atomic blitz game as Black with 1...d6. The opponent’s minimum pregame lichess rating is 2200 or 200 points below yours, whichever is lower.')
on conflict (id) do nothing;

update public.global_quests
set expires_at = now() + interval '7 days'
where id in ('rapid', 'd6') and expires_at is null;

create or replace function public.list_global_quests()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id, 'kind', q.kind, 'title', q.title, 'description', q.description,
    'reward', q.reward, 'startsAt', q.starts_at, 'expiresAt', q.expires_at, 'limit', q.claim_limit,
    'remaining', greatest(0, q.claim_limit - (
      select count(*) from public.global_quest_claims c where c.quest_id = q.id
    ))
  ) order by q.starts_at, q.id), '[]'::jsonb)
  from public.global_quests q
  where q.active and q.starts_at <= now()
    and (q.expires_at is null or q.expires_at > now());
$$;

create or replace function public.claim_global_quest(
  p_quest_id text, p_discord_id text, p_username text, p_game_ids text[]
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  token text := nullif(current_setting('request.headers', true), '')::jsonb
    ->> 'x-discord-quest-token';
  token_hash text;
  quest public.global_quests%rowtype;
  account_username text;
  claim_count bigint;
begin
  if token is null or token !~ '^[0-9a-f]{64}$' then
    raise insufficient_privilege using message = 'Invalid quest claim credential';
  end if;
  select decrypted_secret into token_hash
  from vault.decrypted_secrets where name = 'discord_quest_claim_sha256';
  if token_hash is distinct from encode(sha256(convert_to(token, 'UTF8')), 'hex') then
    raise insufficient_privilege using message = 'Invalid quest claim credential';
  end if;

  select username into account_username from public.discord_coin_links
  where discord_id = p_discord_id and username = p_username;
  if not found then return jsonb_build_object('status', 'unlinked'); end if;

  -- The same row lock serializes the claim limit, receipts, and payout.
  select * into quest from public.global_quests where id = p_quest_id for update;
  if not found or not quest.active or quest.starts_at > clock_timestamp()
    or quest.expires_at <= clock_timestamp() then
    return jsonb_build_object('status', 'closed');
  end if;
  if cardinality(p_game_ids) is distinct from (case quest.kind when 'rapid' then 2 else 1 end)
    or exists (select 1 from unnest(p_game_ids) id where id is null or id !~ '^[A-Za-z0-9]{8}$')
    or (select count(distinct id) from unnest(p_game_ids) id) <> cardinality(p_game_ids) then
    raise exception 'Invalid quest game IDs';
  end if;
  if exists (select 1 from public.global_quest_claims where quest_id = quest.id
    and (username = account_username or discord_id = p_discord_id)) then
    return jsonb_build_object('status', 'already_claimed');
  end if;
  select count(*) into claim_count from public.global_quest_claims where quest_id = quest.id;
  if claim_count >= quest.claim_limit then return jsonb_build_object('status', 'full'); end if;

  insert into public.global_quest_claims (quest_id, username, discord_id, game_ids)
    values (quest.id, account_username, p_discord_id, p_game_ids);
  if public.post_coin_transaction(account_username, quest.reward, 'discord_activity',
    'global-quest:' || quest.id || ':' || account_username,
    jsonb_build_object('operation', 'quest', 'questId', quest.id, 'title', quest.title),
    now(), false) <> quest.reward then
    raise exception 'Quest payout was not recorded';
  end if;
  return jsonb_build_object('status', 'claimed', 'awarded', quest.reward,
    'remaining', quest.claim_limit - claim_count - 1);
end;
$$;

revoke all on function public.list_global_quests(), public.claim_global_quest(text, text, text, text[])
  from public, anon, authenticated;
grant execute on function public.list_global_quests(), public.claim_global_quest(text, text, text, text[])
  to anon;
notify pgrst, 'reload schema';
commit;
