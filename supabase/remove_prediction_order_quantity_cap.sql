-- Remove the order cap before deploying the client and API changes.
-- Keep installed order matching and settlement logic intact.
begin;

do $migration$
declare
  target record;
  definition text;
  updated_definition text;
  positive_quantity constant text := 'p_quantity is null or p_quantity < 1';
begin
  for target in
    select *
    from (values
      ('public.place_prediction_order(text,text,text,text,integer,integer)',
        'p_quantity not between 1 and 100000'),
      ('public.amend_prediction_order(text,text,bigint,integer,integer)',
        'p_quantity < 1 or p_quantity > 100000')
    ) as routines(signature, capped_quantity)
  loop
    definition := pg_catalog.pg_get_functiondef(target.signature::regprocedure);
    if position(target.capped_quantity in definition) = 0
      and position(positive_quantity in definition) = 0 then
      raise exception 'Unrecognized quantity validation in %', target.signature;
    end if;

    updated_definition := replace(definition, target.capped_quantity, positive_quantity);
    updated_definition := replace(updated_definition,
      'Prediction order quantity must be between 1 and 100000',
      'Prediction order quantity must be positive');
    -- Inventory is numeric and can exceed a single order's integer range.
    updated_definition := replace(updated_definition,
      'available_contracts integer;', 'available_contracts numeric;');
    if updated_definition <> definition then
      execute updated_definition;
    end if;
  end loop;
end;
$migration$;

commit;
