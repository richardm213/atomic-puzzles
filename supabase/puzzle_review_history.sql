-- Reviewer access, immutable submission snapshots, and transactional review decisions.
begin;

alter table public.puzzles_queue
  add column if not exists review_revision bigint not null default 0;

create table if not exists public.puzzle_reviewers (
  username text primary key check (username ~ '^[a-z0-9_-]{1,100}$'),
  granted_at timestamptz not null default now()
);

create table if not exists public.puzzle_queue_originals (
  queue_id bigint primary key,
  original jsonb not null,
  captured_at timestamptz not null default now(),
  existing_submission boolean not null default false
);

create table if not exists public.puzzle_queue_review_events (
  id bigint generated always as identity primary key,
  queue_id bigint not null references public.puzzle_queue_originals(queue_id),
  reviewer text not null,
  action text not null check (action in ('edit','approve','reject')),
  before_data jsonb not null,
  after_data jsonb,
  puzzle_id bigint,
  comment text,
  bonuses jsonb,
  created_at timestamptz not null default now(),
  constraint puzzle_queue_review_events_check check (
    action <> 'reject' or before_data->>'submitted_by' is not distinct from 'admin'
    or nullif(btrim(comment), '') is not null
  ),
  check (action <> 'approve' or puzzle_id is not null)
);
create index if not exists puzzle_queue_review_events_queue_idx
  on public.puzzle_queue_review_events(queue_id, id);
create index if not exists puzzle_queue_review_events_reviewer_idx
  on public.puzzle_queue_review_events(reviewer, id desc);

alter table public.puzzle_reviewers enable row level security;
alter table public.puzzle_queue_originals enable row level security;
alter table public.puzzle_queue_review_events enable row level security;
revoke all on public.puzzle_reviewers, public.puzzle_queue_originals,
  public.puzzle_queue_review_events from public, anon, authenticated, service_role;
grant select on public.puzzle_reviewers, public.puzzle_queue_originals,
  public.puzzle_queue_review_events to service_role;

-- Existing pending submissions are captured as a baseline; their prior edits are unknown.
insert into public.puzzle_queue_originals(queue_id,original,existing_submission)
select id,to_jsonb(q),true from public.puzzles_queue q on conflict do nothing;

-- Capture the complete submitted row after its source-game metadata has been added.
create or replace function public.capture_queued_puzzle_original()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.puzzle_queue_originals(queue_id,original)
  values(new.id,coalesce((select to_jsonb(q) from public.puzzles_queue q where q.id=new.id),to_jsonb(new)))
  on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists capture_queued_puzzle_original on public.puzzles_queue;
create constraint trigger capture_queued_puzzle_original
after insert on public.puzzles_queue deferrable initially deferred
for each row execute function public.capture_queued_puzzle_original();

create or replace function public.can_review_puzzles(p_username text)
returns boolean language sql stable security definer set search_path=public as $$
  select public.canonical_user_username(p_username)='seaside_tiramisu'
    or exists(select 1 from public.puzzle_reviewers where username=public.canonical_user_username(p_username));
$$;

create or replace function public.assert_puzzle_reviewer(p_username text)
returns text language plpgsql security definer set search_path=public as $$
declare reviewer text := public.canonical_user_username(p_username);
begin
  if reviewer <> 'seaside_tiramisu' then
    -- A concurrent revocation and a review decision serialize on this permission.
    perform 1 from public.puzzle_reviewers where username=reviewer for share;
    if not found then raise exception using errcode='PT403',message='This review queue is restricted.'; end if;
  end if;
  return reviewer;
end;
$$;

create or replace function public.set_puzzle_reviewer(p_owner text,p_username text,p_enabled boolean)
returns void language plpgsql security definer set search_path=public as $$
declare reviewer text := public.canonical_user_username(p_username);
begin
  if public.canonical_user_username(p_owner)<>'seaside_tiramisu' then
    raise exception using errcode='PT403',message='Only the owner can manage puzzle reviewers.';
  end if;
  if reviewer !~ '^[a-z0-9_-]{1,100}$' or reviewer='seaside_tiramisu' or p_enabled is null then
    raise exception using errcode='PT400',message='Enter a valid reviewer username.';
  end if;
  if p_enabled then
    insert into public.puzzle_reviewers(username) values(reviewer) on conflict do nothing;
  else
    delete from public.puzzle_reviewers where username=reviewer;
  end if;
end;
$$;

-- Reviewers have their own cooldown category, with the same grading eligibility as creators.
alter table public.puzzle_rating_exclusions
  drop constraint if exists puzzle_rating_exclusions_category_check;
alter table public.puzzle_rating_exclusions
  add constraint puzzle_rating_exclusions_category_check
  check (category in ('creator','reviewer','retry','abuse'));

CREATE OR REPLACE FUNCTION public.get_puzzle_grading_state(p_username text, p_puzzle_id text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'runId', r.id,
    'graded', intro.opening_intro_set_id is not null or (coalesce(s.graded_solve_count,0)<2 and not coalesce(e.permanent,false)
      and coalesce(r.graded,
      coalesce(greatest(s.grading_available_at,
        case when e.category in ('creator','reviewer','abuse') then e.expires_at end),
        '-infinity'::timestamptz) <= now())),
    'availableAt', case when intro.opening_intro_set_id is not null or coalesce(s.graded_solve_count,0)>=2 then null else greatest(s.grading_available_at,
      case when e.expires_at > now() and e.category in ('creator', 'reviewer', 'abuse') then e.expires_at end) end,
    'permanent', intro.opening_intro_set_id is null and (coalesce(e.permanent, false) or coalesce(s.graded_solve_count,0)>=2),
    'hasAttempted', p.username is not null,
    'hasSolved', coalesce(p.has_solved, false),
    'misses', case when r.graded = false or (intro.opening_intro_set_id is null and coalesce(s.graded_solve_count,0)>=2) then 0 else coalesce(r.misses, 0) end,
    'color', p.attempt_color
  )
  from (select public.canonical_user_username(p_username) as username, p_puzzle_id::bigint as puzzle_id) q
  left join public.puzzles intro on intro.id = q.puzzle_id
  left join public.puzzle_progress p on p.username = q.username and p.puzzle_id = q.puzzle_id::text
  left join public.puzzle_solver_states s on s.username = q.username and s.puzzle_id = q.puzzle_id
  left join public.puzzle_rating_exclusions e on e.username = q.username and e.puzzle_id = q.puzzle_id::text
  left join public.puzzle_runs r on r.username = q.username and r.puzzle_id = q.puzzle_id and r.ended_at is null;
$function$;

-- Practice during reviewer cooldown must not restart the two-month window.
do $$
declare
  definition text := pg_get_functiondef('public.submit_puzzle_run_attempt(uuid,text,text,text,text,uuid,integer,text,text)'::regprocedure);
  old_clause text := 'when state.graded_solve_count=0';
  new_clause text := 'when state.graded_solve_count=0 and exclusion.category is distinct from ''reviewer''';
begin
  if strpos(definition,new_clause)>0 then return; end if;
  if strpos(definition,old_clause)=0 then
    raise exception 'Cannot locate practice cooldown clause';
  end if;
  execute replace(definition,old_clause,new_clause);
end;
$$;

CREATE OR REPLACE FUNCTION public.approve_queued_puzzle(p_queue_id bigint, p_reviewer text, p_puzzle_id bigint, p_complexity_bonus boolean, p_explanation_bonus boolean)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  queued public.puzzles_queue%rowtype;
  puzzle_id_sequence text;
  highest_puzzle_id bigint;
  reviewer text;
  final_puzzle jsonb;
begin
  reviewer := public.assert_puzzle_reviewer(p_reviewer);

  if p_puzzle_id is null or p_puzzle_id < 1 then
    raise exception 'Puzzle ID must be a positive integer';
  end if;

  if p_complexity_bonus is null or p_explanation_bonus is null then
    raise exception 'Puzzle reward bonus selections are required';
  end if;

  select * into queued
  from public.puzzles_queue
  where id = p_queue_id
  for update;

  if not found then
    raise exception using errcode='PT409',message='This submission has already been reviewed.';
  end if;

  -- Serialize ID allocation and insertion with other approvals.
  lock table public.puzzles in share row exclusive mode;
  if reviewer <> 'seaside_tiramisu' then
    select coalesce(max(id),0)+1 into p_puzzle_id from public.puzzles;
  end if;

  insert into public.puzzle_queue_originals(queue_id,original)
  values(queued.id,to_jsonb(queued)) on conflict do nothing;

  -- The puzzle-created trigger reads these transaction-local settings so the
  -- reviewer's selections and the puzzle insert remain one atomic operation.
  perform set_config(
    'app.puzzle_creation_complexity_bonus',
    p_complexity_bonus::text,
    true
  );
  perform set_config(
    'app.puzzle_creation_explanation_bonus',
    p_explanation_bonus::text,
    true
  );

  begin
    insert into public.puzzles (
      id, fen, solution, event, event_name, event_date, players,
      white_player, black_player, explanation, opa_style, author, tags, game_id, match_id,
      position_moves, game_initial_fen, game_moves, submitted_tags
    )
    values (
      p_puzzle_id,
      btrim(queued.fen),
      btrim(queued.solution),
      btrim(queued.event),
      btrim(queued.event_name),
      btrim(queued.event_date),
      queued.players,
      btrim(queued.white_player),
      btrim(queued.black_player),
      btrim(queued.explanation),
      queued.opa_style,
      coalesce(nullif(btrim(queued.author), ''), queued.submitted_by),
      queued.tags,
      queued.game_id,
      queued.match_id,
      queued.position_moves,
      queued.game_initial_fen,
      queued.game_moves,
      coalesce(queued.submitted_tags,'{}'::text[])
    );
  exception
    when unique_violation then
      raise exception 'Puzzle ID % already exists', p_puzzle_id;
  end;

  -- Explicit identity values do not advance PostgreSQL's backing sequence.
  -- Keep it aligned so any future default-ID insert starts after this puzzle.
  select pg_get_serial_sequence('public.puzzles', 'id')
  into puzzle_id_sequence;

  if puzzle_id_sequence is not null then
    select coalesce(max(id), 0)
    into highest_puzzle_id
    from public.puzzles;

    perform setval(
      puzzle_id_sequence::regclass,
      highest_puzzle_id,
      true
    );
  end if;

  if reviewer <> 'seaside_tiramisu' then
    insert into public.puzzle_rating_exclusions(username,puzzle_id,category,expires_at,reason)
    values(reviewer,p_puzzle_id::text,'reviewer',
      ((now() at time zone 'UTC') + interval '2 months') at time zone 'UTC','Reviewer cooldown')
    on conflict(username,puzzle_id) do update
      set expires_at=greatest(puzzle_rating_exclusions.expires_at,excluded.expires_at)
      where puzzle_rating_exclusions.category<>'abuse';
  end if;

  select to_jsonb(p) into final_puzzle from public.puzzles p where p.id=p_puzzle_id;
  insert into public.puzzle_queue_review_events(queue_id,reviewer,action,before_data,after_data,puzzle_id,bonuses)
  values(queued.id,reviewer,'approve',to_jsonb(queued),final_puzzle,p_puzzle_id,
    jsonb_build_object('complexity',p_complexity_bonus,'explanation',p_explanation_bonus,
      'greatExplanation',coalesce(nullif(current_setting('app.puzzle_creation_great_explanation_bonus',true),''),'false')::boolean));

  delete from public.puzzles_queue
  where id = p_queue_id;

  return p_puzzle_id;
end;
$function$;

-- Lock the queue row, apply reviewed edits and make the decision in one transaction.
-- The revision prevents one reviewer from unknowingly overwriting another's saved work.
create or replace function public.review_queued_puzzle(
  p_queue_id bigint, p_reviewer text, p_action text, p_revision bigint,
  p_patch jsonb, p_puzzle_id bigint, p_bonuses jsonb, p_comment text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
  reviewer text := public.assert_puzzle_reviewer(p_reviewer);
  queued public.puzzles_queue%rowtype;
  edited public.puzzles_queue%rowtype;
  approved_id bigint;
  reason text := btrim(coalesce(p_comment,''));
begin
  if p_action is null or p_action not in ('edit','approve','reject') then
    raise exception using errcode='PT400',message='Invalid review action.';
  end if;
  select * into queued from public.puzzles_queue where id=p_queue_id for update;
  if not found then
    raise exception using errcode='PT409',message='This submission has already been reviewed.';
  end if;
  if (p_revision is null and reviewer<>'seaside_tiramisu')
     or (p_revision is not null and p_revision<>queued.review_revision) then
    raise exception using errcode='PT409',message='This submission changed. Reload the queue before reviewing it.';
  end if;
  insert into public.puzzle_queue_originals(queue_id,original)
  values(queued.id,to_jsonb(queued)) on conflict do nothing;

  if p_action='reject' then
    if length(reason) > 2000 or (reason = '' and queued.submitted_by <> 'admin') then
      raise exception using errcode='PT400',message='Enter a rejection comment (up to 2,000 characters).';
    end if;
    insert into public.puzzle_queue_review_events(queue_id,reviewer,action,before_data,comment)
    values(queued.id,reviewer,'reject',to_jsonb(queued),nullif(reason,''));
    if reason <> '' then
      insert into public.notifications(recipient_username,notification_type,feature_key,feature_message,feature_path)
      values(public.canonical_user_username(queued.submitted_by),'feature',
        'puzzle-rejected:'||queued.id,reason,'/puzzles/submit');
    end if;
    delete from public.puzzles_queue where id=queued.id;
    return jsonb_build_object('rejected',true);
  end if;

  if p_patch is not null then
    update public.puzzles_queue
    set fen=p_patch->>'fen', solution=p_patch->>'solution', event=p_patch->>'event',
      event_name='', white_player=p_patch->>'white_player', black_player=p_patch->>'black_player',
      players=array(select jsonb_array_elements_text(p_patch->'players')),
      explanation=p_patch->>'explanation', opa_style=(p_patch->>'opa_style')::boolean,
      author=p_patch->>'author', tags=array(select jsonb_array_elements_text(p_patch->'tags')),
      review_revision=review_revision+1
    where id=queued.id returning * into edited;
    if (to_jsonb(edited)-'review_revision') is distinct from (to_jsonb(queued)-'review_revision') then
      insert into public.puzzle_queue_review_events(queue_id,reviewer,action,before_data,after_data)
      values(queued.id,reviewer,'edit',to_jsonb(queued),to_jsonb(edited));
    end if;
    queued := edited;
  elsif p_action='edit' then
    raise exception using errcode='PT400',message='Puzzle edits are required.';
  end if;

  if p_action='edit' then return jsonb_build_object('puzzle',to_jsonb(queued)); end if;
  approved_id := public.approve_queued_puzzle(p_queue_id,reviewer,p_puzzle_id,
    (p_bonuses->>'complexity')::boolean,(p_bonuses->>'explanation')::boolean,
    (p_bonuses->>'greatExplanation')::boolean);
  return jsonb_build_object('puzzleId',approved_id);
end;
$$;

revoke all on function public.capture_queued_puzzle_original(),public.can_review_puzzles(text),
  public.assert_puzzle_reviewer(text),public.set_puzzle_reviewer(text,text,boolean),
  public.review_queued_puzzle(bigint,text,text,bigint,jsonb,bigint,jsonb,text)
  from public,anon,authenticated;
grant execute on function public.can_review_puzzles(text),
  public.set_puzzle_reviewer(text,text,boolean),
  public.review_queued_puzzle(bigint,text,text,bigint,jsonb,bigint,jsonb,text)
  to service_role;
revoke all on function public.approve_queued_puzzle(bigint,text,bigint,boolean,boolean),
  public.approve_queued_puzzle(bigint,text,bigint,boolean,boolean,boolean)
  from public,anon,authenticated;
grant execute on function public.approve_queued_puzzle(bigint,text,bigint,boolean,boolean),
  public.approve_queued_puzzle(bigint,text,bigint,boolean,boolean,boolean) to service_role;
notify pgrst,'reload schema';
commit;
