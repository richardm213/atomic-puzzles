begin;

create table if not exists public.daily_player_features (
  featured_on date primary key,
  username text not null,
  rotation integer not null,
  summary jsonb,
  reward_recipient text,
  reward_transfer_id bigint references public.coin_transfers(id),
  unique (rotation, username)
);

alter table public.daily_player_features enable row level security;
revoke all on public.daily_player_features from public, anon, authenticated;
grant select on public.daily_player_features to service_role;

create or replace function public.draw_daily_player(p_day date, p_usernames text[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_rotation integer;
  previous_player text;
  selected text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('daily_player_features'));
  select username into selected from public.daily_player_features where featured_on = p_day;
  if found then return selected; end if;

  select coalesce(max(rotation), 1) into current_rotation from public.daily_player_features;
  select username into previous_player from public.daily_player_features
  order by featured_on desc limit 1;

  select candidate into selected from pg_catalog.unnest(p_usernames) as candidate
  where not exists (
    select 1 from public.daily_player_features history
    where history.rotation = current_rotation and history.username = candidate
  )
  order by pg_catalog.random() limit 1;

  if not found then
    select candidate into selected from pg_catalog.unnest(p_usernames) as candidate
    order by (candidate = previous_player), pg_catalog.random() limit 1;
    if not found then return null; end if;
    current_rotation := current_rotation + 1;
  end if;

  insert into public.daily_player_features (featured_on, username, rotation)
  values (p_day, selected, current_rotation);
  return selected;
end;
$$;

create or replace function public.finish_daily_player(
  p_day date,
  p_summary jsonb,
  p_lichess_names text[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  reward_amount constant integer := 100;
  award_sender constant text := 'admin';
  selected public.daily_player_features%rowtype;
  pending public.daily_player_features%rowtype;
  transfer jsonb;
  admin_balance numeric;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('daily_player_features'));
  select * into selected from public.daily_player_features where featured_on = p_day;
  if not found then raise exception 'No player was selected for this day'; end if;

  if selected.summary is null then
    if p_summary->>'username' is distinct from selected.username then
      raise exception 'The summary does not match the selected player';
    end if;

    update public.daily_player_features
    set summary = p_summary,
        reward_recipient = (
          select lower(u.username)
          from pg_catalog.unnest(p_lichess_names) with ordinality as account(username, priority)
          join public.users u on lower(u.username) = account.username
          where lower(u.username) <> award_sender
          order by account.priority limit 1
        )
    where featured_on = p_day returning * into selected;
  end if;

  -- Keep the feature available if the admin wallet needs funding. A later
  -- request can process any outstanding gifts in chronological order.
  for pending in
    select * from public.daily_player_features f
    where f.reward_recipient is not null and f.reward_transfer_id is null
      and exists (select 1 from public.users u where lower(u.username) = f.reward_recipient)
    order by f.featured_on
  loop
    select balance into admin_balance from public.coin_accounts
    where username = award_sender for update;
    exit when coalesce(admin_balance, 0) < reward_amount;

    transfer := public.give_coins(
      award_sender, pending.reward_recipient, reward_amount, 'you are today''s player of the day!'
    );
    update public.daily_player_features set reward_transfer_id = (transfer->>'transferId')::bigint
    where featured_on = pending.featured_on;
  end loop;

  return selected.summary;
end;
$$;

revoke all on function public.draw_daily_player(date, text[]),
  public.finish_daily_player(date, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.draw_daily_player(date, text[]),
  public.finish_daily_player(date, jsonb, text[]) to service_role;
notify pgrst, 'reload schema';

commit;
