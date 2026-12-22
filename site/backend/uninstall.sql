-- Removes everything migrations/ created, and all of the site's data. Nothing else is touched.
do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_catalog.pg_proc
           where pronamespace = 'public'::regnamespace and proname like 'guide\_%' loop
    execute format('drop function %s', f);
  end loop;
end $$;
drop schema guide cascade;
