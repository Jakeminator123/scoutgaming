-- Studio-jobbens worker-roll, steg 1 av 2: skapa rollen. Stegplan: docs/operations/DATABASE-ROLES.md#studio-workerns-roll.
--
-- Kör i Neon-konsolens SQL-redigerare som neondb_owner (eller en annan roll med CREATEROLE) i
-- miljöns databas: scoutgaming_main i produktionen eller croupier_staging i preview. Filen väljer
-- rollnamnet efter current_database() och nekar andra databaser, även restore-databaser; den gamla
-- databasen croupier_game får ingen worker. Idempotent: skapar bara rollen när den saknas.
--
-- Rollen skapas med LOGIN men utan lösenord och kan inte logga in förrän lösenordet är satt
-- (DATABASE-ROLES.md#lösenord, aldrig i klartext i konsolen). Rättigheterna ger
-- 03-worker-grants.sql, som migratorn kör efter migrering 025: SELECT och UPDATE på
-- croupier_studio.studio_jobs, SELECT på croupier_studio.studio_job_cancellations och inget annat.
--
-- Skapa aldrig rollen i Neon-konsolens Roles-vy eller via Neons API: sådana roller blir medlemmar i
-- neon_superuser. Filen nekar en worker-roll som är medlem i någon roll, har ett utökat attribut
-- eller äger ett objekt i databasen.
DO $worker$
DECLARE
  worker text; problem text;
BEGIN
  SELECT w.worker INTO worker
  FROM (VALUES ('croupier_staging', 'croupier_staging_worker'),
               ('scoutgaming_main', 'scoutgaming_main_worker'))
    AS w(database_name, worker)
  WHERE w.database_name = current_database();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'worker_unknown_database: %', current_database()
      USING HINT = 'Välj databasen scoutgaming_main (produktion) eller croupier_staging (preview).';
  END IF;
  IF NOT (SELECT rolcreaterole FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'worker_requires_createrole: % saknar CREATEROLE', current_user
      USING HINT = 'Kör som neondb_owner.';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = worker) THEN
    EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', worker);
    RAISE NOTICE 'worker_created: %', worker;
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
  FROM pg_roles r WHERE r.rolname = worker;
  IF problem IS NOT NULL THEN
    RAISE EXCEPTION 'worker_unsafe_role: % %', worker, problem
      USING HINT = 'Inget ändrades. Använder workern rollen, ta inte bort den: rapportera till Jakob. '
        'En oanvänd roll tas bort i Neon-konsolen, och filen skapar den sedan med SQL.';
  END IF;
  RAISE NOTICE 'worker_ready: %', worker;
END
$worker$;
