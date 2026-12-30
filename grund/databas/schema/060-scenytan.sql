-- Scenytan: filmdealern, sko, slask och stol, bakgrundens slag, klippens fält och tre slags scener.
--
-- Gamla rader följer med genom ALTER TABLE, som inte väcker någon trigger. Därför stängs ingen spärr av. Ett förval som
-- bara finns för dem tas bort igen, så att en ny rad alltid säger sitt eget värde.
--
-- Målet är plats 1 till 7, hand 1 till 4, kort från 1 och riktning (ut eller in). Utan plats gäller klippet dealern eller
-- hela bordet. Vilket mål en handling ska ha, och vilket stadium den hör till, står i spelets kontrakt och aldrig här.

-- Dealern --------------------------------------------------------------------------------------------------------

-- En dealer är en docka eller en film. Slaget är fast: ingen tjänst får ändra det, och nycklarna nedan pekar på det.
ALTER TABLE studio.dealers
  ADD COLUMN kind text NOT NULL DEFAULT 'docka' CHECK (kind IN ('docka', 'film')),
  ADD CONSTRAINT dealers_id_kind UNIQUE (id, kind);

-- dealer_kind är alltid docka, så att nyckeln nekar en filmdealer. Bakningen och scenen pekar på dockans version, och kan
-- därför inte heller få en. Filmens tabeller har samma nyckel åt andra hållet.
ALTER TABLE studio.dealer_versions
  ADD COLUMN dealer_kind text NOT NULL DEFAULT 'docka' CHECK (dealer_kind = 'docka'),
  ADD CONSTRAINT dealer_versions_dealer FOREIGN KEY (dealer_id, dealer_kind) REFERENCES studio.dealers (id, kind);

-- Bord och tillbehör ----------------------------------------------------------------------------------------------

-- felt är filtens färg, print tryckets och surface träets. Färgerna prövas av formatet i innehall/bord och inte här,
-- eftersom äldre bord har andra värden. asset_id är bordets 3D-fil. Utan den ritas bordet av koden.
ALTER TABLE studio.table_designs
  ADD COLUMN asset_id uuid REFERENCES studio.assets (id),
  ADD COLUMN print text NOT NULL DEFAULT '#ffffff' CHECK (char_length(print) BETWEEN 1 AND 80),
  DROP COLUMN shoe,
  DROP COLUMN drawer;
ALTER TABLE studio.table_designs ALTER COLUMN print DROP DEFAULT;

-- Skon, slasken och stolen väljs var för sig. cameras är de kameror som tillbehöret är gjort för.
CREATE TABLE studio.table_props (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('sko', 'slask', 'stol')),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  table_shape text NOT NULL CHECK (char_length(table_shape) BETWEEN 1 AND 40),
  cameras text[] NOT NULL CHECK (
    cardinality(cameras) BETWEEN 1 AND 12 AND array_position(cameras, NULL) IS NULL AND '' <> ALL (cameras)
  ),
  -- Utan fil ritas tillbehöret av koden.
  asset_id uuid REFERENCES studio.assets (id),
  replaces_id uuid REFERENCES studio.table_props (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT table_props_id_kind UNIQUE (id, kind)
);

-- Bakgrunden ------------------------------------------------------------------------------------------------------

-- Fälten är desamma som i innehall/bakgrunder/format.ts, och gränserna som i kontroll.ts där. En gammal rad är en bild
-- runt hela scenen (rum), rakt fram, skarp och med sitt eget ljus. Ett tomt ljus blir NULL: studions vanliga ljus.
ALTER TABLE studio.backgrounds
  ADD COLUMN kind text NOT NULL DEFAULT 'rum' CHECK (kind IN ('farg', 'studio', 'rum', 'platt')),
  ADD COLUMN colour text CHECK (colour ~* '^#[0-9a-f]{6}$'),
  ADD COLUMN mobile_asset_id uuid REFERENCES studio.assets (id),
  ADD COLUMN rotation real DEFAULT 0 CHECK (rotation BETWEEN -180 AND 180),
  ADD COLUMN mirrored boolean DEFAULT false,
  ADD COLUMN blur real DEFAULT 0 CHECK (blur BETWEEN 0 AND 30),
  ADD COLUMN brightness real DEFAULT 1 CHECK (brightness BETWEEN 0.05 AND 4),
  ALTER COLUMN asset_id DROP NOT NULL,
  ALTER COLUMN licence DROP NOT NULL,
  ALTER COLUMN source DROP NOT NULL,
  ALTER COLUMN light DROP NOT NULL,
  ALTER COLUMN light TYPE jsonb USING NULLIF(light, '{}'::jsonb),
  ALTER COLUMN horizon TYPE real USING COALESCE(horizon, 0);
ALTER TABLE studio.backgrounds
  ALTER COLUMN kind DROP DEFAULT,
  ALTER COLUMN rotation DROP DEFAULT,
  ALTER COLUMN mirrored DROP DEFAULT,
  ALTER COLUMN blur DROP DEFAULT,
  ALTER COLUMN brightness DROP DEFAULT,
  ADD CONSTRAINT backgrounds_horizon_check CHECK (horizon BETWEEN -45 AND 45),
  ADD CONSTRAINT backgrounds_light_not_empty CHECK (light <> '{}'::jsonb),
  -- Ett slag i taget: vad som måste finnas och vad som ska vara tomt.
  ADD CONSTRAINT backgrounds_farg CHECK (
    kind <> 'farg' OR colour IS NOT NULL AND num_nonnulls(
      asset_id, mobile_asset_id, licence, source, light, horizon, rotation, mirrored, blur, brightness) = 0
  ),
  ADD CONSTRAINT backgrounds_studio CHECK (
    kind <> 'studio' OR num_nonnulls(
      colour, asset_id, mobile_asset_id, licence, source, light, horizon, rotation, mirrored, blur, brightness) = 0
  ),
  ADD CONSTRAINT backgrounds_rum CHECK (
    kind <> 'rum' OR colour IS NULL
      AND num_nulls(asset_id, licence, source, horizon, rotation, mirrored, blur, brightness) = 0
  ),
  ADD CONSTRAINT backgrounds_platt CHECK (
    kind <> 'platt' OR num_nonnulls(colour, rotation, mirrored) = 0
      AND num_nulls(asset_id, licence, source, horizon, blur, brightness) = 0
  );

-- Rörelserna och schemat ------------------------------------------------------------------------------------------

ALTER TABLE studio.motions
  ADD COLUMN seat integer CHECK (seat BETWEEN 1 AND 7),
  ADD COLUMN hand integer CHECK (hand BETWEEN 1 AND 4),
  ADD COLUMN card integer CHECK (card >= 1),
  ADD COLUMN direction text CHECK (direction IN ('ut', 'in'));

-- derived_* är gjord ur: källans version och sättet. Tomt betyder inspelat. handover_frame är handbytets ruta, räknad
-- från 0. Där börjar en hel giv efter ett överlapp.
ALTER TABLE studio.motion_versions
  ADD COLUMN derived_motion_id uuid,
  ADD COLUMN derived_motion_version integer,
  ADD COLUMN derived_by text CHECK (derived_by IN ('flyttat-kort', 'baklanges')),
  ADD COLUMN handover_frame integer,
  ADD CONSTRAINT motion_versions_derived FOREIGN KEY (derived_motion_id, derived_motion_version)
    REFERENCES studio.motion_versions (motion_id, version),
  ADD CONSTRAINT motion_versions_derived_whole CHECK (
    num_nulls(derived_motion_id, derived_motion_version, derived_by) IN (0, 3)
  ),
  ADD CONSTRAINT motion_versions_not_from_itself CHECK (
    (derived_motion_id, derived_motion_version) IS DISTINCT FROM (motion_id, version)
  ),
  ADD CONSTRAINT motion_versions_handover_inside CHECK (handover_frame >= 0 AND handover_frame < frames);

-- choice: förvalet spelas, en variant slumpas in ibland (frequency) och en bortvald rad spelas aldrig. steerable är om
-- en regissör utifrån får välja raden. suffix är variantens slutord i den läsbara raden, till exempel tappa-kort.
ALTER TABLE studio.motion_schedule_items
  ADD COLUMN seat integer CHECK (seat BETWEEN 1 AND 7),
  ADD COLUMN hand integer CHECK (hand BETWEEN 1 AND 4),
  ADD COLUMN card integer CHECK (card >= 1),
  ADD COLUMN direction text CHECK (direction IN ('ut', 'in')),
  ADD COLUMN choice text NOT NULL DEFAULT 'forval' CHECK (choice IN ('forval', 'variant', 'bortvald')),
  ADD COLUMN frequency text CHECK (frequency IN ('sallan', 'ibland', 'ofta')),
  ADD COLUMN description text CHECK (char_length(description) BETWEEN 1 AND 500),
  ADD COLUMN mood text CHECK (char_length(mood) BETWEEN 1 AND 40),
  ADD COLUMN steerable boolean NOT NULL DEFAULT false,
  ADD COLUMN suffix text CHECK (suffix ~ '^[a-z0-9-]{1,40}$'),
  ADD CONSTRAINT motion_schedule_items_only_variant CHECK (choice = 'variant' OR num_nonnulls(frequency, suffix) = 0);

-- Filmen ----------------------------------------------------------------------------------------------------------

-- En version av en filmdealer: bordsformen, kameran och schemat som klippen är gjorda för. dealer_kind är alltid film, så
-- att nyckeln nekar en docka. Täckningen räknas ur klippen och sparas inte.
CREATE TABLE studio.film_dealer_versions (
  dealer_id uuid NOT NULL,
  dealer_kind text NOT NULL DEFAULT 'film' CHECK (dealer_kind = 'film'),
  version integer NOT NULL CHECK (version >= 1),
  table_shape text NOT NULL CHECK (char_length(table_shape) BETWEEN 1 AND 40),
  camera text NOT NULL CHECK (char_length(camera) BETWEEN 1 AND 40),
  schedule_id uuid NOT NULL,
  schedule_version integer NOT NULL,
  review text NOT NULL DEFAULT 'pending' CHECK (review IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES identity.accounts (id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dealer_id, version),
  -- En filmscen pekar på samma schema som sin filmdealers version, genom den här nyckeln.
  CONSTRAINT film_dealer_versions_schedule_key UNIQUE (dealer_id, version, schedule_id, schedule_version),
  CONSTRAINT film_dealer_versions_dealer FOREIGN KEY (dealer_id, dealer_kind) REFERENCES studio.dealers (id, kind),
  CONSTRAINT film_dealer_versions_schedule FOREIGN KEY (schedule_id, schedule_version)
    REFERENCES studio.motion_schedules (id, version),
  CONSTRAINT film_dealer_versions_reviewer CHECK (
    (review = 'pending') = (reviewed_by IS NULL) AND (review = 'pending') = (reviewed_at IS NULL)
  )
);

-- Ett klipp. Rutor räknas från 0. Ursprunget står i tre led: reference_asset_id är referensmaterialet, processed_asset_id
-- bearbetningen (dockans film) och film_asset_id resultatet, som är den enda film en spelare får se. original_asset_id är
-- tagningen som klippet är kapat ur, och first_frame och last_frame är klippets rutor i den. En fil som står i något av de
-- tre underlagen visas aldrig, och film_clip_files_apart nekar att en fil är både underlag och film. Ett klipp som är
-- gjort ur ett annat pekar därför på det med derived_clip_id. Behövs filmen som underlag läggs den in som en egen fil.
-- track_asset_id är kortspåret: dragets nummer och kortets fyra hörn i varje ruta. Vilket kort som dras står varken där
-- eller här. Beställningens nummer kommer i etapp 6.
CREATE TABLE studio.film_clips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dealer_id uuid NOT NULL,
  dealer_kind text NOT NULL DEFAULT 'film' CHECK (dealer_kind = 'film'),
  action text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 80),
  seat integer CHECK (seat BETWEEN 1 AND 7),
  hand integer CHECK (hand BETWEEN 1 AND 4),
  card integer CHECK (card >= 1),
  direction text CHECK (direction IN ('ut', 'in')),
  start_anchor text NOT NULL CHECK (char_length(start_anchor) BETWEEN 1 AND 40),
  start_anchor_version text NOT NULL CHECK (char_length(start_anchor_version) BETWEEN 1 AND 100),
  end_anchor text NOT NULL CHECK (char_length(end_anchor) BETWEEN 1 AND 40),
  end_anchor_version text NOT NULL CHECK (char_length(end_anchor_version) BETWEEN 1 AND 100),
  original_asset_id uuid REFERENCES studio.assets (id),
  first_frame integer,
  last_frame integer,
  -- Rörelsen som filmen följer, och dockans rutor i den.
  motion_id uuid,
  motion_version integer,
  motion_first_frame integer,
  motion_last_frame integer,
  handover_frame integer,
  method text NOT NULL CHECK (method IN ('docka-filmad', 'genererad-dockfilm', 'genererad-ankarbild', 'filmad-person')),
  quality text CHECK (quality IN ('prov', 'slutlig')),
  derived_clip_id uuid,
  derived_by text CHECK (derived_by IN ('flyttat-kort', 'baklanges')),
  -- Rutan där kortet lämnar handen.
  release_frame integer,
  track_asset_id uuid REFERENCES studio.assets (id),
  frames integer NOT NULL CHECK (frames > 0),
  fps integer NOT NULL CHECK (fps > 0),
  camera text NOT NULL CHECK (char_length(camera) BETWEEN 1 AND 40),
  table_shape text NOT NULL CHECK (char_length(table_shape) BETWEEN 1 AND 40),
  -- Utsnittet ur kamerans bild, sättet för genomskinlighet och generationen. Formatet står i innehall/filmklipp.
  crop jsonb NOT NULL CHECK (jsonb_typeof(crop) = 'object'),
  transparency text NOT NULL CHECK (char_length(transparency) BETWEEN 1 AND 40),
  generation text NOT NULL CHECK (char_length(generation) BETWEEN 1 AND 40),
  reference_asset_id uuid REFERENCES studio.assets (id),
  processed_asset_id uuid REFERENCES studio.assets (id),
  film_asset_id uuid NOT NULL REFERENCES studio.assets (id),
  rights text NOT NULL DEFAULT 'unclear' CHECK (rights IN ('unclear', 'cleared', 'blocked')),
  remarks text CHECK (char_length(remarks) <= 2000),
  review text NOT NULL DEFAULT 'pending' CHECK (review IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES identity.accounts (id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Klippet hör till en enda dealer, genom den här nyckeln.
  CONSTRAINT film_clips_id_dealer UNIQUE (id, dealer_id),
  CONSTRAINT film_clips_dealer FOREIGN KEY (dealer_id, dealer_kind) REFERENCES studio.dealers (id, kind),
  -- Ett klipp görs bara ur ett annat klipp med samma dealer.
  CONSTRAINT film_clips_derived FOREIGN KEY (derived_clip_id, dealer_id) REFERENCES studio.film_clips (id, dealer_id),
  CONSTRAINT film_clips_motion_version FOREIGN KEY (motion_id, motion_version)
    REFERENCES studio.motion_versions (motion_id, version),
  CONSTRAINT film_clips_take_frames CHECK (
    num_nulls(first_frame, last_frame) IN (0, 2) AND first_frame >= 0 AND last_frame >= first_frame
  ),
  CONSTRAINT film_clips_motion_frames CHECK (
    num_nulls(motion_id, motion_version, motion_first_frame, motion_last_frame) IN (0, 4)
      AND motion_first_frame >= 0 AND motion_last_frame >= motion_first_frame
  ),
  CONSTRAINT film_clips_frames_inside CHECK (
    handover_frame >= 0 AND handover_frame < frames AND release_frame >= 0 AND release_frame < frames
  ),
  -- Bara de genererade metoderna har mer än en kvalitet.
  CONSTRAINT film_clips_quality_of_method CHECK (
    (method IN ('genererad-dockfilm', 'genererad-ankarbild')) = (quality IS NOT NULL)
  ),
  CONSTRAINT film_clips_derived_whole CHECK (num_nulls(derived_clip_id, derived_by) IN (0, 2)),
  CONSTRAINT film_clips_not_from_itself CHECK (derived_clip_id <> id),
  CONSTRAINT film_clips_reviewer CHECK (
    (review = 'pending') = (reviewed_by IS NULL) AND (review = 'pending') = (reviewed_at IS NULL)
  )
);
CREATE INDEX film_clips_of_dealer ON studio.film_clips (dealer_id, dealer_kind);

-- Klippen som en version består av. Fälten från choice till suffix betyder detsamma som i schemats rader. Bara klipp som är
-- calm spelas medan en spelare väljer.
CREATE TABLE studio.film_dealer_clips (
  dealer_id uuid NOT NULL,
  dealer_version integer NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  clip_id uuid NOT NULL,
  choice text NOT NULL DEFAULT 'forval' CHECK (choice IN ('forval', 'variant', 'bortvald')),
  frequency text CHECK (frequency IN ('sallan', 'ibland', 'ofta')),
  description text CHECK (char_length(description) BETWEEN 1 AND 500),
  mood text CHECK (char_length(mood) BETWEEN 1 AND 40),
  steerable boolean NOT NULL DEFAULT false,
  calm boolean NOT NULL DEFAULT false,
  suffix text CHECK (suffix ~ '^[a-z0-9-]{1,40}$'),
  PRIMARY KEY (dealer_id, dealer_version, position),
  CONSTRAINT film_dealer_clips_once UNIQUE (dealer_id, dealer_version, clip_id),
  CONSTRAINT film_dealer_clips_version FOREIGN KEY (dealer_id, dealer_version)
    REFERENCES studio.film_dealer_versions (dealer_id, version),
  CONSTRAINT film_dealer_clips_clip FOREIGN KEY (clip_id, dealer_id) REFERENCES studio.film_clips (id, dealer_id),
  CONSTRAINT film_dealer_clips_only_variant CHECK (choice = 'variant' OR num_nonnulls(frequency, suffix) = 0)
);

-- Versionen har en kamera och en bordsform, och alla dess klipp är gjorda för dem. Spärren körs efter nycklarna, så att
-- klippet och versionen finns. Ingen av raderna kan ändras efteråt.
CREATE FUNCTION studio.film_clip_fits_version() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (
    SELECT FROM studio.film_dealer_versions v, studio.film_clips c
    WHERE v.dealer_id = NEW.dealer_id AND v.version = NEW.dealer_version AND c.id = NEW.clip_id
      AND (c.camera <> v.camera OR c.table_shape <> v.table_shape)
  ) THEN
    RAISE EXCEPTION 'Klippet är gjort för en annan kamera eller bordsform'
      USING ERRCODE = '23514', CONSTRAINT = 'film_clip_fits_version';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER film_clip_fits_version AFTER INSERT ON studio.film_dealer_clips
  FOR EACH ROW EXECUTE FUNCTION studio.film_clip_fits_version();

-- En fil som är underlag till ett klipp visas aldrig. Vore den också ett klipps film eller kortspår skulle det nya klippet
-- släcka filmen i scener som redan är låsta. Låset i klass 9 är per fil och tas i nummerordning (klass 8 är kontots): två
-- som lägger in samma fil väntar på varandra, och den andra ser den förstas rad. Därför nekas också en ögonblicksbild.
CREATE FUNCTION studio.film_clip_files_apart() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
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
  ) THEN
    RAISE EXCEPTION 'En fil kan inte vara både underlag och film' USING ERRCODE = '23514', CONSTRAINT = 'film_clip_files_apart';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER film_clip_files_apart BEFORE INSERT ON studio.film_clips
  FOR EACH ROW EXECUTE FUNCTION studio.film_clip_files_apart();

-- Scenen ----------------------------------------------------------------------------------------------------------

-- En scen har exakt ett dealerslag. En docka har docka, bakning och schema. En film har filmdealer och samma schema som
-- filmdealerns version. En stillbild har inget av det. Stolen och stillbilden får saknas i alla tre.
-- shoe_kind och discard_kind är alltid sko och slask, så att nycklarna nekar ett tillbehör av fel slag. Äldre scener saknar
-- sko och slask.
ALTER TABLE studio.scene_versions
  ADD COLUMN dealer_kind text NOT NULL DEFAULT 'docka' CHECK (dealer_kind IN ('docka', 'film', 'stillbild')),
  ADD COLUMN film_dealer_id uuid,
  ADD COLUMN film_dealer_version integer,
  ADD COLUMN shoe_id uuid,
  ADD COLUMN shoe_kind text NOT NULL DEFAULT 'sko' CHECK (shoe_kind = 'sko'),
  ADD COLUMN discard_id uuid,
  ADD COLUMN discard_kind text NOT NULL DEFAULT 'slask' CHECK (discard_kind = 'slask'),
  ALTER COLUMN dealer_id DROP NOT NULL,
  ALTER COLUMN dealer_version DROP NOT NULL,
  ALTER COLUMN bake_version DROP NOT NULL,
  ALTER COLUMN schedule_id DROP NOT NULL,
  ALTER COLUMN schedule_version DROP NOT NULL,
  ALTER COLUMN chair_asset_id DROP NOT NULL,
  ALTER COLUMN still_asset_id DROP NOT NULL,
  ADD CONSTRAINT scene_versions_one_dealer CHECK (
    num_nulls(dealer_id, dealer_version, bake_version) = CASE dealer_kind WHEN 'docka' THEN 0 ELSE 3 END
    AND num_nulls(film_dealer_id, film_dealer_version) = CASE dealer_kind WHEN 'film' THEN 0 ELSE 2 END
    AND num_nulls(schedule_id, schedule_version) = CASE dealer_kind WHEN 'stillbild' THEN 2 ELSE 0 END
  ),
  ADD CONSTRAINT scene_versions_film_dealer FOREIGN KEY (film_dealer_id, film_dealer_version, schedule_id, schedule_version)
    REFERENCES studio.film_dealer_versions (dealer_id, version, schedule_id, schedule_version),
  ADD CONSTRAINT scene_versions_shoe FOREIGN KEY (shoe_id, shoe_kind) REFERENCES studio.table_props (id, kind),
  ADD CONSTRAINT scene_versions_discard FOREIGN KEY (discard_id, discard_kind) REFERENCES studio.table_props (id, kind);
CREATE INDEX scene_versions_film_version
  ON studio.scene_versions (film_dealer_id, film_dealer_version, schedule_id, schedule_version);

-- Det låsta -------------------------------------------------------------------------------------------------------

-- Samma lås som i 003, för klippen i en filmdealers version: klass 7. Ett nytt klipp eller en ny variant skrivs som en ny
-- version av filmdealern och en ny scenversion. Varför en ögonblicksbild nekas står i 003.
CREATE FUNCTION studio.scene_locks_film() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Raden skrivs i READ COMMITTED' USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  PERFORM pg_advisory_xact_lock_shared(7, hashtext(NEW.dealer_id::text || ':' || NEW.dealer_version::text));
  IF EXISTS (
    SELECT FROM studio.scene_versions s
    WHERE s.film_dealer_id = NEW.dealer_id AND s.film_dealer_version = NEW.dealer_version
  ) THEN
    RAISE EXCEPTION 'En låst scen pekar på filmdealerns version' USING ERRCODE = '23514', CONSTRAINT = 'scene_locks_film';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scene_locks_film BEFORE INSERT ON studio.film_dealer_clips
  FOR EACH ROW EXECUTE FUNCTION studio.scene_locks_film();

-- Ersätter funktionen i 003: låsen tas i ordningen 5, 6, 7 och bara för det som scenen har. En transaktion skriver i samma
-- ordning: schemats rader, bakningar, filmklippen, filmdealerns rader, sist scenversionen. Bara en docka kräver en
-- bakning. Att fälten stämmer med slaget prövar scene_versions_one_dealer, efter den här.
CREATE OR REPLACE FUNCTION studio.scene_bake_exists() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Scenversionen skrivs i READ COMMITTED'
      USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  IF num_nulls(NEW.schedule_id, NEW.schedule_version) = 0 THEN
    PERFORM pg_advisory_xact_lock(5, hashtext(NEW.schedule_id::text || ':' || NEW.schedule_version::text));
  END IF;
  IF num_nulls(NEW.dealer_id, NEW.dealer_version, NEW.bake_version) = 0 THEN
    PERFORM pg_advisory_xact_lock(
      6, hashtext(NEW.dealer_id::text || ':' || NEW.dealer_version::text || ':' || NEW.bake_version::text));
  END IF;
  IF num_nulls(NEW.film_dealer_id, NEW.film_dealer_version) = 0 THEN
    PERFORM pg_advisory_xact_lock(7, hashtext(NEW.film_dealer_id::text || ':' || NEW.film_dealer_version::text));
  END IF;
  IF NEW.dealer_kind = 'docka' AND NOT EXISTS (
    SELECT FROM studio.motion_bakes b
    WHERE b.dealer_id = NEW.dealer_id AND b.dealer_version = NEW.dealer_version AND b.bake_version = NEW.bake_version
  ) THEN
    RAISE EXCEPTION 'Dockversionen har ingen sådan bakning' USING ERRCODE = '23514', CONSTRAINT = 'scene_bake_exists';
  END IF;
  RETURN NEW;
END $$;

-- Fasta tabeller --------------------------------------------------------------------------------------------------

CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.table_props
  FOR EACH ROW EXECUTE FUNCTION ops.append_only();
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.table_props
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.film_dealer_clips
  FOR EACH ROW EXECUTE FUNCTION ops.append_only();
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.film_dealer_clips
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();
-- Rättigheten, anmärkningen och granskningen skrivs efteråt.
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.film_dealer_versions
  FOR EACH ROW EXECUTE FUNCTION ops.append_only('review', 'reviewed_by', 'reviewed_at');
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.film_dealer_versions
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.film_clips
  FOR EACH ROW EXECUTE FUNCTION ops.append_only('rights', 'remarks', 'review', 'reviewed_by', 'reviewed_at');
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.film_clips
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();

-- Vyn över filerna i låsta scener ---------------------------------------------------------------------------------

-- Ersätter baslinjens vy, med samma regler: varje del visar bara sitt eget slag, och underlaget visas aldrig. Nya delar är
-- telefonens bakgrund, bordets 3D-fil, skon, slasken, filmen och kortspåret. film_clip_id säger vilket klipp en film och
-- ett kortspår hör till. Det som är bortvalt visas inte, varken en rörelse eller ett klipp.
CREATE OR REPLACE VIEW studio.scene_files WITH (security_barrier = true) AS
SELECT f.scene_id, f.scene_version, f.part, f.motion_id, f.motion_version,
  a.id AS asset_id, a.kind, a.store, a.path, a.sha256, a.bytes, a.content_type, f.film_clip_id
FROM (
  SELECT s.scene_id, s.version AS scene_version, d.part, NULL::uuid AS motion_id, NULL::integer AS motion_version, d.asset_id,
    NULL::uuid AS film_clip_id
  FROM studio.scene_versions s
  JOIN studio.dealer_versions v ON v.dealer_id = s.dealer_id AND v.version = s.dealer_version
  CROSS JOIN LATERAL (
    VALUES ('dealer_desktop', v.play_desktop_asset_id), ('dealer_mobile', v.play_mobile_asset_id)
  ) AS d (part, asset_id)
  UNION ALL
  SELECT s.scene_id, s.version, d.part, NULL, NULL, d.asset_id, NULL
  FROM studio.scene_versions s
  JOIN studio.backgrounds b ON b.id = s.background_id
  JOIN studio.table_designs t ON t.id = s.table_design_id
  LEFT JOIN studio.table_props shoe ON shoe.id = s.shoe_id
  LEFT JOIN studio.table_props discard ON discard.id = s.discard_id
  CROSS JOIN LATERAL (
    VALUES ('background', b.asset_id), ('background_mobile', b.mobile_asset_id), ('table', t.asset_id),
      ('shoe', shoe.asset_id), ('discard', discard.asset_id), ('chair', s.chair_asset_id), ('still', s.still_asset_id)
  ) AS d (part, asset_id)
  UNION ALL
  SELECT s.scene_id, s.version, 'motion', b.motion_id, b.motion_version, b.asset_id, NULL
  FROM studio.scene_versions s
  JOIN studio.motion_bakes b
    ON b.dealer_id = s.dealer_id AND b.dealer_version = s.dealer_version AND b.bake_version = s.bake_version
  WHERE EXISTS (
    SELECT FROM studio.motion_schedule_items i
    WHERE i.schedule_id = s.schedule_id AND i.schedule_version = s.schedule_version
      AND i.motion_id = b.motion_id AND i.motion_version = b.motion_version AND i.choice <> 'bortvald'
  )
  UNION ALL
  SELECT s.scene_id, s.version, d.part, NULL, NULL, d.asset_id, c.id
  FROM studio.scene_versions s
  JOIN studio.film_dealer_clips k
    ON k.dealer_id = s.film_dealer_id AND k.dealer_version = s.film_dealer_version AND k.choice <> 'bortvald'
  JOIN studio.film_clips c ON c.id = k.clip_id
  CROSS JOIN LATERAL (VALUES ('film', c.film_asset_id), ('card_track', c.track_asset_id)) AS d (part, asset_id)
) AS f
JOIN studio.assets a ON a.id = f.asset_id
WHERE a.delete_requested_at IS NULL
  AND a.kind = CASE f.part
    WHEN 'dealer_desktop' THEN 'dockor' WHEN 'dealer_mobile' THEN 'dockor' WHEN 'motion' THEN 'rorelser'
    WHEN 'background' THEN 'bakgrunder' WHEN 'background_mobile' THEN 'bakgrunder'
    WHEN 'table' THEN 'bord' WHEN 'shoe' THEN 'bord' WHEN 'discard' THEN 'bord' WHEN 'chair' THEN 'bord'
    WHEN 'still' THEN 'scener' WHEN 'film' THEN 'filmklipp' WHEN 'card_track' THEN 'filmklipp'
  END
  AND NOT EXISTS (SELECT FROM studio.person_inputs u WHERE u.asset_id = a.id)
  AND NOT EXISTS (SELECT FROM studio.person_consents u WHERE u.document_asset_id = a.id)
  AND NOT EXISTS (SELECT FROM studio.dealer_versions u WHERE u.source_asset_id = a.id)
  AND NOT EXISTS (SELECT FROM studio.motion_versions u WHERE u.asset_id = a.id)
  AND NOT EXISTS (SELECT FROM studio.motion_versions u WHERE u.reference_asset_id = a.id)
  AND NOT EXISTS (SELECT FROM studio.film_clips u WHERE u.original_asset_id = a.id)
  AND NOT EXISTS (SELECT FROM studio.film_clips u WHERE u.reference_asset_id = a.id)
  AND NOT EXISTS (SELECT FROM studio.film_clips u WHERE u.processed_asset_id = a.id);
