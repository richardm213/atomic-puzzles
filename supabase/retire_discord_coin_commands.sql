-- Retire the old bot-only gift and return RPCs after the shared-wallet cutover.
-- Keep the functions and receipt tables for historical records.
begin;
do $$
begin
  if to_regprocedure('public.gift_site_coins_from_discord(text,text,text,integer,text)') is not null then
    revoke execute on function public.gift_site_coins_from_discord(text, text, text, integer, text)
      from public, anon, authenticated, service_role;
  end if;
  if to_regprocedure('public.return_discord_coins(text,text,text,integer,text)') is not null then
    revoke execute on function public.return_discord_coins(text, text, text, integer, text)
      from public, anon, authenticated, service_role;
  end if;
end;
$$;
notify pgrst, 'reload schema';
commit;
