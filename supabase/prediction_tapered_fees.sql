begin;

-- Keep the 2% taker fee through 89¢, then scale it with the remaining payout.
create or replace function public.prediction_taker_fee(p_price_cents integer, p_quantity integer)
returns numeric
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select round(p_price_cents::numeric * p_quantity / 100 * 0.02
    * least(1::numeric, (100 - p_price_cents)::numeric / 11), 6);
$$;

-- Retain the installed matching, funding, expiry and self-bet guards. Both incoming
-- buys and sells are charged at the actual execution price; makers remain fee-free.
do $$
declare
  definition text := pg_get_functiondef(
    'public.place_prediction_order(text,text,text,text,integer,integer)'::regprocedure
  );
  old_fee text := 'taker_fee := round(trade_amount * 0.02, 6);';
  new_fee text := 'taker_fee := public.prediction_taker_fee(execution_price, match_quantity);';
  old_receipt text := '''fee'', taker_fee';
  new_receipt text := '''fee'', taker_fee, ''feeSchedule'', ''tapered-v1''';
begin
  if (length(definition) - length(replace(definition, old_fee, ''))) / length(old_fee) = 2 then
    if (length(definition) - length(replace(definition, old_receipt, ''))) / length(old_receipt) <> 3 then
      raise exception 'Unexpected prediction fee receipt implementation';
    end if;
    definition := replace(definition, old_fee, new_fee);
    definition := replace(definition, old_receipt || ')',
      '''priceCents'', execution_price, ''quantity'', match_quantity, ' || old_receipt || ')');
    execute replace(definition, old_receipt, new_receipt);
  elsif (length(definition) - length(replace(definition, new_fee, ''))) / length(new_fee) <> 2
    or (length(definition) - length(replace(definition, new_receipt, ''))) / length(new_receipt) <> 3 then
    raise exception 'Unexpected prediction order fee implementation';
  end if;
end;
$$;

-- The exposure guard replays the same weighted holdings as the application. Match
-- modern receipts to individual fills and keep order-level allocation for old receipts.
do $$
declare
  definition text := pg_get_functiondef('public.prediction_order_net_worth(text)'::regprocedure);
  old_fees text := $old$      ), fees as (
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
$old$;
  new_fees text := $new$      ), fee_receipts as (
        select case when jsonb_typeof(t.metadata->'orderId') = 'number'
            then (t.metadata->>'orderId')::numeric end as order_id,
          case when jsonb_typeof(t.metadata->'makerOrderId') = 'number'
            then (t.metadata->>'makerOrderId')::numeric end as maker_id,
          case when jsonb_typeof(t.metadata->'fillId') = 'number'
            then (t.metadata->>'fillId')::numeric end as receipt_fill_id,
          case when t.reason = 'prediction_trade_fee' then -t.amount
            else (t.metadata->>'fee')::numeric end as amount
        from public.coin_transactions t
        where t.username = p_username and t.metadata->>'marketId' = holding.market_id
          and not (t.metadata ? 'positionCreditId')
          and (t.reason = 'prediction_trade_fee' or
            (t.reason in ('prediction_order_reserve', 'prediction_trade_credit') and
              jsonb_typeof(t.metadata->'fee') = 'number'))
      ), matched_fees as (
        select r.order_id, coalesce(by_id.id, by_pair.id) as fill_id, r.amount
        from fee_receipts r
        left join fills by_id on by_id.id = r.receipt_fill_id
        left join fills by_pair on by_id.id is null
          and by_pair.taker_order_id = r.order_id and by_pair.maker_order_id = r.maker_id
        where r.amount <> 0
      ), fees_by_fill as (
        select fill_id, sum(amount) as amount from matched_fees
        where fill_id is not null group by fill_id
      ), fees_by_order as (
        select order_id, sum(amount) as amount from matched_fees
        where fill_id is null group by order_id
$new$;
  old_cost text := $old$          f.weight / 100 + coalesce(fee.amount, 0) * f.weight /
            sum(f.weight) over (partition by f.taker_order_id), f.is_sell
        from fills f left join fees fee on fee.order_id = f.taker_order_id$old$;
  new_cost text := $new$          f.weight / 100 + coalesce(exact_fee.amount,
            order_fee.amount * f.weight / nullif(sum(f.weight) filter (where exact_fee.fill_id is null)
              over (partition by f.taker_order_id), 0), 0), f.is_sell
        from fills f
        left join fees_by_fill exact_fee on exact_fee.fill_id = f.id
        left join fees_by_order order_fee on order_fee.order_id = f.taker_order_id$new$;
begin
  if strpos(definition, old_fees) > 0 and strpos(definition, old_cost) > 0 then
    execute replace(replace(definition, old_fees, new_fees), old_cost, new_cost);
  elsif strpos(definition, new_fees) = 0 or strpos(definition, new_cost) = 0 then
    raise exception 'Unexpected prediction net worth fee implementation';
  end if;
end;
$$;

commit;
