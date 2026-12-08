begin;

-- Change only the coin calculation in the deployed grading function.
do $migration$
declare
  definition text := pg_get_functiondef(
    'public.submit_puzzle_run_attempt(uuid,text,text,text,text,uuid,integer,text,text)'::regprocedure
  );
  old_penalty constant text := $old$  if p_outcome = 'incorrect' then
    -- Truncation keeps rounded microcoin debits below the geometric 2x cap.
    coin_delta := -trunc(run.base_penalty * power(0.5::numeric,least(run.misses,64)),6);$old$;
  new_coins constant text := $new$  -- Both coin amounts use the number of misses before this attempt.
  if run.misses < 4 then
    if p_outcome = 'incorrect' then
      coin_delta := -trunc(run.base_penalty * power(0.5::numeric,run.misses),6);
    elsif p_outcome = 'correct' then
      coin_delta := round(run.base_reward * power(0.5::numeric,run.misses),6);
    end if;
  end if;

  if p_outcome = 'incorrect' then$new$;
  old_reward constant text := $old$  elsif p_outcome = 'correct' then
    if run.misses < 4 then
      coin_delta := round(run.base_reward * power(0.5::numeric,run.misses),6);
    end if;
$old$;
  new_reward constant text := $new$  elsif p_outcome = 'correct' then
$new$;
begin
  if position(new_coins in definition) > 0 and position(old_reward in definition) = 0 then
    return;
  end if;
  if position(old_penalty in definition) = 0 or position(old_reward in definition) = 0 then
    raise exception 'Unexpected puzzle coin calculation';
  end if;
  execute replace(replace(definition, old_penalty, new_coins), old_reward, new_reward);
end;
$migration$;

commit;
