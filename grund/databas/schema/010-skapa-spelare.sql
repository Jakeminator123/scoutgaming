-- Webbens enda väg att skapa en spelare. Funktionen lägger in konto, inloggning, spelare, startkredit och journalrad.
-- Den kör med ägarens rätt, eftersom webben inte får skriva i play. Startkrediten är fast och är inget argument.
-- Namnens form och lösenordets längd prövas av grund/konton, som också räknar ut salt och hash.
CREATE FUNCTION play.create_player(
  p_id uuid, p_operator_id uuid, p_name_key text, p_email text, p_display_name text, p_locale text,
  p_password_salt text, p_password_hash text, p_actor_id uuid
) RETURNS TABLE (currency text, created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  start_credit CONSTANT bigint := 100000;
  credit_key CONSTANT text := 'start_credit:' || p_id::text;
  player_currency text;
BEGIN
  -- Bolaget får inte stängas av medan spelaren skapas. Valutan är alltid bolagets.
  SELECT o.default_currency INTO player_currency FROM identity.operators o
    WHERE o.id = p_operator_id AND o.status = 'active' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bolaget finns inte eller är inte aktivt'
      USING ERRCODE = '23514', CONSTRAINT = 'player_operator_unavailable';
  END IF;

  -- Utan aktör registrerar sig spelaren själv.
  IF p_actor_id IS NOT NULL THEN
    PERFORM FROM identity.accounts a
      WHERE a.id = p_actor_id AND a.role IN ('admin', 'chief') AND a.status = 'active' FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Aktören får inte skapa spelare' USING ERRCODE = '23514', CONSTRAINT = 'player_actor_denied';
    END IF;
  END IF;

  IF p_password_salt IS NULL OR p_password_hash IS NULL THEN
    RAISE EXCEPTION 'En spelare kräver ett lösenord' USING ERRCODE = '23514', CONSTRAINT = 'player_password_required';
  END IF;

  -- Ett samtidigt anrop med samma id väntar här tills det första är klart. Läsningen är en egen sats, så att den ser
  -- det som det första sparade. Ett omförsök skriver ingenting och ger ingen ny kredit.
  INSERT INTO identity.accounts (id, role, display_name, locale, password_salt, password_hash)
    VALUES (p_id, 'player', p_display_name, p_locale, p_password_salt, p_password_hash)
    ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN
    SELECT p.currency INTO player_currency
      FROM play.players p JOIN identity.account_logins l ON l.account_id = p.id
      WHERE p.id = p_id AND p.operator_id = p_operator_id AND l.kind = 'name' AND l.name_key = p_name_key;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Id:t finns med annat innehåll' USING ERRCODE = '23505', CONSTRAINT = 'player_id_taken';
    END IF;
    RETURN QUERY SELECT player_currency, false;
    RETURN;
  END IF;

  -- Ett upptaget namn eller en upptagen e-post faller på account_logins_pkey och tar med sig kontot.
  INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES (p_name_key, p_id, 'name');
  IF p_email IS NOT NULL THEN
    INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES (p_email, p_id, 'email');
  END IF;

  INSERT INTO play.players (id, operator_id, currency, balance_minor)
    VALUES (p_id, p_operator_id, player_currency, start_credit);
  INSERT INTO play.ledger (player_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint)
    VALUES (p_id, 'start_credit', start_credit, start_credit, player_currency, credit_key,
      encode(sha256(convert_to(credit_key || ':' || start_credit::text, 'UTF8')), 'hex'));

  -- Inget namn och ingen e-post: journalen är fast och går inte att rensa.
  INSERT INTO identity.journal (operator_id, actor_id, action, subject_kind, subject_id)
    VALUES (p_operator_id, coalesce(p_actor_id, p_id), 'player.created', 'player', p_id::text);
  RETURN QUERY SELECT player_currency, true;
END $$;

REVOKE ALL ON FUNCTION play.create_player(uuid, uuid, text, text, text, text, text, text, uuid) FROM PUBLIC;
