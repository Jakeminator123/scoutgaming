-- Tagningarna: en hel film av en filmdealer, stillbilderna runt snitten, snittens versioner, och klippets pekare till snittet.
--
-- Filen ersätter studio.film_clip_files_apart (060) och vyn studio.dealer_files (065), och inget annat. studio.erase_person (068)
-- är orörd: raderna bär ingen fri text, och filerna tas genom vyn. En fil med lägre nummer som kommer in senare får inte ersätta
-- de två: i en ny databas körs den före. Filen ändrar ingen rad som finns.

-- Tabellerna ------------------------------------------------------------------------------------------------------

-- En film är en tagning, och raden är fast utom borttagningen. camera, table_shape, method och quality har samma gränser som i
-- studio.film_clips. original_asset_id är filmen som den kom in. processed_asset_id är dockans film, tom om den saknas, och flera
-- tagningar får ha samma. measured är det rena gröna, bara tal, och tom när filmen saknar grön bakgrund.
CREATE TABLE studio.film_takes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dealer_id uuid NOT NULL,
  dealer_kind text NOT NULL DEFAULT 'film' CHECK (dealer_kind = 'film'),
  -- Tomt för en uppladdad film.
  order_id uuid REFERENCES studio.orders (id),
  camera text NOT NULL CHECK (char_length(camera) BETWEEN 1 AND 40),
  table_shape text NOT NULL CHECK (char_length(table_shape) BETWEEN 1 AND 40),
  method text NOT NULL CHECK (method IN ('docka-filmad', 'genererad-dockfilm', 'genererad-ankarbild', 'filmad-person')),
  quality text CHECK (quality IN ('prov', 'slutlig')),
  original_asset_id uuid NOT NULL REFERENCES studio.assets (id),
  processed_asset_id uuid REFERENCES studio.assets (id),
  frames integer NOT NULL CHECK (frames > 0),
  fps integer NOT NULL CHECK (fps > 0),
  width integer NOT NULL CHECK (width > 0),
  height integer NOT NULL CHECK (height > 0),
  cards text NOT NULL CHECK (cards IN ('syns', 'syns-inte')),
  measured jsonb CHECK (jsonb_typeof(measured) = 'object' AND char_length(measured::text) <= 65536),
  created_by uuid NOT NULL REFERENCES identity.accounts (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  removed_by uuid REFERENCES identity.accounts (id),
  -- Stillbilderna och snitten pekar på tagningen med dess dealer, genom den här nyckeln.
  CONSTRAINT film_takes_id_dealer UNIQUE (id, dealer_id),
  -- Ett jobb som körs om ger ingen andra tagning.
  CONSTRAINT film_takes_original UNIQUE (original_asset_id),
  CONSTRAINT film_takes_dealer FOREIGN KEY (dealer_id, dealer_kind) REFERENCES studio.dealers (id, kind),
  CONSTRAINT film_takes_two_files CHECK (processed_asset_id <> original_asset_id),
  CONSTRAINT film_takes_quality_of_method CHECK (
    (method IN ('genererad-dockfilm', 'genererad-ankarbild')) = (quality IS NOT NULL)
  ),
  CONSTRAINT film_takes_removed_whole CHECK (num_nulls(removed_at, removed_by) IN (0, 2))
);
CREATE INDEX film_takes_of_dealer ON studio.film_takes (dealer_id, dealer_kind);
CREATE INDEX film_takes_order ON studio.film_takes (order_id);

-- Bilden kan visa ett ansikte. dealer_id står också här och i snitten, eftersom spärrarna läser dealern ur raden.
CREATE TABLE studio.film_take_stills (
  take_id uuid NOT NULL,
  dealer_id uuid NOT NULL,
  -- Rutan i tagningen, från 0.
  frame integer NOT NULL CHECK (frame >= 0),
  asset_id uuid NOT NULL REFERENCES studio.assets (id),
  PRIMARY KEY (take_id, frame),
  CONSTRAINT film_take_stills_take FOREIGN KEY (take_id, dealer_id) REFERENCES studio.film_takes (id, dealer_id)
);

-- En rad per version av snitten. Formatet står i innehall/filmklipp/tagning.ts och prövas av koden. Nyckeln nekar den andra av två
-- som sparar samma version.
CREATE TABLE studio.film_take_cuts (
  take_id uuid NOT NULL,
  dealer_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  cuts jsonb NOT NULL CHECK (jsonb_typeof(cuts) = 'object' AND char_length(cuts::text) <= 200000),
  created_by uuid NOT NULL REFERENCES identity.accounts (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (take_id, version),
  CONSTRAINT film_take_cuts_id_dealer UNIQUE (take_id, version, dealer_id),
  CONSTRAINT film_take_cuts_take FOREIGN KEY (take_id, dealer_id) REFERENCES studio.film_takes (id, dealer_id)
);

-- Klippet som är kapat ur en tagning säger vilken version av snitten, och platsen i listan, från 1. Tomt för klipp som har kommit
-- in på annat sätt. Nyckeln har dealern med, så ett klipp pekar aldrig på en annan dealers tagning.
ALTER TABLE studio.film_clips
  ADD COLUMN take_id uuid,
  ADD COLUMN cut_version integer,
  ADD COLUMN cut_position integer CHECK (cut_position >= 1),
  ADD CONSTRAINT film_clips_cut_whole CHECK (num_nulls(take_id, cut_version, cut_position) IN (0, 3)),
  ADD CONSTRAINT film_clips_cut FOREIGN KEY (take_id, cut_version, dealer_id)
    REFERENCES studio.film_take_cuts (take_id, version, dealer_id);
CREATE INDEX film_clips_of_cut ON studio.film_clips (take_id, cut_version, dealer_id);

CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.film_takes
  FOR EACH ROW EXECUTE FUNCTION ops.append_only('removed_at', 'removed_by');
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.film_takes
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();
CREATE TRIGGER film_take_removal_is_final BEFORE UPDATE ON studio.film_takes
  FOR EACH ROW EXECUTE FUNCTION ops.set_once('removed_at', 'removed_by');
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.film_take_stills
  FOR EACH ROW EXECUTE FUNCTION ops.append_only();
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.film_take_stills
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.film_take_cuts
  FOR EACH ROW EXECUTE FUNCTION ops.append_only();
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.film_take_cuts
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();

-- Raderna ---------------------------------------------------------------------------------------------------------

-- Samma spärrar som filmklippen (062 och 067): personen är aktiv, filerna bär dealerns person, och ingen av dem är delad.
CREATE TRIGGER only_active_person BEFORE INSERT ON studio.film_takes
  FOR EACH ROW EXECUTE FUNCTION studio.only_active_person();
CREATE TRIGGER only_active_person BEFORE INSERT ON studio.film_take_stills
  FOR EACH ROW EXECUTE FUNCTION studio.only_active_person();
CREATE TRIGGER only_active_person BEFORE INSERT ON studio.film_take_cuts
  FOR EACH ROW EXECUTE FUNCTION studio.only_active_person();
CREATE TRIGGER file_person_follows_dealer BEFORE INSERT ON studio.film_takes
  FOR EACH ROW EXECUTE FUNCTION studio.file_person_follows_dealer('original_asset_id', 'processed_asset_id');
CREATE TRIGGER file_person_follows_dealer BEFORE INSERT ON studio.film_take_stills
  FOR EACH ROW EXECUTE FUNCTION studio.file_person_follows_dealer('asset_id');
CREATE TRIGGER dealer_file_kind BEFORE INSERT ON studio.film_takes
  FOR EACH ROW EXECUTE FUNCTION studio.dealer_file_kind('original_asset_id', 'processed_asset_id');
CREATE TRIGGER dealer_file_kind BEFORE INSERT ON studio.film_take_stills
  FOR EACH ROW EXECUTE FUNCTION studio.dealer_file_kind('asset_id');
CREATE TRIGGER shared_file_has_no_person BEFORE INSERT ON studio.film_takes
  FOR EACH ROW EXECUTE FUNCTION studio.package_file_has_no_person('original_asset_id', 'processed_asset_id');
CREATE TRIGGER shared_file_has_no_person BEFORE INSERT ON studio.film_take_stills
  FOR EACH ROW EXECUTE FUNCTION studio.package_file_has_no_person('asset_id');

-- Filerna är underlag, också innan något klipp är kapat. De ligger i det privata lagret, som ingen spelare når, och är aldrig något
-- klipps film eller kortspår. Argumenten är kolumnerna med filer.
CREATE FUNCTION studio.film_take_files_apart() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  new_row CONSTANT jsonb := to_jsonb(NEW);
  files CONSTANT uuid[] := ARRAY(
    SELECT (new_row ->> k)::uuid FROM unnest(TG_ARGV) AS k WHERE new_row ->> k IS NOT NULL);
BEGIN
  IF EXISTS (SELECT FROM studio.assets a WHERE a.id = ANY (files) AND a.store <> 'blob') THEN
    RAISE EXCEPTION 'Tagningens filer ligger i det privata lagret'
      USING ERRCODE = '23514', CONSTRAINT = 'film_take_files_private';
  ELSIF EXISTS (
    SELECT FROM studio.film_clips c WHERE c.film_asset_id = ANY (files) OR c.track_asset_id = ANY (files)
  ) THEN
    RAISE EXCEPTION 'En fil kan inte vara både underlag och film' USING ERRCODE = '23514', CONSTRAINT = 'film_clip_files_apart';
  END IF;
  RETURN NEW;
END $$;
-- Namnet kommer efter file_person_follows_dealer, som har låst filerna (klass 9) och nekat en ögonblicksbild. Klippet tar samma lås,
-- så den som sparar det samtidigt syns här.
CREATE TRIGGER film_take_files_apart BEFORE INSERT ON studio.film_takes
  FOR EACH ROW EXECUTE FUNCTION studio.film_take_files_apart('original_asset_id', 'processed_asset_id');
CREATE TRIGGER film_take_files_apart BEFORE INSERT ON studio.film_take_stills
  FOR EACH ROW EXECUTE FUNCTION studio.film_take_files_apart('asset_id');

-- Samma vakt åt andra hållet. Ersätter funktionen i 060, ordagrant och med tagningarnas filer i de två sista villkoren.
CREATE OR REPLACE FUNCTION studio.film_clip_files_apart() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  shown uuid[] := array_remove(ARRAY[NEW.film_asset_id, NEW.track_asset_id], NULL);
  sources uuid[] := array_remove(ARRAY[NEW.original_asset_id, NEW.reference_asset_id, NEW.processed_asset_id], NULL);
  file_key integer;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Klippet skrivs i READ COMMITTED' USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  FOR file_key IN SELECT DISTINCT hashtext(id::text) FROM unnest(shown || sources) AS id ORDER BY 1 LOOP
    PERFORM pg_advisory_xact_lock(9, file_key);
  END LOOP;
  IF shown && sources OR EXISTS (
    SELECT FROM studio.film_clips c
    WHERE c.film_asset_id = ANY (sources) OR c.track_asset_id = ANY (sources)
      OR c.original_asset_id = ANY (shown) OR c.reference_asset_id = ANY (shown) OR c.processed_asset_id = ANY (shown)
  ) OR EXISTS (
    SELECT FROM studio.film_takes t WHERE t.original_asset_id = ANY (shown) OR t.processed_asset_id = ANY (shown)
  ) OR EXISTS (
    SELECT FROM studio.film_take_stills s WHERE s.asset_id = ANY (shown)
  ) THEN
    RAISE EXCEPTION 'En fil kan inte vara både underlag och film' USING ERRCODE = '23514', CONSTRAINT = 'film_clip_files_apart';
  END IF;
  RETURN NEW;
END $$;

-- Dealern ---------------------------------------------------------------------------------------------------------

-- När dealern får sin person. package_file_has_no_person (067) känner inte tabellerna, och vyn döljer just de filer som nekas här.
CREATE FUNCTION studio.take_files_fit_person() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (
    SELECT FROM (
      SELECT d.asset_id FROM studio.film_takes t
        CROSS JOIN LATERAL (VALUES (t.original_asset_id), (t.processed_asset_id)) AS d (asset_id)
        WHERE t.dealer_id = NEW.id
      UNION
      SELECT s.asset_id FROM studio.film_take_stills s WHERE s.dealer_id = NEW.id
    ) AS f
    JOIN studio.motion_versions v ON f.asset_id IN (v.asset_id, v.reference_asset_id)
    JOIN studio.motions m ON m.id = v.motion_id
    WHERE m.dealer_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Paketets fil hör inte till någon' USING ERRCODE = '23514', CONSTRAINT = 'file_has_one_person';
  END IF;
  RETURN NEW;
END $$;
-- Namnet kommer efter person_fits_files (062), som har låst dealern: en tagning som sparas samtidigt hinner före eller ser personen.
CREATE TRIGGER shared_take_file_has_no_person BEFORE UPDATE OF person_id ON studio.dealers
  FOR EACH ROW WHEN (NEW.person_id IS DISTINCT FROM OLD.person_id) EXECUTE FUNCTION studio.take_files_fit_person();

-- Vyn -------------------------------------------------------------------------------------------------------------

-- Ersätter vyn i 065, ordagrant och med tagningens filer och stillbilderna sist. studio.person_files läser den, så raderingen av en
-- person tar dem också.
CREATE OR REPLACE VIEW studio.dealer_files WITH (security_barrier = true) AS
SELECT f.dealer_id, f.asset_id, f.part
FROM (
  SELECT v.dealer_id, d.asset_id, d.part
  FROM studio.dealer_versions v
  CROSS JOIN LATERAL (
    VALUES ('dealer_source', v.source_asset_id), ('dealer_desktop', v.play_desktop_asset_id),
      ('dealer_mobile', v.play_mobile_asset_id)
  ) AS d (part, asset_id)
  UNION
  SELECT b.dealer_id, b.asset_id, 'bake' FROM studio.motion_bakes b
  UNION
  SELECT m.dealer_id, d.asset_id, d.part
  FROM studio.motions m
  JOIN studio.motion_versions v ON v.motion_id = m.id
  CROSS JOIN LATERAL (VALUES ('motion', v.asset_id), ('motion_reference', v.reference_asset_id)) AS d (part, asset_id)
  WHERE m.dealer_id IS NOT NULL
  UNION
  SELECT c.dealer_id, d.asset_id, d.part
  FROM studio.film_clips c
  CROSS JOIN LATERAL (
    VALUES ('film', c.film_asset_id), ('card_track', c.track_asset_id), ('film_original', c.original_asset_id),
      ('film_reference', c.reference_asset_id), ('film_processed', c.processed_asset_id)
  ) AS d (part, asset_id)
  UNION
  SELECT d.dealer_id, s.still_asset_id, 'still'
  FROM studio.scene_versions s
  CROSS JOIN LATERAL (VALUES (s.dealer_id), (s.film_dealer_id)) AS d (dealer_id)
  WHERE d.dealer_id IS NOT NULL
  UNION
  SELECT i.dealer_id, d.asset_id, d.part
  FROM studio.film_anchor_images i
  CROSS JOIN LATERAL (VALUES ('anchor_dock', i.dock_asset_id), ('anchor_image', i.image_asset_id)) AS d (part, asset_id)
  UNION
  SELECT t.dealer_id, d.asset_id, d.part
  FROM studio.film_takes t
  CROSS JOIN LATERAL (
    VALUES ('take_original', t.original_asset_id), ('take_processed', t.processed_asset_id)
  ) AS d (part, asset_id)
  UNION
  SELECT s.dealer_id, s.asset_id, 'take_still' FROM studio.film_take_stills s
) AS f
JOIN studio.assets a ON a.id = f.asset_id
WHERE a.store <> 'repo' AND a.kind NOT IN ('rigg', 'bord', 'bakgrunder')
  AND NOT EXISTS (
    SELECT FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id
    WHERE m.dealer_id IS NULL AND (v.asset_id = a.id OR v.reference_asset_id = a.id)
  );
