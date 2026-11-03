-- Databasroller, steg 2 av 3: sätt lösenord för en roll. Stegplan: docs/operations/DATABASE-ROLES.md.
--
-- Helst med psql, som bara skickar SCRAM-hashen:  \password croupier_game_app
-- Annars här, som neondb_owner i miljöns databas: ersätt de två platshållarna, kör en gång per
-- roll och spara inte frågan i redigeraren. Lösenordet skrivs aldrig i Git, chatt eller kvitton.
-- Generera det lokalt, till exempel:
--   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
-- Filen nekar orörda platshållare, korta lösenord och roller utanför miljöns tre roller.
DO $password$
DECLARE
  target constant text := '<ROLL>';      -- till exempel croupier_game_app
  secret constant text := '<LÖSENORD>';  -- minst 32 tecken, slumpat
  allowed text[];
BEGIN
  SELECT m.roles INTO allowed
  FROM (VALUES ('croupier_game', ARRAY['croupier_game', 'croupier_game_app', 'croupier_game_readonly']),
               ('croupier_staging', ARRAY['croupier_staging_migrator', 'croupier_staging_app', 'croupier_staging_readonly']))
    AS m(database_name, roles)
  WHERE m.database_name = current_database();
  IF NOT FOUND THEN RAISE EXCEPTION 'password_unknown_database: %', current_database(); END IF;
  IF NOT target = ANY (allowed) THEN
    RAISE EXCEPTION 'password_unknown_role' USING HINT = 'Ange en av ' || array_to_string(allowed, ', ') || '.';
  END IF;
  IF secret LIKE '<%' OR length(secret) < 32 THEN
    RAISE EXCEPTION 'password_placeholder_or_short' USING HINT = 'Ersätt <LÖSENORD> med ett slumpat lösenord på minst 32 tecken.';
  END IF;
  EXECUTE format('ALTER ROLE %I PASSWORD %L', target, secret);
  RAISE NOTICE 'password_set: %', target;
END
$password$;
