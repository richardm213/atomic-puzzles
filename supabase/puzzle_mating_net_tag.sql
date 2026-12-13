-- Add Mating net without replacing the database's existing motif list.
begin;

insert into public.puzzle_tag_hierarchy (tag, parent_tag)
values ('mating_net', null)
on conflict (tag) do nothing;

do $$
declare
  current_definition text;
  updated_definition text;
begin
  select pg_get_constraintdef(oid) into strict current_definition
  from pg_constraint
  where conrelid = 'public.puzzles'::regclass and conname = 'puzzles_tags_valid';

  if position('mating_net' in current_definition) = 0 then
    updated_definition := replace(current_definition, 'tags <@ ''{', 'tags <@ ''{mating_net,');
    if updated_definition = current_definition then
      raise exception 'Unexpected puzzle tag constraint; no changes applied';
    end if;
    alter table public.puzzles drop constraint puzzles_tags_valid;
    execute 'alter table public.puzzles add constraint puzzles_tags_valid ' || updated_definition;
  end if;
end;
$$;

commit;
