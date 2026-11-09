-- Verifiering av databasrollerna. Bara läsfrågor: kör före och efter rollfilerna i miljöns
-- databas (croupier_game, scoutgaming_main eller croupier_staging), som neondb_owner eller som
-- läsrollen. Varje fråga anger förväntat utfall FÖRE (läget 2026-11-03) och EFTER; i den nya
-- databasen scoutgaming_main gäller bara EFTER. Stegplan: docs/operations/DATABASE-ROLES.md.
-- Matrisen i fråga 5 är samma som i rollfilerna; test/storage/database-roles.mjs kontrollerar
-- att de stämmer överens.

-- 1. Mål. EFTER och FÖRE: croupier_game eller scoutgaming_main (produktion) eller
-- croupier_staging (preview).
SELECT current_database() AS database, current_user AS role, current_setting('server_version') AS server_version;

-- 2. Rollerna i databasklustret.
-- FÖRE produktion: croupier_game (migrator och runtime), inga _app/_readonly.
-- FÖRE preview: croupier_staging_migrator och croupier_staging_app, ingen _readonly.
-- EFTER: _app och _readonly har login = true, alla övriga kolumner false eller tomma
-- (member_of tom, write_all och read_all false); _readonly har config
-- default_transaction_read_only=on. Lösenord syns inte här: sätt dem med psql \password <roll>
-- eller Neons Reset password, aldrig i klartext i en SQL-sats, som pg_stat_statements sparar
-- (02-password.sql och docs/operations/DATABASE-ROLES.md#lösenord).
WITH env(database_name, migrator, app, readonly) AS (VALUES
  ('croupier_game', 'croupier_game', 'croupier_game_app', 'croupier_game_readonly'),
  ('croupier_staging', 'croupier_staging_migrator', 'croupier_staging_app', 'croupier_staging_readonly'),
  ('scoutgaming_main', 'scoutgaming_main_migrator', 'scoutgaming_main_app', 'scoutgaming_main_readonly'))
SELECT r.rolname,
  CASE r.rolname WHEN e.migrator THEN 'migrator' WHEN e.app THEN 'app' WHEN e.readonly THEN 'readonly' END AS kind,
  r.rolcanlogin AS login, r.rolsuper AS super, r.rolcreaterole AS createrole, r.rolcreatedb AS createdb,
  r.rolbypassrls AS bypassrls, r.rolreplication AS replication,
  (SELECT string_agg(g.rolname, ',' ORDER BY g.rolname) FROM pg_auth_members a JOIN pg_roles g ON g.oid = a.roleid
    WHERE a.member = r.oid) AS member_of,
  pg_has_role(r.oid, 'pg_write_all_data', 'USAGE') AS write_all,
  pg_has_role(r.oid, 'pg_read_all_data', 'USAGE') AS read_all,
  array_to_string(r.rolconfig, ',') AS config
FROM pg_roles r LEFT JOIN env e ON e.database_name = current_database()
WHERE r.rolname !~ '^pg_'
ORDER BY kind NULLS LAST, r.rolname;

-- 3. Läsroller och READONLY_USE: kan rollen skriva?
-- EFTER: croupier_*_readonly och kevin_migration_readonly har writable_tables 0,
-- creatable_schemas 0, write_all false och neon_superuser false. En rad för READONLY_USE
-- (eller annan läsroll) med writable_tables > 0, write_all eller neon_superuser bekräftar det
-- äldre fyndet: ta bort rollen enligt DATABASE-ROLES.md. Ingen rad betyder att rollen inte finns.
SELECT r.rolname,
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', 'croupier_auth', 'croupier_game', 'croupier_studio') AND c.relkind IN ('r', 'p')
      AND has_table_privilege(r.oid, c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')) AS writable_tables,
  (SELECT count(*) FROM pg_namespace n WHERE n.nspname IN ('public', 'croupier_auth', 'croupier_game', 'croupier_studio')
      AND has_schema_privilege(r.oid, n.oid, 'CREATE')) AS creatable_schemas,
  pg_has_role(r.oid, 'pg_write_all_data', 'USAGE') AS write_all,
  EXISTS (SELECT FROM pg_auth_members a JOIN pg_roles g ON g.oid = a.roleid
    WHERE a.member = r.oid AND g.rolname = 'neon_superuser') AS neon_superuser,
  r.rolcanlogin AS login
FROM pg_roles r
WHERE r.rolname ILIKE '%readonly%' OR r.rolname ILIKE '%read_only%'
ORDER BY r.rolname;

-- 4. Ägare. FÖRE och EFTER: migratorn äger databasen, de tre schemana och alla tabeller.
-- Produktion: croupier_studio har en tabell (moving_drift_control) som ägs av neondb_owner.
SELECT 'database' AS kind, datname::text AS name, pg_get_userbyid(datdba) AS owner, 1 AS objects
FROM pg_database WHERE datname = current_database()
UNION ALL
SELECT 'schema', nspname::text, pg_get_userbyid(nspowner), 1
FROM pg_namespace WHERE nspname IN ('croupier_auth', 'croupier_game', 'croupier_studio')
UNION ALL
SELECT 'tables in ' || n.nspname, CASE WHEN count(*) < 3 THEN string_agg(c.relname, ', ' ORDER BY c.relname) END,
  pg_get_userbyid(c.relowner), count(*)::integer
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('croupier_auth', 'croupier_game', 'croupier_studio') AND c.relkind IN ('r', 'p')
GROUP BY n.nspname, c.relowner
ORDER BY 1, 2;

-- 5. Appens rättigheter mot matrisen: bara avvikelser visas.
-- FÖRE produktion: en rad per tabell med app_exists false (rollen finns inte än).
-- FÖRE preview: rader där croupier_staging_app har mer än matrisen (bred DML i dag).
-- EFTER: inga rader.
WITH env(database_name, app) AS (VALUES ('croupier_game', 'croupier_game_app'), ('croupier_staging', 'croupier_staging_app'),
  ('scoutgaming_main', 'scoutgaming_main_app')),
role AS (SELECT (SELECT oid FROM pg_roles WHERE rolname = env.app) AS oid FROM env WHERE env.database_name = current_database()),
matrix(schema_name, table_name, privileges) AS (VALUES
  ('croupier_auth', 'api_keys', 'SELECT, INSERT, UPDATE'),
  ('croupier_auth', 'bo_auth_epochs', 'SELECT, INSERT, UPDATE'),
  ('croupier_auth', 'bo_lab_handoffs', 'SELECT, DELETE'),
  ('croupier_auth', 'lab_sessions', 'SELECT, INSERT, DELETE'),
  ('croupier_auth', 'meta', 'SELECT, INSERT, UPDATE, DELETE'),
  ('croupier_auth', 'tokens', 'SELECT, INSERT, DELETE'),
  ('croupier_auth', 'users', 'SELECT, INSERT, UPDATE, DELETE'),
  ('croupier_game', 'blackjack_tables', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'bo_game_handoffs', 'SELECT, DELETE'),
  ('croupier_game', 'craig_player_links', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'lissabon_profile_sessions', ''),
  ('croupier_game', 'lissabon_profiles', ''),
  ('croupier_game', 'native_presentations', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'partner_idem', 'SELECT, INSERT'),
  ('croupier_game', 'partner_players', 'SELECT, INSERT'),
  ('croupier_game', 'partner_rounds', 'SELECT, INSERT'),
  ('croupier_game', 'player_accounts', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'player_admin_events', 'SELECT, INSERT'),
  ('croupier_game', 'player_chat_memory_meta', 'SELECT, INSERT'),
  ('croupier_game', 'player_chat_memory_profiles', 'SELECT, INSERT, UPDATE, DELETE'),
  ('croupier_game', 'player_chat_memory_requests', 'SELECT, INSERT, UPDATE, DELETE'),
  ('croupier_game', 'player_probe_attempts', 'SELECT, INSERT, UPDATE, DELETE'),
  ('croupier_game', 'player_probe_facts', 'SELECT, INSERT, DELETE'),
  ('croupier_game', 'player_probe_profiles', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'player_probe_rounds', 'SELECT, INSERT, DELETE'),
  ('croupier_game', 'player_probe_sessions', 'SELECT, INSERT, UPDATE, DELETE'),
  ('croupier_game', 'player_probe_sources', 'SELECT, INSERT, DELETE'),
  ('croupier_game', 'player_sessions', 'SELECT, INSERT, UPDATE, DELETE'),
  ('croupier_game', 'players', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'preview_sessions', 'SELECT, INSERT, DELETE'),
  ('croupier_game', 'roulette_tables', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'shared_table_audit', 'SELECT, INSERT'),
  ('croupier_game', 'shared_table_config_heads', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'shared_table_configs', 'SELECT, INSERT'),
  ('croupier_game', 'shared_table_delivery', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'shared_table_members', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'shared_table_outbox', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'shared_table_pauses', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'shared_table_presence', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'shared_table_presentation_receiver', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'shared_table_receipts', 'SELECT, INSERT'),
  ('croupier_game', 'shared_table_rooms', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'shared_table_shoes', 'SELECT, INSERT, UPDATE'),
  ('croupier_game', 'shared_table_ticks', 'SELECT, INSERT'),
  ('croupier_game', 'shared_wallet_hands', 'SELECT, INSERT, DELETE'),
  ('croupier_game', 'shared_wallet_reservations', 'SELECT, INSERT, UPDATE, DELETE'),
  ('croupier_game', 'storage_migrations', 'SELECT'),
  ('croupier_game', 'transactions', 'SELECT, INSERT'),
  ('croupier_studio', 'audit_events', 'SELECT, INSERT'),
  ('croupier_studio', 'document_history', 'SELECT, INSERT'),
  ('croupier_studio', 'documents', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'forge_dealers', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'forge_jobs', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'fullfile_budget_policies', 'SELECT, INSERT'),
  ('croupier_studio', 'fullfile_reservations', 'SELECT, INSERT'),
  ('croupier_studio', 'gpu_budget_policies', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'gpu_reservations', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'gpu_sessions', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'media_records', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'moving_drift_control', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'moving_speech_bindings', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'moving_speech_budget_amendments', 'SELECT, INSERT'),
  ('croupier_studio', 'operator_ai_attempts', 'SELECT, INSERT'),
  ('croupier_studio', 'operator_audit_events', 'SELECT, INSERT'),
  ('croupier_studio', 'operator_branding_drafts', 'SELECT, INSERT'),
  ('croupier_studio', 'operator_material_policies', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'operator_materials', 'SELECT, INSERT'),
  ('croupier_studio', 'operator_memberships', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'operator_packages', 'SELECT, INSERT'),
  ('croupier_studio', 'operator_portal_settings', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'operator_qa_attempts', ''),
  ('croupier_studio', 'operator_qa_campaigns', ''),
  ('croupier_studio', 'operator_qa_gate', ''),
  ('croupier_studio', 'operator_roles', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'operator_table_addresses', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'operators', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'runtime_media_catalogs', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'speech_execution_leases', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'speech_reply_records', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'speech_requests', 'SELECT, INSERT, UPDATE'),
  ('croupier_studio', 'storage_migrations', 'SELECT'),
  ('croupier_studio', 'studio_job_cancellations', 'SELECT, INSERT'),
  ('croupier_studio', 'studio_jobs', 'SELECT, INSERT')),
actual AS (
  SELECT n.nspname::text AS schema_name, c.relname::text AS table_name, role.oid IS NOT NULL AS app_exists,
    concat_ws(', ',
      CASE WHEN has_table_privilege(role.oid, c.oid, 'SELECT') THEN 'SELECT' END,
      CASE WHEN has_table_privilege(role.oid, c.oid, 'INSERT') THEN 'INSERT' END,
      CASE WHEN has_table_privilege(role.oid, c.oid, 'UPDATE') THEN 'UPDATE' END,
      CASE WHEN has_table_privilege(role.oid, c.oid, 'DELETE') THEN 'DELETE' END) AS privileges,
    COALESCE(has_table_privilege(role.oid, c.oid, 'TRUNCATE, REFERENCES, TRIGGER'), false) AS other_privileges
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN role
  WHERE n.nspname IN ('croupier_auth', 'croupier_game', 'croupier_studio') AND c.relkind IN ('r', 'p'))
SELECT a.schema_name, a.table_name, a.app_exists, m.privileges AS expected, a.privileges AS actual, a.other_privileges
FROM actual a LEFT JOIN matrix m USING (schema_name, table_name)
WHERE NOT a.app_exists OR a.other_privileges OR m.privileges IS DISTINCT FROM a.privileges
ORDER BY 1, 2;

-- 6. Läsrollens rättigheter på tabeller. EFTER: exakt tre rader, alla 'SELECT':
-- croupier_game.storage_migrations, croupier_studio.operator_packages och
-- croupier_studio.storage_migrations. FÖRE: inga rader (rollen finns inte). Ett tilläggs egna
-- vyer (pg_stat_statements i croupier_game i produktionen, läsbara för PUBLIC) räknas inte.
WITH env(database_name, readonly) AS (VALUES ('croupier_game', 'croupier_game_readonly'), ('croupier_staging', 'croupier_staging_readonly'),
  ('scoutgaming_main', 'scoutgaming_main_readonly')),
role AS (SELECT (SELECT oid FROM pg_roles WHERE rolname = env.readonly) AS oid FROM env WHERE env.database_name = current_database())
SELECT n.nspname AS schema_name, c.relname AS table_name,
  concat_ws(', ',
    CASE WHEN has_table_privilege(role.oid, c.oid, 'SELECT') THEN 'SELECT' END,
    CASE WHEN has_table_privilege(role.oid, c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN 'WRITE' END) AS privileges
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN role
WHERE role.oid IS NOT NULL AND n.nspname IN ('public', 'croupier_auth', 'croupier_game', 'croupier_studio')
  AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
  AND has_table_privilege(role.oid, c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
  AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
ORDER BY 1, 2;

-- 7. Schemarättigheter. EFTER: app usage true i croupier_auth, croupier_game och
-- croupier_studio; readonly usage true i croupier_game och croupier_studio och false i
-- croupier_auth; usage i public följer PUBLIC (schemat har inga tabeller); create false på
-- alla rader för app, readonly och PUBLIC.
WITH env(database_name, app, readonly) AS (VALUES
  ('croupier_game', 'croupier_game_app', 'croupier_game_readonly'),
  ('croupier_staging', 'croupier_staging_app', 'croupier_staging_readonly'),
  ('scoutgaming_main', 'scoutgaming_main_app', 'scoutgaming_main_readonly')),
who AS (
  SELECT 'app' AS kind, (SELECT oid FROM pg_roles WHERE rolname = env.app) AS oid FROM env WHERE env.database_name = current_database()
  UNION ALL SELECT 'readonly', (SELECT oid FROM pg_roles WHERE rolname = env.readonly) FROM env WHERE env.database_name = current_database()
  UNION ALL SELECT 'PUBLIC', 0::oid)
SELECT n.nspname AS schema_name, who.kind,
  CASE WHEN who.oid = 0 THEN has_schema_privilege('public', n.oid, 'USAGE') ELSE has_schema_privilege(who.oid, n.oid, 'USAGE') END AS usage,
  CASE WHEN who.oid = 0 THEN has_schema_privilege('public', n.oid, 'CREATE') ELSE has_schema_privilege(who.oid, n.oid, 'CREATE') END AS "create"
FROM pg_namespace n CROSS JOIN who
WHERE n.nspname IN ('public', 'croupier_auth', 'croupier_game', 'croupier_studio') AND who.oid IS NOT NULL
ORDER BY 1, 2;

-- 8. Default privileges. EFTER: för migratorn i croupier_auth, croupier_game och
-- croupier_studio en rad 'r' med <app>=arwd/<migrator> och en rad 'S' med <app>=U/<migrator>;
-- i produktionen samma två rader för neondb_owner i croupier_studio. Neons egna rader för
-- cloud_admin i public får finnas kvar. Andra rader som ger app- eller läsrollen något är
-- avvikelser. En restore som croupier_game återskapar bara migratorns rader; neondb_owners sätts
-- tillbaka i återställningsguidens steg 6 (docs/operations/ENVIRONMENT-RESTORATION.md).
SELECT pg_get_userbyid(d.defaclrole) AS for_role, n.nspname AS schema_name, d.defaclobjtype AS object_type, d.defaclacl::text AS acl
FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
ORDER BY 1, 2, 3;

-- 9. Databasen. EFTER: app och readonly har connect true och create false. temporary följer
-- PUBLIC och ändras inte av rollfilerna.
WITH env(database_name, migrator, app, readonly) AS (VALUES
  ('croupier_game', 'croupier_game', 'croupier_game_app', 'croupier_game_readonly'),
  ('croupier_staging', 'croupier_staging_migrator', 'croupier_staging_app', 'croupier_staging_readonly'),
  ('scoutgaming_main', 'scoutgaming_main_migrator', 'scoutgaming_main_app', 'scoutgaming_main_readonly'))
SELECT r.rolname, has_database_privilege(r.oid, current_database(), 'CONNECT') AS connect,
  has_database_privilege(r.oid, current_database(), 'CREATE') AS "create",
  has_database_privilege(r.oid, current_database(), 'TEMPORARY') AS temporary
FROM pg_roles r JOIN env e ON e.database_name = current_database() AND r.rolname IN (e.migrator, e.app, e.readonly)
ORDER BY 1;

-- 10. Bara när du är inloggad som läsrollen: readiness kan läsa sina tabeller och sessionen
-- är skrivskyddad. EFTER: on, och tre antal utan fel.
SELECT current_setting('default_transaction_read_only') AS read_only,
  (SELECT count(*) FROM croupier_game.storage_migrations) AS game_ledger,
  (SELECT count(*) FROM croupier_studio.storage_migrations) AS studio_ledger,
  (SELECT count(*) FROM croupier_studio.operator_packages) AS packages;
