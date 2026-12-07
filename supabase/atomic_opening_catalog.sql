create table if not exists public.atomic_opening_catalog (
  id text primary key check (id ~ '^[0-9a-f]{64}$'),
  name text not null check (btrim(name) <> ''),
  fen text not null,
  moves text[] not null,
  san text[] not null,
  games integer not null check (games >= 0),
  check (cardinality(moves) = cardinality(san))
);

alter table public.atomic_opening_catalog enable row level security;
grant select on public.atomic_opening_catalog to anon, authenticated;
grant all on public.atomic_opening_catalog to service_role;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'atomic_opening_catalog'
      and policyname = 'Opening catalog is public'
  ) then
    create policy "Opening catalog is public"
      on public.atomic_opening_catalog for select to anon, authenticated using (true);
  end if;
end $$;
