-- Bordets rad när ett spel får sin första version. Webben publicerar men får inte skriva i play, och spelservern skapar
-- aldrig ett bord. Funktionen kör därför med ägarens rätt, tar inga argument och går bara att nå genom triggern.
--
-- Raden i publish.game_versions måste finnas före ändringen av current_version: nyckeln tables_game_version prövas
-- direkt och inte vid commit. Ett spel som läggs in med current_version redan satt får inget bord.
CREATE FUNCTION play.create_first_table() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  -- JSON-värdet null betyder att ingen har öppnat bordet.
  INSERT INTO play.tables (operator_id, game_id, table_no, game_version, state)
    VALUES (NEW.operator_id, NEW.id, 1, NEW.current_version, 'null'::json)
    ON CONFLICT (game_id, table_no) DO NOTHING;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION play.create_first_table() FROM PUBLIC;

CREATE TRIGGER games_first_table AFTER UPDATE OF current_version ON publish.games
  FOR EACH ROW WHEN (OLD.current_version IS NULL AND NEW.current_version IS NOT NULL)
  EXECUTE FUNCTION play.create_first_table();
