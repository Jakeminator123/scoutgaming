-- Databasroller, steg 1 av 3: skapa saknade roller. Stegplan: docs/operations/DATABASE-ROLES.md.
--
-- Kör i Neon-konsolens SQL-redigerare som neondb_owner (eller en annan roll med CREATEROLE),
-- i miljöns egen databas: produktion croupier_game (i dag) eller scoutgaming_main (efter
-- nystarten i planen Ren produktion), preview croupier_staging. Filen väljer rollnamnen efter
-- current_database() och nekar andra databaser, även restore-databaser.
-- Idempotent: skapar bara det som saknas och ändrar aldrig en befintlig migrator.
--
-- Inga lösenord här. En ny roll skapas med LOGIN men utan lösenord och kan inte logga in
-- förrän lösenordet är satt (02-password.sql eller psql \password <roll>).
--
-- Namn per databas (scoutgaming_main följer scoutgaming_<miljö>_migrator/_app/_readonly):
--   databas            migrator (äger DDL)          app (runtime, bara DML)    readonly (CI-readiness, granskning)
--   croupier_game      croupier_game                croupier_game_app          croupier_game_readonly
--   croupier_staging   croupier_staging_migrator    croupier_staging_app       croupier_staging_readonly
--   scoutgaming_main   scoutgaming_main_migrator    scoutgaming_main_app       scoutgaming_main_readonly
--
-- Skapa aldrig app- eller läsrollen i Neon-konsolens Roles-vy eller via Neons API: sådana
-- roller blir medlemmar i neon_superuser (pg_read_all_data, pg_write_all_data, CREATEROLE).
-- Filen nekar en app- eller läsroll som är medlem i någon roll, har ett utökat attribut
-- eller äger ett objekt i databasen.
DO $roles$
DECLARE
  migrator text; app text; readonly text; role_name text; problem text;
BEGIN
  SELECT m.migrator, m.app, m.readonly INTO migrator, app, readonly
  FROM (VALUES ('croupier_game', 'croupier_game', 'croupier_game_app', 'croupier_game_readonly'),
               ('croupier_staging', 'croupier_staging_migrator', 'croupier_staging_app', 'croupier_staging_readonly'),
               ('scoutgaming_main', 'scoutgaming_main_migrator', 'scoutgaming_main_app', 'scoutgaming_main_readonly'))
    AS m(database_name, migrator, app, readonly)
  WHERE m.database_name = current_database();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'roles_unknown_database: %', current_database()
      USING HINT = 'Välj databasen croupier_game eller scoutgaming_main (produktion) eller croupier_staging (preview).';
  END IF;
  IF NOT (SELECT rolcreaterole FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'roles_requires_createrole: % saknar CREATEROLE', current_user
      USING HINT = 'Kör som neondb_owner.';
  END IF;

  -- Migratorn finns redan i croupier_game och croupier_staging och äger schemana. I en ny
  -- databas (scoutgaming_main) skapas den här och blir ägare när migreringarna körs som den;
  -- databasen själv ska också ägas av migratorn innan 03-grants.sql körs (roles_database_owner).
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = migrator) THEN
    EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', migrator);
    RAISE NOTICE 'roles_created: %', migrator;
  END IF;

  FOREACH role_name IN ARRAY ARRAY[app, readonly] LOOP
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', role_name);
      RAISE NOTICE 'roles_created: %', role_name;
    END IF;
    SELECT CASE
        WHEN r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls THEN 'har ett utökat attribut'
        WHEN NOT r.rolcanlogin THEN 'saknar LOGIN'
        WHEN EXISTS (SELECT FROM pg_auth_members a WHERE a.member = r.oid) THEN 'är medlem i en annan roll'
        WHEN EXISTS (SELECT FROM pg_class c WHERE c.relowner = r.oid)
          OR EXISTS (SELECT FROM pg_namespace n WHERE n.nspowner = r.oid)
          OR EXISTS (SELECT FROM pg_proc p WHERE p.proowner = r.oid)
          OR EXISTS (SELECT FROM pg_database d WHERE d.datdba = r.oid) THEN 'äger objekt'
      END INTO problem
    FROM pg_roles r WHERE r.rolname = role_name;
    IF problem IS NOT NULL THEN
      RAISE EXCEPTION 'roles_unsafe_role: % %', role_name, problem
        USING HINT = 'Inget ändrades. Använder en tjänst rollen, ta inte bort den: rapportera till Jakob. '
          'En oanvänd roll tas bort i Neon-konsolen, och filen skapar den sedan med SQL.';
    END IF;
  END LOOP;

  -- Läsrollen öppnar skrivskyddade transaktioner som standard (readiness gör det också själv).
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = readonly
      AND 'default_transaction_read_only=on' = ANY (COALESCE(rolconfig, '{}'))) THEN
    EXECUTE format('ALTER ROLE %I SET default_transaction_read_only = on', readonly);
  END IF;
  RAISE NOTICE 'roles_ready: migrator %, app %, readonly %', migrator, app, readonly;
END
$roles$;
