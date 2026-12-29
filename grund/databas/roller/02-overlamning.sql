-- Rollerna, fil 2 av 4: ge databasen till migrator och stäng den för alla andra.
--
-- Körs i den nya, tomma databasen av rollen som skapade den och som körde 01-roller.sql.
-- Superrättigheter behövs inte. Filen kan köras om, och hela filen gäller eller inget.
--
-- Ägare och CONNECT följer inte med när en databas kopieras ur en mall. Kör filen i varje kopia.
--
-- Filen nekar en databas som någon annan äger och en databas med tabeller som inte är migrators.
-- Då går det inte att lämna över en äldre databas i samma kluster av misstag.
DO $overlamning$
DECLARE
  korare CONSTANT name := current_user;
  databas CONSTANT name := current_database();
  agare name;
  saknade text;
  frammande text;
BEGIN
  IF NOT (SELECT r.rolcreaterole OR r.rolsuper FROM pg_roles r WHERE r.rolname = korare) THEN
    RAISE EXCEPTION 'overlamning_kraver_createrole: % saknar CREATEROLE', korare
      USING HINT = 'Kör som rollen som skapade databasen.';
  END IF;
  SELECT string_agg(r.namn, ', ' ORDER BY r.namn) INTO saknade
  FROM unnest(ARRAY['migrator', 'spelserver', 'webb', 'studio', 'dealerworker', 'lasning']) AS r(namn)
  WHERE to_regrole(r.namn) IS NULL;
  IF saknade IS NOT NULL THEN
    RAISE EXCEPTION 'overlamning_roll_saknas: %', saknade USING HINT = 'Kör 01-roller.sql först.';
  END IF;

  SELECT pg_get_userbyid(d.datdba) INTO agare FROM pg_database d WHERE d.datname = databas;
  IF agare <> 'migrator' AND NOT pg_has_role(korare, agare, 'USAGE') THEN
    RAISE EXCEPTION 'overlamning_fel_databas: % ägs av %, inte av %', databas, agare, korare;
  END IF;
  SELECT string_agg(n.nspname || '.' || c.relname, ', ' ORDER BY n.nspname, c.relname) INTO frammande
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND c.relowner <> 'migrator'::regrole
    AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
    AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e');
  IF frammande IS NOT NULL THEN
    RAISE EXCEPTION 'overlamning_fel_databas: % har redan tabeller som inte är migrators: %', databas, frammande;
  END IF;

  -- Den som byter ägare måste kunna bli den nya ägaren. CREATEROLE ger bara rätten att dela ut
  -- rollen, så rätten tas här och lämnas tillbaka sist i samma block.
  EXECUTE format('GRANT migrator TO %I WITH INHERIT FALSE, SET TRUE', korare);
  IF agare <> 'migrator' THEN
    EXECUTE format('ALTER DATABASE %I OWNER TO migrator', databas);
  END IF;

  SET LOCAL ROLE migrator;
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', databas);
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I, spelserver, webb, studio, dealerworker, lasning', databas, korare);
  REVOKE ALL ON SCHEMA public FROM PUBLIC;
  EXECUTE format('SET LOCAL ROLE %I', korare);

  EXECUTE format('REVOKE migrator FROM %I', korare);
  RAISE NOTICE 'overlamning_klar: %', databas;
END
$overlamning$;
