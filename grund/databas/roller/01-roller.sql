-- Rollerna, fil 1 av 4: skapa de sex rollerna.
--
-- Körs av en roll med CREATEROLE, i molnet databasens första ägare. Superrättigheter behövs inte.
-- Rollerna gäller hela klustret, så databasen spelar ingen roll. Filen kan köras om: den skapar
-- bara det som saknas, och hela filen gäller eller inget.
--
--   migrator      äger databasen och schemat, kör migreringar, används aldrig av en tjänst
--   spelserver    pengar, bord och rundor
--   webb          konton, bolag och spel
--   studio        innehåll och publicering
--   dealerworker  jobb, dockor och bakade rörelser
--   lasning       felsökning och granskning, skriver aldrig
--
-- En ny roll får inget lösenord och kan inte logga in förrän det är satt. Skriv aldrig ett lösenord
-- här, och aldrig i klartext i en webbkonsol: pg_stat_statements sparar satsens text.
-- scramVerifierare() i scram.ts räknar om lösenordet innan det når servern. LAS-MIG.md har resten.
--
-- Skapa aldrig rollerna i molnets egen vy eller via dess API. Där blir de medlemmar i en roll som
-- läser och skriver allt. Filen nekar en sådan roll i stället för att laga den.
DO $roller$
DECLARE
  roll name;
  problem text;
BEGIN
  IF NOT (SELECT r.rolcreaterole OR r.rolsuper FROM pg_roles r WHERE r.rolname = current_user) THEN
    RAISE EXCEPTION 'roller_kraver_createrole: % saknar CREATEROLE', current_user
      USING HINT = 'Kör som rollen som skapade databasen.';
  END IF;

  FOREACH roll IN ARRAY ARRAY['migrator', 'spelserver', 'webb', 'studio', 'dealerworker', 'lasning'] LOOP
    IF NOT EXISTS (SELECT FROM pg_roles r WHERE r.rolname = roll) THEN
      EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', roll);
      RAISE NOTICE 'roller_skapad: %', roll;
    END IF;

    -- Prövas också för en roll som redan fanns. pg_shdepend ser ägande i klustrets alla databaser.
    SELECT CASE
        WHEN r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls THEN 'har ett utökat attribut'
        WHEN NOT r.rolcanlogin THEN 'saknar LOGIN'
        WHEN EXISTS (SELECT FROM pg_auth_members m WHERE m.member = r.oid) THEN 'är medlem i en annan roll'
        WHEN roll <> 'migrator' AND EXISTS (SELECT FROM pg_shdepend d
          WHERE d.refclassid = 'pg_authid'::regclass AND d.refobjid = r.oid AND d.deptype = 'o') THEN 'äger objekt'
      END INTO problem
    FROM pg_roles r WHERE r.rolname = roll;
    IF problem IS NOT NULL THEN
      RAISE EXCEPTION 'roller_osaker_roll: % %', roll, problem
        USING HINT = 'Inget ändrades. Använder en tjänst rollen, ta inte bort den utan att fråga ägaren.';
    END IF;

    -- Tidsgränserna för en fråga utanför transaktion(), samma som SPELGRANSER i transaktion.ts. Utan dem håller en
    -- läsning som väntar på ett lås en av tjänstens åtta anslutningar utan slut. SET LOCAL i en transaktion går före.
    IF roll <> 'migrator' AND NOT EXISTS (SELECT FROM pg_roles r WHERE r.rolname = roll
        AND r.rolconfig @> ARRAY['statement_timeout=15s', 'lock_timeout=5s']) THEN
      EXECUTE format('ALTER ROLE %I SET statement_timeout = ''15s''', roll);
      EXECUTE format('ALTER ROLE %I SET lock_timeout = ''5s''', roll);
    END IF;
  END LOOP;

  -- Skrivskyddat som förval. Det går att stänga av i en session, så skyddet är rättigheterna.
  IF NOT EXISTS (SELECT FROM pg_roles r WHERE r.rolname = 'lasning'
      AND 'default_transaction_read_only=on' = ANY (COALESCE(r.rolconfig, '{}'))) THEN
    ALTER ROLE lasning SET default_transaction_read_only = on;
  END IF;
  RAISE NOTICE 'roller_klara';
END
$roller$;
