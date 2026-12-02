-- Firefox, current database only. All fixture state rolls back.
begin;

do $$
declare
  suffix text := substr(gen_random_uuid()::text, 1, 8);
  trader text := 'net-worth-trader-' || suffix;
  maker text := 'net-worth-maker-' || suffix;
  holdings_market text := 'net-worth-holdings-' || suffix;
  imported_market text := 'net-worth-imported-' || suffix;
  quote_market text := 'net-worth-quote-' || suffix;
  request_id uuid := gen_random_uuid();
  valid_order_id bigint;
begin
  insert into public.users (id, username) overriding system value values
    (-floor(random() * 9000000000000000)::bigint, trader),
    (-floor(random() * 9000000000000000)::bigint, maker);
  perform public.apply_coin_transaction(trader, 50, 'daily_bonus', trader || ':funding');
  perform public.apply_coin_transaction(maker, 500, 'daily_bonus', maker || ':funding');
  insert into public.prediction_markets (id, question, resolution_rules, resolution_source_url, closes_at, status)
  select id, 'Net worth regression', 'Fixture', 'https://atomicpuzzles.org/betting', now() + interval '1 day', status
  from (values (holdings_market, 'open'), (imported_market, 'closed'), (quote_market, 'open')) fixture(id, status);

  perform public.place_prediction_order(maker, holdings_market, 'no', 'buy', 60, 20);
  perform public.place_prediction_order(trader, holdings_market, 'yes', 'buy', 40, 20);
  if public.prediction_order_net_worth(trader) <> 50 then
    raise exception 'Purchase fees were not included in unsettled cost';
  end if;

  perform public.place_prediction_order(maker, holdings_market, 'yes', 'buy', 30, 10);
  perform public.place_prediction_order(trader, holdings_market, 'no', 'buy', 70, 10);
  if public.prediction_order_net_worth(trader) <> 48.78 then
    raise exception 'Pair redemption did not remove its share of the unsettled cost';
  end if;

  insert into public.prediction_position_credits (source_key, market_id, username, outcome, quantity, price_cents, cost_coins, credited_at)
  values (trader || ':imported', imported_market, trader, 'yes', 2, 60, 1.22, now() - interval '1 day');
  insert into public.prediction_positions (market_id, username, outcome, quantity)
  values (imported_market, trader, 'yes', 2);
  if public.prediction_order_net_worth(trader) <> 50 then
    raise exception 'Unsettled imported cost was not included';
  end if;

  -- 50 coins is exact net worth and exceeds the available wallet balance.
  valid_order_id := (public.place_prediction_order(trader, quote_market, 'yes', 'buy', 50, 100)->>'orderId')::bigint;
  begin
    perform public.place_prediction_order_once(trader, request_id, quote_market, 'yes', 'buy', 50, 101);
    raise exception 'An oversized order was accepted';
  exception when sqlstate 'P0NW1' then null;
  end;
  begin
    perform public.amend_prediction_order(trader, quote_market, valid_order_id, 50, 101);
    raise exception 'An oversized amendment was accepted';
  exception when sqlstate 'P0NW1' then null;
  end;
  if not exists (select 1 from public.prediction_orders where id = valid_order_id and status = 'open' and remaining_quantity = 100)
    or (select count(*) from public.prediction_orders where market_id = quote_market) <> 1
    or exists (select 1 from public.prediction_order_requests r where r.username = trader) then
    raise exception 'A rejected order or amendment changed the order book or request receipts';
  end if;

  -- Positive net worth from holdings cannot fund a bet while the wallet is negative.
  perform public.post_coin_transaction(trader,
    -(select balance from public.coin_accounts where username = trader) - 0.25,
    'puzzle_attempted', trader || ':puzzle-penalty', '{}', now(), true);
  if (select balance from public.coin_accounts where username = trader) <> -0.25 then
    raise exception 'The puzzle penalty did not take the wallet below zero';
  end if;
  begin
    perform public.place_prediction_order_once(trader, request_id, quote_market, 'yes', 'buy', 50, 1);
    raise exception 'A negative wallet placed a bid';
  exception when sqlstate 'P0CB1' then null;
  end;
  begin
    perform public.amend_prediction_order(trader, quote_market, valid_order_id, 50, 1);
    raise exception 'A negative wallet replaced a bid';
  exception when sqlstate 'P0CB1' then null;
  end;
  if not exists (select 1 from public.prediction_orders where id = valid_order_id and status = 'open') then
    raise exception 'Rejected amendment cancelled the original bid';
  end if;

  perform public.place_prediction_order(maker, quote_market, 'no', 'buy', 50, 1);
  if exists (select 1 from public.prediction_fills where market_id = quote_market)
    or (select balance from public.coin_accounts where username = trader) <> -0.25 then
    raise exception 'A resting bid filled from a negative wallet';
  end if;
  perform public.apply_coin_transaction(trader, 1.25, 'daily_bonus', trader || ':debt-repayment');
  perform public.place_prediction_order_once(trader, request_id, quote_market, 'yes', 'buy', 10, 1);
end;
$$;

rollback;
select 'PASS: net worth cost basis, order limit and atomic amendment rejection' as result;
