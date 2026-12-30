-- Webbens enda väg att blockera, öppna och stänga en spelare. Bara ett aktivt Scoutkonto med rollen admin eller chief får.
-- Den kör med ägarens rätt, eftersom webben inte får skriva i play.
CREATE FUNCTION play.set_player_status(
  p_player_id uuid, p_status text, p_actor_id uuid, p_reason text
) RETURNS TABLE (status text, changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  old_status text;
  player_operator uuid;
BEGIN
  -- Låsen: spelaren, aktören delat och sist spelarens konto. Det är samma ordning som när lösenordet byts.
  SELECT p.status, p.operator_id INTO old_status, player_operator FROM play.players p
    WHERE p.id = p_player_id FOR NO KEY UPDATE;
  PERFORM FROM identity.accounts a
    WHERE a.id = p_actor_id AND a.role IN ('admin', 'chief') AND a.status = 'active' FOR SHARE;
  -- Aktören prövas först, så att en obehörig inte får veta om spelaren finns.
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aktören får inte ändra spelare' USING ERRCODE = '23514', CONSTRAINT = 'player_actor_denied';
  END IF;
  IF old_status IS NULL THEN
    RAISE EXCEPTION 'Spelaren finns inte' USING ERRCODE = '23514', CONSTRAINT = 'player_missing';
  END IF;
  PERFORM FROM identity.accounts a WHERE a.id = p_player_id FOR NO KEY UPDATE;

  IF old_status = p_status THEN
    RETURN QUERY SELECT old_status, false;
    RETURN;
  END IF;

  -- Spärrarna i grundschemat nekar byte från stängt och stängning vid pågående spel. De för också över läget till
  -- kontot och höjer epoken, så att spelarens sessioner slutar gälla.
  UPDATE play.players AS p SET status = p_status WHERE p.id = p_player_id;
  INSERT INTO identity.journal (operator_id, actor_id, action, subject_kind, subject_id, detail)
    VALUES (player_operator, p_actor_id,
      CASE p_status WHEN 'blocked' THEN 'player.blocked' WHEN 'closed' THEN 'player.closed' ELSE 'player.unblocked' END,
      'player', p_player_id::text, jsonb_build_object('reason', p_reason));
  RETURN QUERY SELECT p_status, true;
END $$;

REVOKE ALL ON FUNCTION play.set_player_status(uuid, text, uuid, text) FROM PUBLIC;
