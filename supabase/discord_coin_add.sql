begin;

create or replace function public.add_discord_coins(
  p_username text, p_discord_id text, p_id uuid, p_amount integer
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  receipt jsonb;
begin
  if not coalesce(p_username ~ '^[a-z0-9_-]{1,50}$'
    and p_discord_id ~ '^[0-9]{17,20}$' and p_id is not null and p_amount > 0, false) then
    raise exception 'Invalid Discord coin transfer';
  end if;

  receipt := public.convert_discord_coins(p_username, p_id, p_amount);
  -- Check the actual receipt so a stale or concurrently changed link cannot direct a debit elsewhere.
  if not exists (
    select 1 from public.discord_coin_transfers
    where id = p_id and discord_id = p_discord_id and username = p_username
  ) then
    raise exception 'Your Discord link is unavailable';
  end if;
  return receipt;
end;
$$;

revoke all on function public.add_discord_coins(text, text, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.add_discord_coins(text, text, uuid, integer)
  to service_role;
notify pgrst, 'reload schema';

commit;
