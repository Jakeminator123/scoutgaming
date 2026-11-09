-- Databasroller för Studios schema croupier_studio. Kör efter ops/neon-game/roles/01-roles.sql
-- och 03-grants.sql. Stegplan och rollmatris: docs/operations/DATABASE-ROLES.md.
--
-- Kör som migratorn i miljöns databas: croupier_game i produktionen (rollen croupier_game),
-- scoutgaming_main i produktionen efter nystarten (scoutgaming_main_migrator) eller
-- croupier_staging i preview (croupier_staging_migrator). Filen ändrar bara tabeller som den
-- körande rollen äger och listar övriga i en NOTICE. I croupier_game ägs
-- croupier_studio.moving_drift_control av neondb_owner (Studio 016 kördes som den rollen):
-- kör därför filen en andra gång som neondb_owner där. Idempotent och atomisk per körning.
--
-- Studios migreringar får inte innehålla GRANT (ops/neon-studio/migrations.mjs), så en ny
-- tabell får appens rättigheter via default privileges för den körande rollen: full DML tills
-- matrisen får sin rad. Läsrollen får SELECT på ledgern och operator_packages, som
-- tools/check-migration-readiness.mjs läser, och inget annat. Inga rättigheter till PUBLIC:
-- Studios planerare nekar sådana.
DO $grants$
DECLARE
  migrator text; app text; readonly text; item record; is_migrator boolean;
  skipped text[] := '{}'; granted text[] := '{}'; unlisted text[] := '{}'; absent text[] := '{}';
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  SELECT m.migrator, m.app, m.readonly INTO migrator, app, readonly
  FROM (VALUES ('croupier_game', 'croupier_game', 'croupier_game_app', 'croupier_game_readonly'),
               ('croupier_staging', 'croupier_staging_migrator', 'croupier_staging_app', 'croupier_staging_readonly'),
               ('scoutgaming_main', 'scoutgaming_main_migrator', 'scoutgaming_main_app', 'scoutgaming_main_readonly'))
    AS m(database_name, migrator, app, readonly)
  WHERE m.database_name = current_database();
  IF NOT FOUND THEN RAISE EXCEPTION 'roles_unknown_database: %', current_database(); END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN (app, readonly)) <> 2 THEN
    RAISE EXCEPTION 'roles_missing' USING HINT = 'Kör ops/neon-game/roles/01-roles.sql först.';
  END IF;
  is_migrator := current_user = migrator;
  IF is_migrator THEN
    IF NOT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'croupier_studio' AND nspowner = current_user::regrole) THEN
      RAISE EXCEPTION 'roles_schema_owner: croupier_studio saknas eller ägs inte av %', migrator;
    END IF;
    EXECUTE format('GRANT USAGE ON SCHEMA croupier_studio TO %I, %I', app, readonly);
    EXECUTE format('REVOKE CREATE ON SCHEMA croupier_studio FROM %I, %I', app, readonly);
  ELSIF NOT EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'croupier_studio' AND c.relkind IN ('r', 'p') AND c.relowner = current_user::regrole) THEN
    RAISE EXCEPTION 'roles_run_as_owner: kör som % (eller som ägaren av en tabell i croupier_studio), inte %', migrator, current_user;
  END IF;
  -- Framtida tabeller och sekvenser som den körande rollen skapar i schemat. Studios runner
  -- kräver inte migratorn, och Studio 016 kördes som neondb_owner i produktionen; därför får
  -- även en sådan ägare default privileges för appen.
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA croupier_studio GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', current_user, app);
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA croupier_studio GRANT USAGE ON SEQUENCES TO %I', current_user, app);

  FOR item IN
    WITH matrix(table_name, privileges) AS (VALUES
      ('audit_events',                    'SELECT, INSERT'),
      ('document_history',                'SELECT, INSERT'),
      ('documents',                       'SELECT, INSERT, UPDATE'),
      ('forge_dealers',                   'SELECT, INSERT, UPDATE'),
      ('forge_jobs',                      'SELECT, INSERT, UPDATE'),
      ('fullfile_budget_policies',        'SELECT, INSERT'),
      ('fullfile_reservations',           'SELECT, INSERT'),
      ('gpu_budget_policies',             'SELECT, INSERT, UPDATE'),
      ('gpu_reservations',                'SELECT, INSERT, UPDATE'),
      ('gpu_sessions',                    'SELECT, INSERT, UPDATE'),
      ('media_records',                   'SELECT, INSERT, UPDATE'),
      ('moving_drift_control',            'SELECT, INSERT, UPDATE'),
      ('moving_speech_bindings',          'SELECT, INSERT, UPDATE'),
      ('moving_speech_budget_amendments', 'SELECT, INSERT'),
      ('operator_ai_attempts',            'SELECT, INSERT'),
      ('operator_audit_events',           'SELECT, INSERT'),
      ('operator_branding_drafts',        'SELECT, INSERT'),
      ('operator_material_policies',      'SELECT, INSERT, UPDATE'),
      ('operator_materials',              'SELECT, INSERT'),
      ('operator_memberships',            'SELECT, INSERT, UPDATE'),
      ('operator_packages',               'SELECT, INSERT'),
      -- Operatörsvägen (028): spelbordets adress och bolagets portalinställningar. Ingen DELETE:
      -- ett gammalt namn finns kvar som previous tills Scoutgaming släpper det i ett senare paket.
      ('operator_portal_settings',        'SELECT, INSERT, UPDATE'),
      ('operator_qa_attempts',            ''),
      ('operator_qa_campaigns',           ''),
      ('operator_qa_gate',                ''),
      ('operator_roles',                  'SELECT, INSERT, UPDATE'),
      ('operator_table_addresses',        'SELECT, INSERT, UPDATE'),
      ('operators',                       'SELECT, INSERT, UPDATE'),
      ('runtime_media_catalogs',          'SELECT, INSERT, UPDATE'),
      ('speech_execution_leases',         'SELECT, INSERT, UPDATE'),
      ('speech_reply_records',            'SELECT, INSERT, UPDATE'),
      ('speech_requests',                 'SELECT, INSERT, UPDATE'),
      ('storage_migrations',              'SELECT'),
      -- Studio-jobben (025): appen köar och läser; workerns roll har egen fil (03-worker-grants.sql).
      ('studio_job_cancellations',        'SELECT, INSERT'),
      ('studio_jobs',                     'SELECT, INSERT')
    ), present AS (
      SELECT c.relname::text AS table_name, c.relowner = current_user::regrole AS own
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'croupier_studio' AND c.relkind IN ('r', 'p')
    )
    SELECT table_name, p.own, m.privileges, p.table_name IS NULL AS absent
    FROM present p FULL JOIN matrix m USING (table_name)
    ORDER BY 1
  LOOP
    IF item.absent THEN absent := absent || item.table_name; CONTINUE; END IF;
    IF NOT item.own THEN skipped := skipped || item.table_name; CONTINUE; END IF;
    granted := granted || item.table_name;
    EXECUTE format('REVOKE ALL ON TABLE croupier_studio.%I FROM %I', item.table_name, readonly);
    IF item.table_name IN ('storage_migrations', 'operator_packages') THEN
      EXECUTE format('GRANT SELECT ON TABLE croupier_studio.%I TO %I', item.table_name, readonly);
    END IF;
    IF item.privileges IS NULL THEN unlisted := unlisted || item.table_name; CONTINUE; END IF;
    IF item.privileges !~ '^((SELECT|INSERT|UPDATE|DELETE)(, (SELECT|INSERT|UPDATE|DELETE))*)?$' THEN
      RAISE EXCEPTION 'roles_invalid_matrix: croupier_studio.%', item.table_name;
    END IF;
    EXECUTE format('REVOKE ALL ON TABLE croupier_studio.%I FROM %I', item.table_name, app);
    IF item.privileges <> '' THEN
      EXECUTE format('GRANT %s ON TABLE croupier_studio.%I TO %I', item.privileges, item.table_name, app);
    END IF;
  END LOOP;
  IF is_migrator AND cardinality(skipped) > 0 THEN
    RAISE NOTICE 'roles_other_owner (kör filen igen som tabellens ägare): %', array_to_string(skipped, ', ');
  END IF;
  IF cardinality(unlisted) > 0 THEN
    RAISE NOTICE 'roles_unlisted_tables (behåller default privileges, lägg till en rad i matrisen): %', array_to_string(unlisted, ', ');
  END IF;
  IF is_migrator AND cardinality(absent) > 0 THEN
    RAISE NOTICE 'roles_absent_tables (matrisrad utan tabell, inget att göra): %', array_to_string(absent, ', ');
  END IF;
  RAISE NOTICE 'roles_granted som %: %', current_user, array_to_string(granted, ', ');
END
$grants$;
