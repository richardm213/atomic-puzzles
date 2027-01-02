begin;

-- Keep the historical replay seeds independent of changes to the display bands.
create or replace function public.puzzle_level_for_rating(
  p_rating double precision, p_attempts integer, p_successes integer
) returns smallint language sql immutable set search_path = public as $$
  select case
    when p_rating >= 2765 then 6
    when p_rating >= 2550 then 5
    when p_rating >= 2125 then 4
    when p_rating >= 1875 then 3
    when p_rating >= 1625 then 2
    else 1
  end::smallint;
$$;

do $$
declare
  definition text;
  old_seed text := 'when estimate.attempts < 4 then 3::smallint';
  new_seed text := old_seed || E'\n        when estimate.estimated_rating >= 2375 then 5::smallint';
  target regprocedure;
begin
  definition := pg_get_functiondef('public.rebuild_puzzle_ratings_from_history()'::regprocedure);
  if strpos(definition, new_seed) = 0 then
    if strpos(definition, old_seed) = 0 then raise exception 'Unexpected replay seed calculation'; end if;
    execute replace(definition, old_seed, new_seed);
  end if;

  -- The new tier uses the same reward as V5 in both the current and legacy paths.
  foreach target in array array[
    'public.submit_puzzle_run_attempt(uuid,text,text,text,text,uuid,integer,text,text)'::regprocedure,
    'public.award_coins_for_puzzle_attempt()'::regprocedure
  ] loop
    definition := pg_get_functiondef(target);
    if strpos(definition, 'when 6 then 10') = 0 then
      if strpos(definition, 'when 5 then 10') = 0 then raise exception 'Unexpected reward calculation for %', target; end if;
      execute replace(definition, 'when 5 then 10', 'when 5 then 10 when 6 then 10');
    end if;
  end loop;
end $$;

-- The dashboard rebuild has already replayed the history. Reclassify its results
-- without replaying the attempts a second time or changing the numeric ratings.
update public.puzzle_ratings
set computed_level = public.puzzle_level_for_rating(rating, attempts, successes)
where human_level is null and attempts >= 4
  and computed_level is distinct from public.puzzle_level_for_rating(rating, attempts, successes);

update public.puzzles p
set puzzle_level = r.computed_level
from public.puzzle_ratings r
where p.id = r.puzzle_id and r.human_level is null
  and p.puzzle_level is distinct from r.computed_level;

do $$
begin
  if exists (
    select 1 from public.puzzles p join public.puzzle_ratings r on p.id = r.puzzle_id
    where p.deleted_at is null and r.human_level is null and r.attempts >= 4
      and (p.puzzle_level <> r.computed_level or (r.rating >= 2765) <> (r.computed_level = 6))
  ) then raise exception 'Puzzle rating level mismatch'; end if;
end $$;
commit;
