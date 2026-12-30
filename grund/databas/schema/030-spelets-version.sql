-- Spelets version går bara framåt. En ny version kan bara läggas till, så pekaren är det enda som går att flytta.
CREATE FUNCTION publish.game_version_forward() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.current_version IS NOT NULL AND (NEW.current_version IS NULL OR NEW.current_version < OLD.current_version) THEN
    RAISE EXCEPTION 'Spelets version går bara framåt' USING ERRCODE = '23514', CONSTRAINT = 'game_version_forward';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER game_version_forward BEFORE UPDATE ON publish.games
  FOR EACH ROW EXECUTE FUNCTION publish.game_version_forward();
