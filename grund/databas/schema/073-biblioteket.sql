-- Biblioteket: en egen bakgrund utan licens, och vem som lade till en egen bakgrund eller ett eget bord.
--
-- Filen ändrar ingen rad som finns. De gamla raderna har licens och klarar därför de nya villkoren, och created_by är tom på dem.

-- Licensen får saknas ----------------------------------------------------------------------------------------------

-- Samma villkor som i 060, utom att licence får vara tom för en bild. Källan krävs fortfarande.
ALTER TABLE studio.backgrounds
  DROP CONSTRAINT backgrounds_rum,
  DROP CONSTRAINT backgrounds_platt,
  ADD CONSTRAINT backgrounds_rum CHECK (
    kind <> 'rum' OR colour IS NULL
      AND num_nulls(asset_id, source, horizon, rotation, mirrored, blur, brightness) = 0
  ),
  ADD CONSTRAINT backgrounds_platt CHECK (
    kind <> 'platt' OR num_nonnulls(colour, rotation, mirrored) = 0
      AND num_nulls(asset_id, source, horizon, blur, brightness) = 0
  );

-- Licensen fylls i en gång efteråt. Alla andra kolumner är lika fasta som förut, och append_only_truncate är orörd.
DROP TRIGGER append_only ON studio.backgrounds;
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.backgrounds
  FOR EACH ROW EXECUTE FUNCTION ops.append_only('licence');
CREATE TRIGGER background_licence_is_final BEFORE UPDATE ON studio.backgrounds
  FOR EACH ROW EXECUTE FUNCTION ops.set_once('licence');

-- En låst scen kan nå en spelare, så dess bild har alltid en licens. Den töms aldrig, så det räcker att pröva när scenversionen
-- skrivs. En färg och studion har ingen bild. Finns bakgrunden inte nekar nyckeln.
CREATE FUNCTION studio.scene_background_has_licence() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (
    SELECT FROM studio.backgrounds b
    WHERE b.id = NEW.background_id AND b.kind IN ('rum', 'platt') AND b.licence IS NULL
  ) THEN
    RAISE EXCEPTION 'Scenens bakgrund saknar licens' USING ERRCODE = '23514', CONSTRAINT = 'scene_background_has_licence';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scene_background_has_licence BEFORE INSERT ON studio.scene_versions
  FOR EACH ROW EXECUTE FUNCTION studio.scene_background_has_licence();

-- Vems raden är ----------------------------------------------------------------------------------------------------

-- Ifylld är en rad i biblioteket. Tom är startinnehållet, eller en rad som Lägg ut har räknat fram.
ALTER TABLE studio.backgrounds ADD COLUMN created_by uuid REFERENCES identity.accounts (id);
ALTER TABLE studio.table_designs ADD COLUMN created_by uuid REFERENCES identity.accounts (id);
