begin;

create table if not exists public.discord_site_gifts (
  id text primary key check (id ~ '^[0-9]{17,20}$'),
  operator_id text not null check (operator_id ~ '^[0-9]{17,20}$'),
  recipient_username text not null,
  amount integer not null,
  message text,
  receipt jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.discord_site_gifts enable row level security;
revoke all on public.discord_site_gifts from public, anon, authenticated;

create or replace function public.gift_site_coins_from_discord(
  p_id text, p_operator_id text, p_recipient text, p_amount integer, p_message text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  prior public.discord_site_gifts%rowtype;
  sender constant text := 'seaside_tiramisu';
  recipient text := public.canonical_user_username(p_recipient);
  note text := nullif(btrim(p_message), '');
  gift jsonb;
begin
  if not coalesce(p_id ~ '^[0-9]{17,20}$' and p_operator_id ~ '^[0-9]{17,20}$'
      and recipient ~ '^[a-z0-9_-]{1,50}$' and p_amount between 1 and 100000
      and length(coalesce(note, '')) <= 280, false) then
    raise exception 'Invalid Discord site gift';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('discord-site-gift:' || p_id, 0));
  select * into prior from public.discord_site_gifts where id = p_id;
  if found then
    if (prior.operator_id, prior.recipient_username, prior.amount, prior.message)
      is distinct from (p_operator_id, recipient, p_amount, note) then
      raise exception 'Discord gift ID already used';
    end if;
    return prior.receipt;
  end if;

  if not exists(
    select 1 from public.discord_coin_links where username = sender and discord_id = p_operator_id
  ) then
    raise exception 'Discord site gift operator is unavailable';
  end if;

  gift := public.give_coins(sender, recipient, p_amount, note);
  insert into public.discord_site_gifts(id, operator_id, recipient_username, amount, message, receipt)
  values (p_id, p_operator_id, recipient, p_amount, note, gift);
  return gift;
end;
$$;

revoke all on function public.gift_site_coins_from_discord(text, text, text, integer, text)
  from public, anon, authenticated;
grant execute on function public.gift_site_coins_from_discord(text, text, text, integer, text)
  to service_role;
notify pgrst, 'reload schema';

commit;
