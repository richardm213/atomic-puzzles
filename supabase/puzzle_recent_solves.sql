begin;

alter table public.puzzle_solver_states
  add column if not exists last_practice_solve_at timestamptz;

-- Keep practice out of rated history. A later miss or resignation cannot
-- turn an old solve into a recent one.
do $$
declare
  definition text := pg_get_functiondef('public.submit_puzzle_run_attempt(uuid,text,text,text,text,uuid,integer,text,text)'::regprocedure);
  marker text := 'practice_resolution_id=p_attempt_id,last_attempted_at=at_time';
begin
  if position('last_practice_solve_at' in definition) = 0 then
    if position(marker in definition) = 0 then
      raise exception 'Unexpected practice grading function';
    end if;
    execute replace(definition, marker, marker || ',
      last_practice_solve_at=case when p_outcome=''correct'' then at_time else state.last_practice_solve_at end');
  end if;
end $$;

create or replace function public.get_puzzle_grading_state(p_username text, p_puzzle_id text)
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'runId', r.id,
    'graded', intro.opening_intro_set_id is not null or (coalesce(s.graded_solve_count,0)<2 and not coalesce(e.permanent,false)
      and coalesce(r.graded,
      coalesce(greatest(s.grading_available_at,
        case when e.category in ('creator','reviewer','abuse') then e.expires_at end),
        '-infinity'::timestamptz) <= now())),
    'availableAt', case when intro.opening_intro_set_id is not null or coalesce(s.graded_solve_count,0)>=2 then null else greatest(s.grading_available_at,
      case when e.expires_at > now() and e.category in ('creator','reviewer','abuse') then e.expires_at end) end,
    'permanent', intro.opening_intro_set_id is null and (coalesce(e.permanent, false) or coalesce(s.graded_solve_count,0)>=2),
    'hasAttempted', p.username is not null,
    'hasSolved', coalesce(p.has_solved, false),
    'lastSolvedAt', greatest(s.last_practice_solve_at, s.first_graded_solve_at,
      case when p.puzzle_correct then p.first_attempt_at end,
      (select max(l.attempted_at) from public.puzzle_attempt_move_logs l
       where l.username=q.username and l.puzzle_id=q.puzzle_id and l.outcome='correct')),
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

commit;
