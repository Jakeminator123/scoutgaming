-- Studio-jobbens worker-roll, steg 2 av 2: rättigheterna. Stegplan: docs/operations/DATABASE-ROLES.md#studio-workerns-roll.
--
-- Kör som migratorn (ägaren av databasen och schemat croupier_studio) i miljöns databas:
-- scoutgaming_main (scoutgaming_main_migrator) eller croupier_staging (croupier_staging_migrator),
-- efter 02-worker-role.sql och migrering 025. Idempotent och atomisk: hela blocket gäller eller inget.
--
-- Workern ansluter, gör USAGE på croupier_studio och har exakt matrisen nedan: den hämtar köade
-- jobb med SELECT ... FOR UPDATE SKIP LOCKED (kräver UPDATE) och uppdaterar status, livstecken,
-- progress och journal_url; den läser avbrytningar. Den köar inget, raderar inget och läser inga
-- andra tabeller, varken i croupier_studio, croupier_game eller croupier_auth. Default privileges
-- ger den ingenting, så en ny tabell förblir stängd för rollen. Saknas 025 ännu namnges tabellerna
-- i en NOTICE och filen körs igen efter migreringen.
DO $grants$
DECLARE
  migrator text; worker text; nsp text; item record; absent text[] := '{}';
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  SELECT w.migrator, w.worker INTO migrator, worker
  FROM (VALUES ('croupier_staging', 'croupier_staging_migrator', 'croupier_staging_worker'),
               ('scoutgaming_main', 'scoutgaming_main_migrator', 'scoutgaming_main_worker'))
    AS w(database_name, migrator, worker)
  WHERE w.database_name = current_database();
  IF NOT FOUND THEN RAISE EXCEPTION 'worker_unknown_database: %', current_database(); END IF;
  IF current_user <> migrator THEN
    RAISE EXCEPTION 'worker_run_as_migrator: kör som %, inte %', migrator, current_user;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = worker) THEN
    RAISE EXCEPTION 'worker_role_missing: %', worker USING HINT = 'Kör ops/neon-studio/roles/02-worker-role.sql först.';
  END IF;
  IF (SELECT datdba FROM pg_database WHERE datname = current_database()) <> current_user::regrole THEN
    RAISE EXCEPTION 'worker_database_owner: % äger inte databasen %', migrator, current_database();
  END IF;
  IF NOT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'croupier_studio' AND nspowner = current_user::regrole) THEN
    RAISE EXCEPTION 'worker_schema_owner: croupier_studio saknas eller ägs inte av %', migrator;
  END IF;

  -- Databasen: bara anslutning.
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), worker);
  EXECUTE format('REVOKE CREATE ON DATABASE %I FROM %I', current_database(), worker);
  EXECUTE format('REVOKE ALL ON SCHEMA public FROM %I', worker);
  -- Spelets och kontonas scheman: inget.
  FOREACH nsp IN ARRAY ARRAY['croupier_auth', 'croupier_game'] LOOP
    IF EXISTS (SELECT FROM pg_namespace WHERE nspname = nsp) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA %I FROM %I', nsp, worker);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM %I', nsp, worker);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM %I', nsp, worker);
    END IF;
  END LOOP;
  -- Studios schema: USAGE och exakt matrisen.
  EXECUTE format('GRANT USAGE ON SCHEMA croupier_studio TO %I', worker);
  EXECUTE format('REVOKE CREATE ON SCHEMA croupier_studio FROM %I', worker);
  EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA croupier_studio FROM %I', worker);
  EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA croupier_studio FROM %I', worker);
  FOR item IN
    WITH matrix(table_name, privileges) AS (VALUES
      ('studio_job_cancellations', 'SELECT'),
      ('studio_jobs',              'SELECT, UPDATE')
    )
    SELECT m.table_name, m.privileges, to_regclass('croupier_studio.' || m.table_name) IS NULL AS absent
    FROM matrix m ORDER BY 1
  LOOP
    IF item.absent THEN absent := absent || item.table_name; CONTINUE; END IF;
    IF item.privileges !~ '^(SELECT|UPDATE)(, (SELECT|UPDATE))*$' THEN
      RAISE EXCEPTION 'worker_invalid_matrix: croupier_studio.%', item.table_name;
    END IF;
    EXECUTE format('GRANT %s ON TABLE croupier_studio.%I TO %I', item.privileges, item.table_name, worker);
  END LOOP;
  IF cardinality(absent) > 0 THEN
    RAISE NOTICE 'worker_absent_tables (kör migrering 025 och sedan filen igen): %', array_to_string(absent, ', ');
  END IF;
  RAISE NOTICE 'worker_granted som %: %', current_user, worker;
END
$grants$;
