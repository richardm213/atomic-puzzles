-- Transactional review regression test, with all fixtures and rewards rolled back.
begin;
do $$
declare
  queued public.puzzles_queue%rowtype;
  patch jsonb;
  result jsonb;
  published bigint;
  reviewer_name text := 'review-history-test-user';
  puzzle_sequence text := pg_get_serial_sequence('public.puzzles','id');
  saved_sequence bigint;
  saved_is_called boolean;
  fixture jsonb := jsonb_build_object(
    'fen','rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
    'solution','1... e5','event','','eventName','','eventDate','2026-12-20',
    'players',jsonb_build_array('alice','bob'),'whitePlayer','alice','blackPlayer','bob',
    'explanation','Original explanation','opaStyle',false,'author','maracker',
    'tags',jsonb_build_array('fork'),'gameId','TEST0001',
    'gameMoves',jsonb_build_array('e4','e5','Nf3'),'positionMoves',jsonb_build_array('e4'),
    'gameInitialFen','rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  );
begin
  lock table public.puzzles in share row exclusive mode;
  execute format('select last_value,is_called from %s',puzzle_sequence::regclass)
    into saved_sequence,saved_is_called;
  begin
    if public.can_review_puzzles(reviewer_name) then raise exception 'Test username already has access'; end if;
    queued := public.enqueue_puzzle_with_position_history(fixture,'maracker');
    set constraints capture_queued_puzzle_original immediate;
    if (select original->'game_moves' from public.puzzle_queue_originals where queue_id=queued.id)
      is distinct from fixture->'gameMoves' then raise exception 'Original game history missing'; end if;
    begin
      perform public.review_queued_puzzle(queued.id,reviewer_name,'reject',0,null,null,null,'Rejected');
      raise exception 'Unapproved reviewer could reject';
    exception when sqlstate 'PT403' then null; end;
    perform public.set_puzzle_reviewer('seaside_tiramisu',reviewer_name,true);
    patch := to_jsonb(queued) || jsonb_build_object('explanation','Reviewed explanation');
    result := public.review_queued_puzzle(queued.id,reviewer_name,'edit',0,patch,null,null,null);
    if (result->'puzzle'->>'review_revision')::int <> 1 then raise exception 'Revision not incremented'; end if;
    begin
      perform public.review_queued_puzzle(queued.id,reviewer_name,'reject',0,null,null,null,'Stale review');
      raise exception 'Stale review was accepted';
    exception when sqlstate 'PT409' then null; end;
    result := public.review_queued_puzzle(queued.id,reviewer_name,'approve',1,null,1,
      '{"complexity":false,"explanation":false,"greatExplanation":false}',null);
    published := (result->>'puzzleId')::bigint;
    if not exists(select 1 from public.puzzle_queue_review_events
      where queue_id=queued.id and action='approve' and puzzle_id=published and reviewer=reviewer_name
      and after_data->>'explanation'='Reviewed explanation') then raise exception 'Approval history missing'; end if;
    if not exists(select 1 from public.puzzle_queue_review_events
      where queue_id=queued.id and action='edit' and before_data->>'explanation'='Original explanation'
      and after_data->>'explanation'='Reviewed explanation') then raise exception 'Edit history missing'; end if;
    if (public.get_puzzle_grading_state(reviewer_name,published::text)->>'graded')::boolean then
      raise exception 'Reviewed puzzle is rated for its reviewer';
    end if;
    if not exists(select 1 from public.puzzle_rating_exclusions e
      where e.username=reviewer_name and e.puzzle_id=published::text and e.category='reviewer'
      and e.expires_at=(((now() at time zone 'UTC')+interval '2 months') at time zone 'UTC')) then
      raise exception 'Reviewer cooldown missing';
    end if;
    result := public.submit_puzzle_run_attempt(gen_random_uuid(),reviewer_name,published::text,
      'correct','1... e5 *',null,1000,null,'1... e5');
    if result->>'graded' is distinct from 'false' or result->>'coinDelta' is distinct from '0' then
      raise exception 'Reviewer practice awarded coins or rating';
    end if;
    if (public.get_puzzle_grading_state(reviewer_name,published::text)->>'availableAt')::timestamptz
      is distinct from (((now() at time zone 'UTC')+interval '2 months') at time zone 'UTC') then
      raise exception 'Reviewer practice extended the cooldown';
    end if;
    if not (public.get_puzzle_grading_state('seaside_tiramisu',published::text)->>'graded')::boolean then
      raise exception 'Reviewer cooldown affected owner';
    end if;
    set constraints capture_queued_puzzle_original deferred;
    queued := public.enqueue_puzzle_with_position_history(fixture,'maracker');
    begin
      perform public.review_queued_puzzle(queued.id,reviewer_name,'reject',0,null,null,null,' ');
      raise exception 'Blank rejection comment was accepted';
    exception when sqlstate 'PT400' then null; end;
    perform public.review_queued_puzzle(queued.id,reviewer_name,'reject',0,null,null,null,'Needs another line');
    if not exists(select 1 from public.notifications where recipient_username='maracker'
      and feature_key='puzzle-rejected:'||queued.id and feature_message='Needs another line') then
      raise exception 'Rejection notification missing';
    end if;
    if not exists(select 1 from public.puzzle_queue_review_events where queue_id=queued.id
      and action='reject' and comment='Needs another line') then raise exception 'Rejection history missing'; end if;
    queued := public.enqueue_puzzle_with_position_history(fixture,'admin');
    perform public.review_queued_puzzle(queued.id,reviewer_name,'reject',0,null,null,null,'');
    if not exists(select 1 from public.puzzle_queue_review_events where queue_id=queued.id
      and action='reject' and comment is null) or exists(select 1 from public.notifications
      where feature_key='puzzle-rejected:'||queued.id) then
      raise exception 'Comment-free admin rejection should be logged without a notification';
    end if;
    perform public.set_puzzle_reviewer('seaside_tiramisu',reviewer_name,false);
    if public.can_review_puzzles(reviewer_name) then raise exception 'Reviewer revocation failed'; end if;
  exception when others then
    perform setval(puzzle_sequence::regclass,saved_sequence,saved_is_called);
    raise;
  end;
  perform setval(puzzle_sequence::regclass,saved_sequence,saved_is_called);
end;
$$;
rollback;
