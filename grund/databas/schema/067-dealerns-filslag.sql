-- En dealer pekar aldrig på en delad fil, och en persons dealer aldrig på en fil i paketets rörelser.
--
-- studio.dealer_files (062) väljer bort det som delas av alla. Pekar en dealer ändå på en sådan fil räknas den inte, och
-- studio.erase_person svarar klart med filen kvar. Villkoren är desamma som i vyn: ändras det ena ändras det andra.
-- * Repots filer och slagen rigg, bord och bakgrunder nekas när raden skrivs (dealer_file_kind).
-- * En fil i paketets rörelser nekas en dealer med person: när raden skrivs, och när dealern får sin person. En dealer utan
--   person får ha en sådan fil, men går då inte att knyta till någon. 062 nekar redan åt andra hållet, när paketet får filen.
--
-- Listan säger vad som nekas, inte vilket slag varje kolumn ska ha. Det senare prövar grund/filer när koden väljer en fil.
-- Scenens stillbild går därför igenom med flit. Den hör till scenen, som får visa vilken bild som helst. Är bilden en delad
-- fil ligger den kvar när personen raderas, och scenen töms.
--
-- Filen ersätter ingen funktion ur 062 och ingen vy. Den behöver 060 och 062, och går att köra både före och efter 064 och 065.
-- De får inte heller ersätta funktionerna här: i en ny databas körs de före den här filen, i en äldre efter.

-- Raderna är fasta (001 och 060), och ingen roll ändrar en fils slag eller lager eller en rörelses dealer. Därför räcker det
-- att pröva en ny rad, och inget lås behövs. En ögonblicksbild nekas redan av file_person_follows_dealer. Argumenten är
-- kolumnerna med filer.
CREATE FUNCTION studio.dealer_file_kind() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  new_row CONSTANT jsonb := to_jsonb(NEW);
  files CONSTANT uuid[] := ARRAY(
    SELECT (new_row ->> k)::uuid FROM unnest(TG_ARGV) AS k WHERE new_row ->> k IS NOT NULL);
BEGIN
  IF TG_TABLE_NAME = 'motion_versions' AND NOT EXISTS (
    SELECT FROM studio.motions m WHERE m.id = (new_row ->> 'motion_id')::uuid AND m.dealer_id IS NOT NULL
  ) THEN
    RETURN NEW;
  ELSIF EXISTS (
    SELECT FROM studio.assets a WHERE a.id = ANY (files) AND (a.store = 'repo' OR a.kind IN ('rigg', 'bord', 'bakgrunder'))
  ) THEN
    RAISE EXCEPTION 'En dealer pekar inte på en delad fil' USING ERRCODE = '23514', CONSTRAINT = 'dealer_file_kind';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER dealer_file_kind BEFORE INSERT ON studio.dealer_versions FOR EACH ROW
  EXECUTE FUNCTION studio.dealer_file_kind('source_asset_id', 'play_desktop_asset_id', 'play_mobile_asset_id');
CREATE TRIGGER dealer_file_kind BEFORE INSERT ON studio.motion_bakes FOR EACH ROW
  EXECUTE FUNCTION studio.dealer_file_kind('asset_id');
CREATE TRIGGER dealer_file_kind BEFORE INSERT ON studio.motion_versions FOR EACH ROW
  EXECUTE FUNCTION studio.dealer_file_kind('asset_id', 'reference_asset_id');
CREATE TRIGGER dealer_file_kind BEFORE INSERT ON studio.film_clips FOR EACH ROW
  EXECUTE FUNCTION studio.dealer_file_kind(
    'film_asset_id', 'track_asset_id', 'original_asset_id', 'reference_asset_id', 'processed_asset_id');

-- Samma regel som i 062: en fil i paketets rörelser hör aldrig till någon. Dealerns filer läses ur tabellerna, för vyn döljer
-- just de här. Namnet på utlösaren kommer efter file_person_follows_dealer och person_fits_files i 062. De har då låst
-- personen, dealern och filerna och nekat en ögonblicksbild, så den som sparar paketets rörelse samtidigt syns här.
CREATE FUNCTION studio.package_file_has_no_person() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  new_row CONSTANT jsonb := to_jsonb(NEW);
  dealer uuid := (new_row ->> 'dealer_id')::uuid;
  files uuid[];
BEGIN
  IF TG_TABLE_NAME = 'dealers' THEN
    dealer := (new_row ->> 'id')::uuid;
    files := ARRAY(
      SELECT d.asset_id FROM studio.dealer_versions v
        CROSS JOIN LATERAL (VALUES (v.source_asset_id), (v.play_desktop_asset_id), (v.play_mobile_asset_id)) AS d (asset_id)
        WHERE v.dealer_id = dealer
      UNION
      SELECT b.asset_id FROM studio.motion_bakes b WHERE b.dealer_id = dealer
      UNION
      SELECT d.asset_id FROM studio.motions m JOIN studio.motion_versions v ON v.motion_id = m.id
        CROSS JOIN LATERAL (VALUES (v.asset_id), (v.reference_asset_id)) AS d (asset_id)
        WHERE m.dealer_id = dealer
      UNION
      SELECT d.asset_id FROM studio.film_clips c
        CROSS JOIN LATERAL (
          VALUES (c.film_asset_id), (c.track_asset_id), (c.original_asset_id), (c.reference_asset_id), (c.processed_asset_id)
        ) AS d (asset_id)
        WHERE c.dealer_id = dealer);
  ELSE
    IF TG_TABLE_NAME = 'motion_versions' THEN
      SELECT m.dealer_id INTO dealer FROM studio.motions m WHERE m.id = (new_row ->> 'motion_id')::uuid;
    END IF;
    IF NOT EXISTS (SELECT FROM studio.dealers d WHERE d.id = dealer AND d.person_id IS NOT NULL) THEN
      RETURN NEW;
    END IF;
    files := ARRAY(SELECT (new_row ->> k)::uuid FROM unnest(TG_ARGV) AS k WHERE new_row ->> k IS NOT NULL);
  END IF;
  IF EXISTS (
    SELECT FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id
    WHERE m.dealer_id IS NULL AND (v.asset_id = ANY (files) OR v.reference_asset_id = ANY (files))
  ) THEN
    RAISE EXCEPTION 'Paketets fil hör inte till någon' USING ERRCODE = '23514', CONSTRAINT = 'file_has_one_person';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER shared_file_has_no_person BEFORE INSERT ON studio.dealer_versions FOR EACH ROW
  EXECUTE FUNCTION studio.package_file_has_no_person('source_asset_id', 'play_desktop_asset_id', 'play_mobile_asset_id');
CREATE TRIGGER shared_file_has_no_person BEFORE INSERT ON studio.motion_bakes FOR EACH ROW
  EXECUTE FUNCTION studio.package_file_has_no_person('asset_id');
CREATE TRIGGER shared_file_has_no_person BEFORE INSERT ON studio.motion_versions FOR EACH ROW
  EXECUTE FUNCTION studio.package_file_has_no_person('asset_id', 'reference_asset_id');
CREATE TRIGGER shared_file_has_no_person BEFORE INSERT ON studio.film_clips FOR EACH ROW
  EXECUTE FUNCTION studio.package_file_has_no_person(
    'film_asset_id', 'track_asset_id', 'original_asset_id', 'reference_asset_id', 'processed_asset_id');
CREATE TRIGGER shared_file_has_no_person BEFORE UPDATE OF person_id ON studio.dealers
  FOR EACH ROW WHEN (NEW.person_id IS DISTINCT FROM OLD.person_id) EXECUTE FUNCTION studio.package_file_has_no_person();

-- Finns en sådan rad redan gissas inget: filen faller och inget sparas. Frågan står efter spärrarna. De håller tabellerna tills
-- filen är sparad, så ingen rad hinner emellan. Koden är P0001, eftersom installationen bara visar texten då. Texten säger
-- vilken tabell det är, aldrig vad raden innehåller.
DO $$
DECLARE
  found_in text;
  is_shared boolean;
BEGIN
  SELECT r.source, a.store = 'repo' OR a.kind IN ('rigg', 'bord', 'bakgrunder') INTO found_in, is_shared
  FROM (
    SELECT 'studio.dealer_versions' AS source, v.dealer_id, d.asset_id
    FROM studio.dealer_versions v
    CROSS JOIN LATERAL (VALUES (v.source_asset_id), (v.play_desktop_asset_id), (v.play_mobile_asset_id)) AS d (asset_id)
    UNION ALL
    SELECT 'studio.motion_bakes', b.dealer_id, b.asset_id FROM studio.motion_bakes b
    UNION ALL
    SELECT 'studio.motion_versions', m.dealer_id, d.asset_id
    FROM studio.motion_versions v
    JOIN studio.motions m ON m.id = v.motion_id
    CROSS JOIN LATERAL (VALUES (v.asset_id), (v.reference_asset_id)) AS d (asset_id)
    WHERE m.dealer_id IS NOT NULL
    UNION ALL
    SELECT 'studio.film_clips', c.dealer_id, d.asset_id
    FROM studio.film_clips c
    CROSS JOIN LATERAL (
      VALUES (c.film_asset_id), (c.track_asset_id), (c.original_asset_id), (c.reference_asset_id), (c.processed_asset_id)
    ) AS d (asset_id)
  ) AS r
  JOIN studio.assets a ON a.id = r.asset_id
  JOIN studio.dealers p ON p.id = r.dealer_id
  WHERE a.store = 'repo' OR a.kind IN ('rigg', 'bord', 'bakgrunder') OR p.person_id IS NOT NULL AND EXISTS (
    SELECT FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id
    WHERE m.dealer_id IS NULL AND (v.asset_id = a.id OR v.reference_asset_id = a.id)
  )
  ORDER BY 1, 2 DESC LIMIT 1;
  IF is_shared THEN
    RAISE EXCEPTION '% har en dealer som pekar på en delad fil. Filen 067 kräver att ingen gör det.', found_in;
  ELSIF FOUND THEN
    RAISE EXCEPTION '% har en persons dealer som pekar på en fil i paketets rörelser. Filen 067 kräver att ingen gör det.', found_in;
  END IF;
END $$;
