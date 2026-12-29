-- Det första Scout-kontot. Körs bara av migrator, genom skapaForstaScoutkonto(). Finns ett Scout-konto ändras
-- ingenting, oavsett dess status. Spelares och bolags konton räknas inte: de kan ha kommit före.
-- Lösenordet når aldrig databasen: anroparen räknar ut salt och hash.
-- Svarar sant om kontot skapades. Låset på tabellen gör att två körningar samtidigt ger ett konto.
CREATE FUNCTION identity.create_first_scout_account(
  p_name_key text, p_display_name text, p_password_salt text, p_password_hash text
) RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  account uuid;
BEGIN
  LOCK TABLE identity.accounts IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM identity.accounts a WHERE a.role IN ('admin', 'chief', 'developer')) THEN
    RETURN false;
  END IF;
  IF p_password_salt IS NULL OR p_password_hash IS NULL THEN
    RAISE EXCEPTION 'Det första kontot kräver ett lösenord' USING ERRCODE = '23514', CONSTRAINT = 'first_account_password';
  END IF;
  INSERT INTO identity.accounts (role, display_name, password_salt, password_hash)
    VALUES ('admin', p_display_name, p_password_salt, p_password_hash)
    RETURNING id INTO account;
  INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES (p_name_key, account, 'name');
  INSERT INTO identity.journal (actor_id, action, subject_kind, subject_id, detail)
    VALUES (account, 'account.create', 'account', account::text, '{"first": true}');
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION identity.create_first_scout_account(text, text, text, text) FROM PUBLIC;
