-- Apply in Firefox after prediction_canonical_history.sql and prediction_request_safety.sql.
begin;

-- Match Coin Rankings: wallet balance plus the weighted cost of unsettled holdings.
-- Replay only strikes with live holdings, using the same event order and fee
-- allocation as replayPredictionPosition in shared/domain/predictionAccounting.ts.
create or replace function public.prediction_order_net_worth(p_username text)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare
  total numeric := coalesce((select balance from public.coin_accounts where username = p_username), 0);
  holding record;
  event record;
  quantities numeric[];
  costs numeric[];
  side_index integer;
  redemption_index integer;
  event_time timestamptz;
  redemption numeric;
begin
  -- The internal liquidity wallet is excluded from user position accounting.
  if p_username = 'prediction_admin' then return total; end if;

  for holding in
    select p.market_id,
      coalesce(sum(p.quantity) filter (where p.outcome = 'yes'), 0) as yes_quantity,
      coalesce(sum(p.quantity) filter (where p.outcome = 'no'), 0) as no_quantity
    from public.prediction_positions p join public.prediction_markets m on m.id = p.market_id
    where p.username = p_username and p.quantity > 0 and m.status in ('open', 'closed')
    group by p.market_id
  loop
    quantities := array[0, 0]::numeric[];
    costs := array[0, 0]::numeric[];
    event_time := null;

    for event in
      with fills as (
        select f.*, f.seller_username = p_username as is_sell,
          f.price_cents::numeric * f.quantity as weight
        from public.prediction_fills f
        where f.market_id = holding.market_id and (
          f.seller_username = p_username or
          (f.buyer_username = p_username and (f.pair_key is null or f.seller_username is null))
        )
      ), fees as (
        select (t.metadata->>'orderId')::numeric as order_id,
          sum(case when t.reason = 'prediction_trade_fee' then -t.amount
            else (t.metadata->>'fee')::numeric end) as amount
        from public.coin_transactions t
        where t.username = p_username and t.metadata->>'marketId' = holding.market_id
          and jsonb_typeof(t.metadata->'orderId') = 'number' and not (t.metadata ? 'positionCreditId')
          and (t.reason = 'prediction_trade_fee' or
            (t.reason in ('prediction_order_reserve', 'prediction_trade_credit') and
              jsonb_typeof(t.metadata->'fee') = 'number'))
        group by 1
      ), nettings as (
        select created_at, array_agg(quantity order by id) as quantities
        from public.prediction_position_nettings
        where market_id = holding.market_id and username = p_username
        group by created_at
      ), events as (
        select c.credited_at as at, 0 as kind, c.id, c.outcome, c.quantity, c.cost_coins as cost, false as is_sell
        from public.prediction_position_credits c
        where c.market_id = holding.market_id and c.username = p_username
        union all
        select f.created_at, 1, f.id, f.outcome, f.quantity,
          f.weight / 100 + coalesce(fee.amount, 0) * f.weight /
            sum(f.weight) over (partition by f.taker_order_id), f.is_sell
        from fills f left join fees fee on fee.order_id = f.taker_order_id
        union all
        select n.created_at, 2, 0, null, 0, 0, false from nettings n
      )
      select e.*, n.quantities as redemptions
      from events e left join nettings n on n.created_at = e.at
      order by e.at, e.kind, e.id
    loop
      if event_time is distinct from event.at then
        redemption_index := 1;
        event_time := event.at;
      end if;

      if event.kind < 2 then
        side_index := case when event.outcome = 'yes' then 1 else 2 end;
        if event.is_sell then
          if event.quantity > quantities[side_index] + 0.000001 then
            raise exception 'Prediction position history is incomplete';
          end if;
          costs[side_index] := case when event.quantity >= quantities[side_index] then 0
            else costs[side_index] * (quantities[side_index] - event.quantity) / quantities[side_index] end;
          quantities[side_index] := greatest(0, quantities[side_index] - event.quantity);
        else
          quantities[side_index] := quantities[side_index] + event.quantity;
          costs[side_index] := costs[side_index] + event.cost;
        end if;
      end if;

      -- A single order can fill and redeem several pairs at the same timestamp.
      -- Apply each recorded redemption as soon as its contracts are available.
      loop
        redemption := event.redemptions[redemption_index];
        exit when redemption is null or redemption > least(quantities[1], quantities[2]) + 0.000001;
        for side_index in 1..2 loop
          costs[side_index] := case when redemption >= quantities[side_index] then 0
            else costs[side_index] * (quantities[side_index] - redemption) / quantities[side_index] end;
          quantities[side_index] := greatest(0, quantities[side_index] - redemption);
        end loop;
        redemption_index := redemption_index + 1;
      end loop;
      if event.kind = 2 and redemption is not null then
        raise exception 'Prediction position history is incomplete';
      end if;
    end loop;

    if abs(quantities[1] - holding.yes_quantity) > 0.000001 or
       abs(quantities[2] - holding.no_quantity) > 0.000001 then
      raise exception 'Prediction position history is incomplete';
    end if;
    total := total + costs[1] + costs[2];
  end loop;

  return round(total, 10);
end;
$$;

create or replace function public.enforce_prediction_order_net_worth()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status not in ('open', 'partial') or new.remaining_quantity <= 0 then return new; end if;
  if tg_op = 'UPDATE' then
    if old.status in ('open', 'partial') and old.username = new.username and
      old.market_id = new.market_id and
      new.price_cents::numeric * new.remaining_quantity <= old.price_cents::numeric * old.remaining_quantity then
      return new;
    end if;
  end if;

  if new.price_cents::numeric * new.remaining_quantity / 100 > public.prediction_order_net_worth(new.username) then
    raise exception 'Order value exceeds your current net worth' using errcode = 'P0NW1';
  end if;
  return new;
end;
$$;

revoke all on function public.prediction_order_net_worth(text),
  public.enforce_prediction_order_net_worth() from public, anon, authenticated;
grant execute on function public.prediction_order_net_worth(text) to service_role;

drop trigger if exists prediction_orders_enforce_net_worth on public.prediction_orders;
create trigger prediction_orders_enforce_net_worth
before insert or update of username, market_id, price_cents, remaining_quantity, status on public.prediction_orders
for each row execute function public.enforce_prediction_order_net_worth();

-- Keep the original order size and fills for history, and preserve the priority
-- of any remaining contracts. Sell orders release their excess reservations.
do $$
declare
  resting record;
  resized integer := 0;
  cancelled integer := 0;
begin
  for resting in
    with active_orders as materialized (
      select o.* from public.prediction_orders o join public.prediction_markets m on m.id = o.market_id
      where o.status in ('open', 'partial') and o.remaining_quantity > 0
        and (o.expires_at is null or o.expires_at > now())
        and m.status = 'open' and m.closes_at > now()
    ), wallets as materialized (
      select username, greatest(0, public.prediction_order_net_worth(username)) as net_worth
      from (select distinct username from active_orders) owners
    )
    select o.*, floor(w.net_worth * 100 / o.price_cents)::integer as allowed_quantity
    from active_orders o join wallets w using (username)
    where o.price_cents::numeric * o.remaining_quantity / 100 > w.net_worth
    order by o.id
  loop
    if resting.side = 'sell' then
      update public.prediction_positions
      set reserved_quantity = reserved_quantity - (resting.remaining_quantity - resting.allowed_quantity),
          updated_at = now()
      where market_id = resting.market_id and username = resting.username and outcome = resting.outcome;
      if not found then raise exception 'Sell order % has no reservation', resting.id; end if;
    end if;

    update public.prediction_orders
    set remaining_quantity = resting.allowed_quantity,
        status = case when resting.allowed_quantity = 0 then 'cancelled' else resting.status end,
        updated_at = now()
    where id = resting.id;
    if resting.allowed_quantity = 0 then cancelled := cancelled + 1;
    else resized := resized + 1;
    end if;
  end loop;
  raise notice 'Resting orders resized: %, cancelled: %', resized, cancelled;
end;
$$;

notify pgrst, 'reload schema';
commit;
