-- Keep publication rewards separate from the notification for a reviewed submission.
create or replace function public.create_puzzle_approval_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  puzzle_author text := lower(btrim(new.author));
begin
  if puzzle_author in ('seaside_tiramisu', 'wolfram_ep', 'randoomplayer', 'maracker') then
    return new;
  end if;

  insert into public.notifications (recipient_username, notification_type, puzzle_id)
  select u.username, 'puzzle_approved', new.id
  from public.users u
  where u.username = puzzle_author
  on conflict do nothing;
  return new;
end;
$$;
