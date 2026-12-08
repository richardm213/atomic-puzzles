-- Run after puzzle deletion, rating, and creator leaderboard functions are installed.
begin;
set local lock_timeout = '8s';
set local statement_timeout = '3min';

lock table public.puzzle_progress in share row exclusive mode;

create or replace view public.active_puzzle_progress
with (security_invoker = true) as
select progress.username, progress.puzzle_id, progress.first_attempt_at,
       progress.first_attempt_duration_ms, progress.puzzle_correct, progress.rated
from public.puzzle_progress progress
join public.puzzles puzzle on puzzle.id = progress.puzzle_id::bigint
where puzzle.deleted_at is null;

revoke all on public.active_puzzle_progress from public, anon, authenticated;

-- Add the archive filters to the installed routines without replacing their
-- rating formulas or changing the original attempt and vote records.
do $migration$
declare
  patch record;
  definition text;
  matches integer;
begin
  for patch in
    select * from (values
      ('public.rebuild_puzzle_ratings_from_history()', 2,
        'from public.puzzle_progress progress', 'from public.active_puzzle_progress progress'),
      ('public.get_puzzle_leaderboard(text,text)', 1,
        'from public.puzzle_progress progress', 'from public.active_puzzle_progress progress'),
      ('public.refresh_puzzle_user_average_time(text)', 1,
        'from public.puzzle_progress progress', 'from public.active_puzzle_progress progress'),
      ('public.rate_first_puzzle_attempt_v2()', 1,
        'if not new.rated then',
        $sql$if not new.rated or not exists (
    select 1 from public.puzzles where id = numeric_puzzle_id and deleted_at is null
  ) then$sql$),
      ('public.get_puzzle_creator_leaderboard(text,text)', 1,
        'where nullif(btrim(coalesce(puzzle.author',
        'where puzzle.deleted_at is null and nullif(btrim(coalesce(puzzle.author'),
      ('public.get_puzzle_creator_leaderboard(text,text)', 1,
        'from public.puzzle_votes vote',
        $sql$from public.puzzle_votes vote
    join public.puzzles puzzle on puzzle.id = vote.puzzle_id and puzzle.deleted_at is null$sql$),
      ('public.get_puzzle_creator_leaderboard_months()', 1,
        'where puzzle.created_at is not null',
        'where puzzle.deleted_at is null and puzzle.created_at is not null'),
      ('public.soft_delete_puzzle(bigint,text)', 1,
        'select * into puzzle_row',
        $sql$lock table public.puzzle_progress in share row exclusive mode;

  select * into puzzle_row$sql$),
      ('public.restore_deleted_puzzle(bigint,text)', 1,
        'select id into deletion_id',
        $sql$lock table public.puzzle_progress in share row exclusive mode;

  select id into deletion_id$sql$)
    ) as patches(function_name, expected_matches, old_sql, new_sql)
  loop
    definition := pg_get_functiondef(patch.function_name::regprocedure);
    if strpos(definition, patch.new_sql) > 0 then
      continue;
    end if;
    matches := (length(definition) - length(replace(definition, patch.old_sql, '')))
      / length(patch.old_sql);
    if matches <> patch.expected_matches then
      raise exception 'Unexpected archive-stat migration target: % (% matches)',
        patch.function_name, matches;
    end if;
    execute replace(definition, patch.old_sql, patch.new_sql);
  end loop;
end;
$migration$;

create or replace function public.refresh_puzzle_archive_ratings(p_puzzle_ids bigint[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  solver text;
begin
  if not exists (
    select 1 from public.puzzle_progress progress
    where progress.puzzle_catalog_id = any(p_puzzle_ids) and progress.rated
  ) then
    return;
  end if;

  -- Rating updates depend on earlier games, so replay the active history in order.
  perform public.rebuild_puzzle_ratings_from_history();
  for solver in
    select distinct progress.username from public.puzzle_progress progress
    where progress.puzzle_catalog_id = any(p_puzzle_ids) and progress.rated
  loop
    perform public.refresh_puzzle_user_average_time(solver);
  end loop;
end;
$$;

create or replace function public.refresh_puzzle_stats_on_archive_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.refresh_puzzle_archive_ratings(array[new.id]);
  return null;
end;
$$;

revoke all on function public.refresh_puzzle_archive_ratings(bigint[]),
  public.refresh_puzzle_stats_on_archive_change() from public, anon, authenticated;

drop trigger if exists refresh_puzzle_stats_on_archive_change on public.puzzles;
create trigger refresh_puzzle_stats_on_archive_change
after update of deleted_at on public.puzzles
for each row when ((old.deleted_at is null) <> (new.deleted_at is null))
execute function public.refresh_puzzle_stats_on_archive_change();

select public.refresh_puzzle_archive_ratings(array(
  select id from public.puzzles where deleted_at is not null
));

do $$
begin
  if exists (
    select 1 from public.puzzle_rating_events event
    join public.puzzles puzzle on puzzle.id = event.puzzle_id
    where puzzle.deleted_at is not null
  ) then
    raise exception 'Archived puzzles still have active rating events';
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
