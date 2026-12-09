begin;

alter table public.puzzle_set_memberships
  add column if not exists position integer check (position >= 0);

comment on column public.puzzle_set_memberships.position is
  'Optional display order within this set. Unpositioned members fall back to puzzle ID order.';

alter table public.puzzles
  add column if not exists complete_on_any_move boolean not null default false
  check (not complete_on_any_move or opening_intro_set_id is not null);

comment on column public.puzzles.complete_on_any_move is
  'Unrated set intro completed by any legal move on the starting board.';

notify pgrst, 'reload schema';
commit;
