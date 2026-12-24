-- Exercise first-login attribution and automatic reward without persisting test accounts.
begin;
do $$
declare
  referrer_name text := 'ref_test_'||txid_current();
  other_referrer text := 'ref_other_'||txid_current();
  new_player text := 'ref_new_'||txid_current();
  existing_player text := 'ref_existing_'||txid_current();
  self_player text := 'ref_self_'||txid_current();
  second_player text := 'ref_second_'||txid_current();
  claim public.referral_claims%rowtype;
  puzzle_key text;
  attempts integer := 0;
  queued public.puzzles_queue%rowtype;
begin
  insert into public.users(username) values(referrer_name),(other_referrer),(existing_player);
  perform public.register_referred_user(existing_player,referrer_name);
  perform public.register_referred_user(self_player,self_player);
  perform public.register_referred_user(new_player,referrer_name);
  perform public.register_referred_user(new_player,other_referrer);
  if (select count(*) from public.referral_claims where referred in (existing_player,self_player,new_player)) <> 1
    or not exists(select 1 from public.referral_claims where referrer=referrer_name
      and referred=new_player and via_link and status='pending') then
    raise exception 'First-login attribution failed';
  end if;
  for puzzle_key in select id::text from public.puzzles
    where deleted_at is null and opening_intro_set_id is null order by id limit 10
  loop
    perform public.submit_puzzle_run_attempt(gen_random_uuid(),new_player,puzzle_key,
      'correct','1. e4 *',null,20000,null,'1. e4');
    attempts := attempts+1;
    if attempts=9 then
      queued := public.enqueue_puzzle_with_position_history(jsonb_build_object(
        'fen','rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
        'solution','1... e5','event','','eventName','','eventDate','',
        'players',jsonb_build_array(),'whitePlayer','','blackPlayer','',
        'explanation','','opaStyle',false,'author',new_player,
        'tags',jsonb_build_array()
      ),new_player);
      if not exists(select 1 from public.referral_claims where referred=new_player
        and submitted_at is not null and status='pending') then
        raise exception 'Submission was not recorded, or referral paid prematurely';
      end if;
      -- A review decision must not erase the fact that a puzzle was submitted.
      delete from public.puzzles_queue where id=queued.id;
    end if;
  end loop;
  select * into claim from public.referral_claims where referred=new_player and kind='site';
  if attempts <> 10 or claim.status is distinct from 'approved' then
    raise exception 'Automatic reward failed after completing requirements';
  end if;
  if not exists(select 1 from public.coin_transfers where id=claim.reward_transfer_id
    and sender_username='admin' and recipient_username=referrer_name and amount=100) then
    raise exception 'Referral coin transfer missing';
  end if;
  if not exists(select 1 from public.notifications where recipient_username=referrer_name
    and coin_transfer_id=claim.reward_transfer_id and coin_amount=100) then
    raise exception 'Referral notification missing';
  end if;
  perform public.retry_site_referral_rewards(referrer_name);
  perform public.try_complete_site_referral(new_player,true);
  if (select count(*) from public.coin_transfers where recipient_username=referrer_name and sender_username='admin') <> 1 then
    raise exception 'Referral reward was duplicated';
  end if;
  -- The opposite order also pays as soon as the final requirement is met.
  perform public.register_referred_user(second_player,referrer_name);
  for puzzle_key in select id::text from public.puzzles
    where deleted_at is null and opening_intro_set_id is null order by id limit 10
  loop
    perform public.submit_puzzle_run_attempt(gen_random_uuid(),second_player,puzzle_key,
      'correct','1. e4 *',null,20000,null,'1. e4');
  end loop;
  if not exists(select 1 from public.referral_claims where referred=second_player and status='pending') then
    raise exception 'Ten attempts alone paid the referral';
  end if;
  queued := public.enqueue_puzzle_with_position_history(jsonb_build_object(
    'fen','rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
    'solution','1... e5','event','','eventName','','eventDate','',
    'players',jsonb_build_array(),'whitePlayer','','blackPlayer','',
    'explanation','','opaStyle',false,'author',second_player,'tags',jsonb_build_array()
  ),second_player);
  if not exists(select 1 from public.referral_claims where referred=second_player and status='approved') then
    raise exception 'Submission after ten puzzles failed to pay';
  end if;

end;
$$;
rollback;
