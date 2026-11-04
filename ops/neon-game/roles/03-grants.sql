-- Databasroller, steg 3 för spelets scheman: databasen, public, croupier_auth och croupier_game.
-- Studios schema har egen fil: ops/neon-studio/roles/01-grants.sql.
-- Stegplan och rollmatris: docs/operations/DATABASE-ROLES.md.
--
-- Kör som migratorn (ägaren av databasen och schemana) i miljöns databas: croupier_game i
-- produktionen (rollen croupier_game), scoutgaming_main i produktionen efter nystarten
-- (scoutgaming_main_migrator) eller croupier_staging i preview (croupier_staging_migrator).
-- Idempotent och atomisk: hela blocket gäller eller inget.
--
-- Appens rättigheter per tabell är exakt raden i matrisen nedan. Matrisen följer kodens
-- skrivvägar och provas av test/storage/database-roles.mjs: FOR UPDATE och FOR SHARE kräver
-- UPDATE, och en upsert (ON CONFLICT DO UPDATE) kräver UPDATE. En tom rad betyder ingen
-- rättighet. En tabell utan rad (ny migrering) behåller rättigheterna från default privileges
-- tills den får en rad här; filen listar den i en NOTICE. Läsrollen får bara SELECT på
-- ledgern. Identitetskolumner behöver ingen rättighet på sin sekvens.
DO $grants$
DECLARE
  migrator text; app text; readonly text; item record; nsp text;
  foreign_owned text; unlisted text[] := '{}'; absent text[] := '{}';
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  SELECT m.migrator, m.app, m.readonly INTO migrator, app, readonly
  FROM (VALUES ('croupier_game', 'croupier_game', 'croupier_game_app', 'croupier_game_readonly'),
               ('croupier_staging', 'croupier_staging_migrator', 'croupier_staging_app', 'croupier_staging_readonly'),
               ('scoutgaming_main', 'scoutgaming_main_migrator', 'scoutgaming_main_app', 'scoutgaming_main_readonly'))
    AS m(database_name, migrator, app, readonly)
  WHERE m.database_name = current_database();
  IF NOT FOUND THEN RAISE EXCEPTION 'roles_unknown_database: %', current_database(); END IF;
  IF current_user <> migrator THEN
    RAISE EXCEPTION 'roles_run_as_migrator: kör som %, inte %', migrator, current_user;
  END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN (app, readonly)) <> 2 THEN
    RAISE EXCEPTION 'roles_missing' USING HINT = 'Kör ops/neon-game/roles/01-roles.sql först.';
  END IF;
  IF (SELECT datdba FROM pg_database WHERE datname = current_database()) <> current_user::regrole THEN
    RAISE EXCEPTION 'roles_database_owner: % äger inte databasen %', migrator, current_database();
  END IF;
  SELECT string_agg(n.nspname || '.' || c.relname, ', ' ORDER BY n.nspname, c.relname) INTO foreign_owned
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('croupier_auth', 'croupier_game') AND c.relkind IN ('r', 'p') AND c.relowner <> current_user::regrole;
  IF foreign_owned IS NOT NULL THEN
    RAISE EXCEPTION 'roles_foreign_owner: % ägs inte av %', foreign_owned, migrator;
  END IF;

  -- Databasen: bara anslutning för app- och läsrollen.
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I, %I', current_database(), app, readonly);
  EXECUTE format('REVOKE CREATE ON DATABASE %I FROM %I, %I', current_database(), app, readonly);
  -- public: ingen roll utom ägaren skapar objekt där.
  REVOKE CREATE ON SCHEMA public FROM PUBLIC;
  EXECUTE format('REVOKE ALL ON SCHEMA public FROM %I, %I', app, readonly);

  FOREACH nsp IN ARRAY ARRAY['croupier_auth', 'croupier_game'] LOOP
    IF NOT EXISTS (SELECT FROM pg_namespace WHERE nspname = nsp AND nspowner = current_user::regrole) THEN
      RAISE EXCEPTION 'roles_schema_owner: % saknas eller ägs inte av %', nsp, migrator;
    END IF;
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', nsp, app);
    EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM %I', nsp, app);
    IF nsp = 'croupier_game' THEN
      EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', nsp, readonly);
      EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM %I', nsp, readonly);
    ELSE
      EXECUTE format('REVOKE ALL ON SCHEMA %I FROM %I', nsp, readonly);
    END IF;
    -- Framtida tabeller från migratorn: full DML för appen tills matrisen får sin rad; framtida
    -- sekvenser (serial) USAGE. Läsrollen får inget automatiskt.
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', migrator, nsp, app);
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I GRANT USAGE ON SEQUENCES TO %I', migrator, nsp, app);
  END LOOP;

  FOR item IN
    WITH matrix(schema_name, table_name, privileges) AS (VALUES
      -- croupier_auth
      ('croupier_auth', 'api_keys',                    'SELECT, INSERT, UPDATE'),
      ('croupier_auth', 'bo_auth_epochs',              'SELECT, INSERT, UPDATE'),
      ('croupier_auth', 'bo_lab_handoffs',             'SELECT, DELETE'),
      ('croupier_auth', 'lab_sessions',                'SELECT, INSERT, DELETE'),
      ('croupier_auth', 'meta',                        'SELECT, INSERT, UPDATE, DELETE'),
      ('croupier_auth', 'tokens',                      'SELECT, INSERT, DELETE'),
      ('croupier_auth', 'users',                       'SELECT, INSERT, UPDATE, DELETE'),
      -- croupier_game
      ('croupier_game', 'blackjack_tables',            'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'bo_game_handoffs',            'SELECT, DELETE'),
      ('croupier_game', 'craig_player_links',          'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'lissabon_profile_sessions',   ''),
      ('croupier_game', 'lissabon_profiles',           ''),
      ('croupier_game', 'native_presentations',        'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'partner_idem',                'SELECT, INSERT'),
      ('croupier_game', 'partner_players',             'SELECT, INSERT'),
      ('croupier_game', 'partner_rounds',              'SELECT, INSERT'),
      ('croupier_game', 'player_accounts',             'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'player_admin_events',         'SELECT, INSERT'),
      ('croupier_game', 'player_chat_memory_meta',     'SELECT, INSERT'),
      ('croupier_game', 'player_chat_memory_profiles', 'SELECT, INSERT, UPDATE, DELETE'),
      ('croupier_game', 'player_chat_memory_requests', 'SELECT, INSERT, UPDATE, DELETE'),
      ('croupier_game', 'player_probe_attempts',       'SELECT, INSERT, UPDATE, DELETE'),
      ('croupier_game', 'player_probe_facts',          'SELECT, INSERT, DELETE'),
      ('croupier_game', 'player_probe_profiles',       'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'player_probe_rounds',         'SELECT, INSERT, DELETE'),
      ('croupier_game', 'player_probe_sessions',       'SELECT, INSERT, UPDATE, DELETE'),
      ('croupier_game', 'player_probe_sources',        'SELECT, INSERT, DELETE'),
      ('croupier_game', 'player_sessions',             'SELECT, INSERT, UPDATE, DELETE'),
      ('croupier_game', 'players',                     'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'preview_sessions',            'SELECT, INSERT, DELETE'),
      ('croupier_game', 'roulette_tables',             'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'shared_table_audit',          'SELECT, INSERT'),
      ('croupier_game', 'shared_table_config_heads',   'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'shared_table_configs',        'SELECT, INSERT'),
      ('croupier_game', 'shared_table_delivery',       'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'shared_table_members',        'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'shared_table_outbox',         'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'shared_table_pauses',         'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'shared_table_presence',       'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'shared_table_presentation_receiver', 'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'shared_table_receipts',       'SELECT, INSERT'),
      ('croupier_game', 'shared_table_rooms',          'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'shared_table_shoes',          'SELECT, INSERT, UPDATE'),
      ('croupier_game', 'shared_table_ticks',          'SELECT, INSERT'),
      ('croupier_game', 'shared_wallet_hands',         'SELECT, INSERT, DELETE'),
      ('croupier_game', 'shared_wallet_reservations',  'SELECT, INSERT, UPDATE, DELETE'),
      ('croupier_game', 'storage_migrations',          'SELECT'),
      ('croupier_game', 'transactions',                'SELECT, INSERT')
    ), present AS (
      SELECT n.nspname::text AS schema_name, c.relname::text AS table_name
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('croupier_auth', 'croupier_game') AND c.relkind IN ('r', 'p')
    )
    SELECT schema_name, table_name, m.privileges, p.table_name IS NULL AS absent
    FROM present p FULL JOIN matrix m USING (schema_name, table_name)
    ORDER BY 1, 2
  LOOP
    IF item.absent THEN absent := absent || (item.schema_name || '.' || item.table_name); CONTINUE; END IF;
    EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM %I', item.schema_name, item.table_name, readonly);
    IF item.schema_name = 'croupier_game' AND item.table_name = 'storage_migrations' THEN
      EXECUTE format('GRANT SELECT ON TABLE %I.%I TO %I', item.schema_name, item.table_name, readonly);
    END IF;
    IF item.privileges IS NULL THEN unlisted := unlisted || (item.schema_name || '.' || item.table_name); CONTINUE; END IF;
    IF item.privileges !~ '^((SELECT|INSERT|UPDATE|DELETE)(, (SELECT|INSERT|UPDATE|DELETE))*)?$' THEN
      RAISE EXCEPTION 'roles_invalid_matrix: %.%', item.schema_name, item.table_name;
    END IF;
    EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM %I', item.schema_name, item.table_name, app);
    IF item.privileges <> '' THEN
      EXECUTE format('GRANT %s ON TABLE %I.%I TO %I', item.privileges, item.schema_name, item.table_name, app);
    END IF;
  END LOOP;
  IF cardinality(unlisted) > 0 THEN
    RAISE NOTICE 'roles_unlisted_tables (behåller default privileges, lägg till en rad i matrisen): %', array_to_string(unlisted, ', ');
  END IF;
  IF cardinality(absent) > 0 THEN
    RAISE NOTICE 'roles_absent_tables (matrisrad utan tabell, inget att göra): %', array_to_string(absent, ', ');
  END IF;
  RAISE NOTICE 'roles_granted: % i croupier_auth och croupier_game; % läser croupier_game.storage_migrations', app, readonly;
END
$grants$;
