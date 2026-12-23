-- Apply site_raffles.sql first. All test entries, transfers and notifications roll back.
begin;
do $$
declare
  test_id text := 'test-raffle-' || gen_random_uuid();
  a text := 'raf_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  b text := 'raf_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  c text := 'raf_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  rejected boolean := false;
begin
  insert into public.users (username) values (a), (b), (c);
  insert into public.site_raffles (id, draw_at, prize_coins, winner_count, prize_message)
  values (test_id, clock_timestamp() + interval '1 hour', 500, 2, 'Raffle regression test');

  perform public.enter_site_raffle(test_id, a, false);
  perform public.enter_site_raffle(test_id, a, true);
  perform public.enter_site_raffle(test_id, a, true);
  perform public.enter_site_raffle(test_id, b, false);
  perform public.enter_site_raffle(test_id, c, false);
  if (public.site_raffle_status(test_id, a)->>'entries')::integer <> 2 or
      (public.site_raffle_status(test_id, b)->>'entries')::integer <> 1 or
      (select count(*) from public.site_raffle_entries where raffle_id = test_id) <> 3 then
    raise exception 'Entries must be unique per account and registration must add one ticket';
  end if;

  perform public.draw_site_raffle(test_id);
  if exists (select 1 from public.site_raffles where id = test_id and drawn_at is not null) then
    raise exception 'Early draw was allowed';
  end if;

  update public.site_raffles set draw_at = clock_timestamp() - interval '1 second' where id = test_id;
  begin
    perform public.enter_site_raffle(test_id, b, true);
  exception when invalid_parameter_value then rejected := true;
  end;
  if not rejected then raise exception 'Entry accepted after closing'; end if;

  perform public.draw_site_raffle(test_id);
  perform public.draw_site_raffle(test_id);
  if jsonb_array_length(public.site_raffle_status(test_id, null)->'winners') <> 2 or
      (select count(*) from public.site_raffle_entries where raffle_id = test_id and winner_rank is not null) <> 2 or
      (select count(*) from public.coin_transfers where recipient_username in (a,b,c) and amount = 500) <> 2 or
      (select count(*) from public.notifications where recipient_username in (a,b,c) and notification_type = 'coin_gift') <> 2 then
    raise exception 'The raffle must award exactly two distinct winners once';
  end if;
end;
$$;
rollback;
select 'PASS: unique entries, registration bonus, deadline, two winners, exactly-once coins and notifications' as result;
