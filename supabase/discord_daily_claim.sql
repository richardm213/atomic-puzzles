-- The bot uses a claim-only credential. Store its SHA-256 hash in Vault under
-- discord_daily_claim_sha256 and keep the original token in the bot environment.
begin;

create or replace function public.claim_discord_daily_coins(
  p_discord_id text, p_username text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
set timezone = 'UTC'
as $$
declare
  bot_token text := nullif(current_setting('request.headers', true), '')::jsonb
    ->> 'x-discord-daily-token';
  token_hash text;
  account_username text;
  claim jsonb;
begin
  if bot_token is null or bot_token !~ '^[0-9a-f]{64}$' then
    raise insufficient_privilege using message = 'Invalid daily claim credential';
  end if;
  select decrypted_secret into token_hash
  from vault.decrypted_secrets where name = 'discord_daily_claim_sha256';
  if token_hash is distinct from encode(sha256(convert_to(bot_token, 'UTF8')), 'hex') then
    raise insufficient_privilege using message = 'Invalid daily claim credential';
  end if;

  select username into account_username from public.discord_coin_links
  where discord_id = p_discord_id and username = p_username;
  if not found then return jsonb_build_object('status', 'unlinked'); end if;

  begin
    claim := public.claim_daily_coins(account_username);
  exception when raise_exception then
    if sqlerrm <> 'Daily bonus already claimed' then raise; end if;
    return jsonb_build_object('status', 'already_claimed');
  end;
  return jsonb_build_object('status', 'claimed', 'awarded', claim->'awarded');
end;
$$;

revoke all on function public.claim_discord_daily_coins(text, text)
  from public, anon, authenticated;
grant execute on function public.claim_discord_daily_coins(text, text) to anon;
notify pgrst, 'reload schema';
commit;
