-- Run in Firefox after the opening intro catalog and play endpoints are deployed.
begin;
set local lock_timeout='5s';
lock table public.puzzles in share row exclusive mode;

with intro(set_id,set_name,fen,lead_in,solution,explanation) as (
  values
    (39,'Facing Nf3 e4','rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      null::text[],'1. Nf3 f6 2. e4',
      'Develop the knight before playing e4 against ...f6. This is the shared starting position for the defenses in this set.'),
    (1518,'Nh3 d4 Qd3 tricks','rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      null::text[],'1. Nh3 h6 2. d4 d5 3. Nc3 b5 4. Qd3',
      'Use Nh3 and d4 to set up Qd3. This line follows ...b5. The set also includes other Black move orders.'),
    (2101,'2N exf5','rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      null::text[],'1. Nf3 f6 2. Nc3 Nh6 3. g4 c6 4. d4 e6 5. e4 f5 6. exf5',
      'Develop both knights, build the center, and answer ...f5 with exf5. The capture removes both the e- and f-pawns involved in it.'),
    (2102,'Nf3 e4: Na6 defense','rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1',
      array['Nf3'],'1... f6 2. e4 d5 3. Nc3 Bg4 4. d4 Na6',
      'Black follows ...d5 and ...Bg4 with ...Na6. The knight can jump to b4 after exd5, as in the Qxd5 line.'),
    (2103,'Nf3 e4: Na6 Qxd5 line','rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1',
      array['Nf3'],'1... f6 2. e4 d5 3. Nc3 Bg4 4. d4 Na6 5. exd5 Nb4 6. Nd5 Qxd5',
      'After exd5, play ...Nb4. When White follows with Nd5, ...Qxd5 trades the queen for the knight on d5.')
), available as (
  select intro.*, s.event_date, s.players, p.id as existing_id
  from intro
  join public.puzzle_sets s on s.id=intro.set_id and s.event_name=intro.set_name
  left join public.puzzles p on p.opening_intro_set_id=s.id and p.deleted_at is null
)
insert into public.puzzles(id,fen,solution,event,event_name,event_date,players,puzzle_set_id,opening_intro_set_id,
  position_moves,explanation)
overriding system value
select (select coalesce(max(id),0) from public.puzzles)+row_number() over(order by set_id),
  fen,solution,set_name,set_name,event_date,players,set_id,set_id,to_jsonb(lead_in),explanation
from available where existing_id is null;

-- The normal publisher also allocates IDs under the puzzles table lock.
do $$
declare
  puzzle_id_sequence regclass := pg_get_serial_sequence('public.puzzles','id')::regclass;
begin
  if (select count(*) from public.puzzles
      where deleted_at is null and opening_intro_set_id in (39,1518,2101,2102,2103)) <> 5 then
    raise exception 'Expected all five opening intros';
  end if;
  if puzzle_id_sequence is not null then
    perform setval(puzzle_id_sequence, greatest(
      (select max(id) from public.puzzles), pg_sequence_last_value(puzzle_id_sequence)), true);
  end if;
end;
$$;

select opening_intro_set_id as set_id,id as puzzle_id,event_name,solution
from public.puzzles where opening_intro_set_id is not null and deleted_at is null order by set_id;

commit;
