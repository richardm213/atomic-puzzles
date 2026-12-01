-- Seed the Black-side Na6 set and its unrated opening intro.
begin;

do $$
declare
  set_name constant text := 'Nf3 e4: Na6 defense (Black)';
  member_ids constant bigint[] := array[54, 683, 877, 1386, 1544, 1751, 2170, 2327, 2359, 2360, 3174];
  set_id bigint;
begin
  insert into public.puzzle_sets (event_name) values (set_name)
  on conflict do nothing;

  select id into strict set_id
  from public.puzzle_sets
  where event_name = set_name and event_date = '' and players = '{}'::text[];

  if (select count(*) from public.puzzles
      where id = any(member_ids) and deleted_at is null and has_solution
        and opening_intro_set_id is null and split_part(fen, ' ', 2) = 'b')
      <> cardinality(member_ids) then
    raise exception 'Expected all active Black-side Na6 puzzles';
  end if;

  insert into public.puzzle_set_memberships (puzzle_id, puzzle_set_id, is_primary)
  select puzzle_id, set_id, false from unnest(member_ids) as member(puzzle_id)
  on conflict (puzzle_id, puzzle_set_id) do nothing;

  insert into public.puzzles (
    fen, solution, event, event_name, puzzle_set_id, opening_intro_set_id, position_moves, explanation
  )
  select 'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1',
    '1... f6 2. e4 d5 3. Nc3 Bg4 4. d4 Na6', set_name, set_name, set_id, set_id, '["Nf3"]'::jsonb,
    'Answer Nf3 with ...f6 and challenge e4 with ...d5. After Nc3, develop the bishop to g4 and meet d4 with ...Na6.'
  where not exists (
    select 1 from public.puzzles where opening_intro_set_id = set_id and deleted_at is null
  );
end;
$$;

commit;
