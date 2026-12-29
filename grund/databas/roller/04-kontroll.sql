-- Rollerna, fil 4 av 4: kontroll för en människa vid en utrullning.
--
-- Bara läsfrågor, och bara mot systemkatalogen. Alla roller får köra dem, också lasning, och de går
-- att köra både före och efter rollfilerna. Varje fråga säger vad som är väntat efteråt.
-- Skillnaden mot matrisen räknar jamforRattigheter() i jamfor.ts ut; planen i installera.ts visar den.

-- 1. Var är jag? Väntat: den databas och den roll du tänkt dig, och version 18.
SELECT current_database() AS databas, current_user AS roll, current_setting('server_version') AS version;

-- 2. Rollerna. Väntat: sex rader med finns och login true, utokade och medlem_i tomma. Alla utom migrator har
-- statement_timeout=15s och lock_timeout=5s. lasning har också default_transaction_read_only=on. Lösenord syns inte här.
SELECT v.namn AS roll, r.oid IS NOT NULL AS finns, r.rolcanlogin AS login,
  concat_ws(', ', CASE WHEN r.rolsuper THEN 'SUPERUSER' END, CASE WHEN r.rolcreatedb THEN 'CREATEDB' END,
    CASE WHEN r.rolcreaterole THEN 'CREATEROLE' END, CASE WHEN r.rolreplication THEN 'REPLICATION' END,
    CASE WHEN r.rolbypassrls THEN 'BYPASSRLS' END) AS utokade,
  (SELECT string_agg(pg_get_userbyid(m.roleid), ', ' ORDER BY m.roleid) FROM pg_auth_members m WHERE m.member = r.oid) AS medlem_i,
  array_to_string(r.rolconfig, ', ') AS installningar
FROM unnest(ARRAY['migrator', 'spelserver', 'webb', 'studio', 'dealerworker', 'lasning']) WITH ORDINALITY AS v(namn, nr)
LEFT JOIN pg_roles r ON r.rolname = v.namn
ORDER BY v.nr;

-- 3. Vem kan agera som en av rollerna? Väntat: bara rollen som körde 01-roller.sql, med delar_ut true och
-- arver och kan_bli false. En rad med kan_bli true betyder att överlämningen inte lämnade tillbaka sin rätt.
SELECT pg_get_userbyid(m.roleid) AS roll, pg_get_userbyid(m.member) AS medlem,
  m.admin_option AS delar_ut, m.inherit_option AS arver, m.set_option AS kan_bli
FROM pg_auth_members m
WHERE pg_get_userbyid(m.roleid) IN ('migrator', 'spelserver', 'webb', 'studio', 'dealerworker', 'lasning')
ORDER BY 1, 2;

-- 4. Ägare. Väntat: migrator på varje rad. Före migreringarna finns bara raden för databasen.
SELECT 'databasen' AS slag, d.datname::text AS namn, pg_get_userbyid(d.datdba) AS agare, 1::bigint AS antal
FROM pg_database d WHERE d.datname = current_database()
UNION ALL
SELECT 'schema', n.nspname::text, pg_get_userbyid(n.nspowner), 1
FROM pg_namespace n WHERE n.nspname IN ('identity', 'play', 'publish', 'studio', 'ops')
UNION ALL
SELECT 'tabeller och vyer', n.nspname::text, pg_get_userbyid(c.relowner), count(*)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('identity', 'play', 'publish', 'studio', 'ops') AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
GROUP BY n.nspname, c.relowner
UNION ALL
SELECT 'funktioner', n.nspname::text, pg_get_userbyid(p.proowner), count(*)
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('identity', 'play', 'publish', 'studio', 'ops')
GROUP BY n.nspname, p.proowner
ORDER BY 1, 2, 3;

-- 5. Databasen och schemana. Väntat: ansluta är true för de fem rollerna och false för PUBLIC. skapa, tillfalliga
-- och skapa_i_scheman är false eller tomma överallt. anvander är de scheman som 03-rattigheter.sql ger, aldrig public.
SELECT v.namn AS roll,
  has_database_privilege(v.oid, current_database(), 'CONNECT') AS ansluta,
  has_database_privilege(v.oid, current_database(), 'CREATE') AS skapa,
  has_database_privilege(v.oid, current_database(), 'TEMPORARY') AS tillfalliga,
  (SELECT string_agg(n.nspname, ', ' ORDER BY n.nspname) FROM pg_namespace n
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND has_schema_privilege(v.oid, n.oid, 'USAGE')) AS anvander,
  (SELECT string_agg(n.nspname, ', ' ORDER BY n.nspname) FROM pg_namespace n
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND has_schema_privilege(v.oid, n.oid, 'CREATE')) AS skapa_i_scheman
FROM (
  SELECT r.rolname::text AS namn, r.oid FROM pg_roles r
  WHERE r.rolname IN ('spelserver', 'webb', 'studio', 'dealerworker', 'lasning')
  UNION ALL SELECT 'PUBLIC', 0::oid
) v
ORDER BY 1;

-- 6. Rättigheterna per tabell och roll. Väntat: samma rader som i 03-rattigheter.sql. En tabell som inte syns här är
-- stängd för alla utom migrator.
SELECT t.tabell, t.roll,
  string_agg(t.ratt || CASE WHEN t.hela THEN '' ELSE ' (' || t.kolumner || ')' END, ', ' ORDER BY t.nr)
    FILTER (WHERE t.hela OR t.kolumner IS NOT NULL) AS rattigheter
FROM (
  SELECT c.oid::regclass::text AS tabell, r.rolname AS roll, p.ratt, p.nr, has_table_privilege(r.oid, c.oid, p.ratt) AS hela,
    (SELECT string_agg(a.attname, ', ' ORDER BY a.attnum) FROM pg_attribute a
      WHERE p.ratt <> 'DELETE' AND a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        AND CASE WHEN p.ratt <> 'DELETE' THEN has_column_privilege(r.oid, c.oid, a.attnum, p.ratt) END) AS kolumner
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN pg_roles r CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) WITH ORDINALITY AS p(ratt, nr)
  WHERE n.nspname IN ('identity', 'play', 'publish', 'studio', 'ops') AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND r.rolname IN ('spelserver', 'webb', 'studio', 'dealerworker', 'lasning')
) t
GROUP BY t.tabell, t.roll
HAVING bool_or(t.hela OR t.kolumner IS NOT NULL)
ORDER BY 1, 2;

-- 7. Rättigheter som ingen ska ha. Väntat: inga rader. En rad är något till PUBLIC eller till en roll utanför de sex,
-- eller TRUNCATE, REFERENCES, TRIGGER eller MAINTAIN till någon.
SELECT o.slag, o.namn, CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS roll, a.privilege_type AS ratt
FROM (
  SELECT 'schema' AS slag, n.nspname::text AS namn, n.oid AS schema, n.nspowner AS agare, n.nspacl AS acl FROM pg_namespace n
  UNION ALL
  SELECT 'tabell', c.oid::regclass::text, c.relnamespace, c.relowner, c.relacl FROM pg_class c
  UNION ALL
  SELECT 'kolumn', c.oid::regclass::text || '.' || k.attname, c.relnamespace, c.relowner, k.attacl
  FROM pg_attribute k JOIN pg_class c ON c.oid = k.attrelid
  UNION ALL
  SELECT 'funktion', p.oid::regprocedure::text, p.pronamespace, p.proowner, COALESCE(p.proacl, acldefault('f', p.proowner)) FROM pg_proc p
) o JOIN pg_namespace n ON n.oid = o.schema CROSS JOIN LATERAL aclexplode(o.acl) a
WHERE n.nspname IN ('identity', 'play', 'publish', 'studio', 'ops') AND a.grantee <> o.agare
  AND (a.grantee = 0 OR pg_get_userbyid(a.grantee) NOT IN ('spelserver', 'webb', 'studio', 'dealerworker', 'lasning')
    OR a.privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'))
ORDER BY 1, 2, 3, 4;

-- 8. Funktionerna. Väntat: kor_som_agaren bara på de fyra i målbilden avsnitt 7. Tre av dem ger 03-rattigheter.sql en roll.
-- Den fjärde, bordets rad (040), är en trigger. Alla har ett search_path i installningar. far_kora är tom för triggrarnas
-- funktioner och för den som skapar det första Scout-kontot.
SELECT p.oid::regprocedure::text AS funktion, p.prosecdef AS kor_som_agaren, array_to_string(p.proconfig, ', ') AS installningar,
  (SELECT string_agg(r.rolname, ', ' ORDER BY r.rolname) FROM pg_roles r
    WHERE r.rolname IN ('spelserver', 'webb', 'studio', 'dealerworker', 'lasning') AND has_function_privilege(r.oid, p.oid, 'EXECUTE')) AS far_kora
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('identity', 'play', 'publish', 'studio', 'ops')
ORDER BY 1;

-- 9. Förval för det som skapas senare. Väntat: en enda rad, migrator utan schema, slag f och {migrator=X/migrator}.
-- Den stänger nya funktioner för PUBLIC. Molnets egna rader för andra roller får finnas.
SELECT pg_get_userbyid(d.defaclrole) AS skapare, n.nspname AS schema, d.defaclobjtype AS slag, d.defaclacl::text AS rattigheter
FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
ORDER BY 1, 2, 3;
