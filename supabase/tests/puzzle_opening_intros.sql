-- Run in Firefox after the opening intro schema. Always rolls back.
begin;
do $$
declare
  solver constant text := 'opening_intro_regression';
  intro_id bigint;
  opening_set bigint;
  result jsonb;
  outcome text;
  active_run uuid;
begin
  lock table public.puzzles in share row exclusive mode;
  insert into public.users(id,username) overriding system value values(-17771778,solver);
  select max(id)+1 into intro_id from public.puzzles;
  select id into strict opening_set from public.puzzle_sets where event_name='2N exf5';
  -- Reuse the published intro when running the regression after content rollout.
  if exists (select 1 from public.puzzles where opening_intro_set_id=opening_set and deleted_at is null) then
    select id into strict intro_id from public.puzzles
      where opening_intro_set_id=opening_set and deleted_at is null;
  else
    insert into public.puzzles(id,fen,solution,event_name,puzzle_set_id,opening_intro_set_id)
    overriding system value
    values(intro_id,'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1','1. Nf3','2N exf5',opening_set,opening_set);
  end if;

  foreach outcome in array array['incorrect','correct','correct','correct'] loop
    result := public.submit_puzzle_run_attempt(gen_random_uuid(),solver,intro_id::text,
      outcome,'*',active_run,1500,'1. e3','1. Nf3');
    if (result->>'rated')::boolean is not false or (result->>'graded')::boolean is not true
      or (result->>'coinDelta')::numeric is distinct from 0
      or result->'ratingEvent' is distinct from 'null'::jsonb
      or (result#>>'{grading,graded}')::boolean is not true then
      raise exception 'Unexpected opening intro result: %', result;
    end if;
    active_run := (result#>>'{grading,runId}')::uuid;
  end loop;

  if (select count(*) from public.puzzle_attempt_move_logs
      where username=solver and puzzle_attempt_move_logs.puzzle_id=intro_id and not rated) <> 4
    or not exists (select 1 from public.puzzle_progress
      where username=solver and puzzle_progress.puzzle_id=intro_id::text and has_solved and not rated)
    or exists (select 1 from public.puzzle_rating_events where username=solver)
    or exists (select 1 from public.puzzle_rating_exclusions where username=solver)
    or exists (select 1 from public.coin_transactions where username=solver
      and reason in ('puzzle_correct','puzzle_attempted')) then
    raise exception 'Opening intro history, rating or ledger differs from expected';
  end if;
end;
$$;
select 'PASS: opening intro logs misses and repeat solves with no coins or rating' as result;
rollback;
