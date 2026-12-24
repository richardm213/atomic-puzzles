-- Keep the installed publication and reward logic while extending creator access.
begin;

do $$
declare
  target record;
  definition text;
begin
  for target in
    select * from (values
      ('public.publish_approved_puzzle_batch(jsonb,text,boolean)',
       '(''seaside_tiramisu'', ''wolfram_ep'', ''randoomplayer'')'),
      ('public.publish_approved_puzzle_submission(text,text,text,text,text,text[],text,text,text,boolean,text)',
       '(''seaside_tiramisu'', ''wolfram_ep'', ''randoomplayer'')'),
      ('public.award_coins_for_created_puzzle()',
       '(''wolfram_ep'', ''randoomplayer'', ''seaside_tiramisu'')')
    ) as routines(signature, existing_creators)
  loop
    definition := pg_get_functiondef(target.signature::regprocedure);
    if strpos(definition, target.existing_creators) > 0 then
      execute replace(
        definition,
        target.existing_creators,
        left(target.existing_creators, -1) || ', ''maracker'')'
      );
    elsif strpos(definition, left(target.existing_creators, -1) || ', ''maracker'')') = 0 then
      raise exception 'Expected creator allowlist missing in %', target.signature;
    end if;
  end loop;
end;
$$;

commit;
