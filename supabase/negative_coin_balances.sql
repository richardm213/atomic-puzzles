-- Apply in Firefox after prediction_accounting.sql and prediction_order_net_worth.sql.
begin;

alter table public.coin_accounts drop constraint if exists coin_accounts_balance_check;

-- Grading callers can still request a capped debit for other reasons. A puzzle
-- penalty is charged in full, while ordinary purchases still require funds.
create or replace function public.post_coin_transaction(
  p_username text, p_amount numeric, p_reason text, p_source_key text, p_metadata jsonb,
  p_created_at timestamptz, p_cap_debit boolean default false
) returns numeric language sql set search_path = '' as $$
  select public.post_coin_transaction_internal(
    p_username, p_amount, p_reason, p_source_key, p_metadata, p_created_at,
    p_cap_debit and p_reason is distinct from 'puzzle_attempted',
    coalesce(p_reason = 'puzzle_attempted', false)
  );
$$;

create or replace function public.reject_negative_balance_prediction_bid()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.side = 'buy' and new.status in ('open', 'partial') and new.remaining_quantity > 0
    and exists (
      select 1 from public.coin_accounts
      where username = new.username and balance < 0
    )
  then
    raise exception 'Cannot bet with a negative coin balance' using errcode = 'P0CB1';
  end if;
  return new;
end;
$$;

revoke all on function public.reject_negative_balance_prediction_bid()
  from public, anon, authenticated;

-- Amending replaces the old order with a new insert. Existing orders still
-- require sufficient available coins at fill time.
drop trigger if exists prediction_orders_check_buyer_balance on public.prediction_orders;
create trigger prediction_orders_check_buyer_balance
before insert on public.prediction_orders
for each row execute function public.reject_negative_balance_prediction_bid();

commit;
