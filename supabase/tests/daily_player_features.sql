-- Run after daily_player_features.sql. All draws, gifts and notifications roll back.
begin;

do $$
declare
  first_day constant date := '2099-12-20';
  pool constant text[] := array['daily_player_fixture_a', 'daily_player_fixture_b'];
  first_player text;
  second_player text;
  registered_alias text;
  transfer_id bigint;
  original_transfer_count bigint;
  summary jsonb;
begin
  first_player := public.draw_daily_player(first_day, pool);
  second_player := public.draw_daily_player(first_day + 1, pool);
  if first_player is null or second_player is null or first_player = second_player
    or public.draw_daily_player(first_day, pool) is distinct from first_player
    or public.draw_daily_player(first_day + 2, pool) is distinct from first_player then
    raise exception 'Draws must be stable, unique per rotation and avoid immediate repeats';
  end if;

  select lower(username) into strict registered_alias from public.users
  where lower(username) <> 'admin' order by username limit 1;
  select count(*) into original_transfer_count from public.coin_transfers
  where sender_username = 'admin' and recipient_username = registered_alias
    and message = 'you are today''s player of the day!';
  summary := jsonb_build_object('username', first_player);
  perform public.finish_daily_player(first_day, summary, array[first_player, registered_alias]);
  perform public.finish_daily_player(first_day, summary, array[first_player, registered_alias]);
  perform public.finish_daily_player(
    first_day + 1, jsonb_build_object('username', second_player), array[second_player]
  );

  select reward_transfer_id into strict transfer_id from public.daily_player_features
  where featured_on = first_day and reward_recipient = registered_alias;
  if transfer_id is null
    or (select count(*) from public.coin_transfers
        where sender_username = 'admin' and recipient_username = registered_alias
          and message = 'you are today''s player of the day!') <> original_transfer_count + 1
    or (select count(*) from public.coin_transfers
        where id = transfer_id and sender_username = 'admin'
          and recipient_username = registered_alias and amount = 100
          and message = 'you are today''s player of the day!') <> 1
    or (select count(*) from public.notifications
        where coin_transfer_id = transfer_id and notification_type = 'coin_gift') <> 1
    or exists (select 1 from public.daily_player_features
      where featured_on = first_day + 1 and reward_recipient is not null) then
    raise exception 'Only registered winners receive one 100-coin gift and notification';
  end if;
end
$$;

select 'Daily rotation, registered alias reward and notification verified' as result;
rollback;
