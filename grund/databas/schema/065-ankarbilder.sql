-- Ankarbilderna: en bild av en filmdealer i ett ankare, bredvid dockans ruta som den är gjord efter.
--
-- Filen ersätter vyn studio.dealer_files och inget annat: ingen funktion och ingen utlösare ur 062, 066 eller 067. Den behöver
-- 060 och 062, och går att köra både före och efter 064, 066 och 067: i en ny databas körs den före de två sista, i en äldre
-- efter. Därför har den egna funktioner för det som 067 vaktar i de andra tabellerna, med samma villkor och samma regelnamn.

-- Tabellen --------------------------------------------------------------------------------------------------------

-- En rad är fast utom granskningen. En ny bild är en ny rad, så ett ankare kan ha flera. Vilken som gäller avgör koden. Målet,
-- ankaret, kameran och bordsformen har samma gränser som i studio.film_clips. motion_frame är dockans ruta i rörelsen, från 0.
-- dock_asset_id är dockans ruta och image_asset_id bilden av filmdealern. Raden bär ingen fri text om någon.
CREATE TABLE studio.film_anchor_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dealer_id uuid NOT NULL,
  dealer_kind text NOT NULL DEFAULT 'film' CHECK (dealer_kind = 'film'),
  anchor text NOT NULL CHECK (char_length(anchor) BETWEEN 1 AND 40),
  anchor_version text NOT NULL CHECK (char_length(anchor_version) BETWEEN 1 AND 100),
  seat integer CHECK (seat BETWEEN 1 AND 7),
  hand integer CHECK (hand BETWEEN 1 AND 4),
  card integer CHECK (card >= 1),
  direction text CHECK (direction IN ('ut', 'in')),
  camera text NOT NULL CHECK (char_length(camera) BETWEEN 1 AND 40),
  table_shape text NOT NULL CHECK (char_length(table_shape) BETWEEN 1 AND 40),
  light text NOT NULL CHECK (char_length(light) BETWEEN 1 AND 40),
  motion_id uuid NOT NULL,
  motion_version integer NOT NULL,
  motion_frame integer NOT NULL CHECK (motion_frame >= 0),
  dock_asset_id uuid NOT NULL REFERENCES studio.assets (id),
  image_asset_id uuid NOT NULL REFERENCES studio.assets (id),
  job_id uuid NOT NULL REFERENCES studio.jobs (id),
  review text NOT NULL DEFAULT 'pending' CHECK (review IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES identity.accounts (id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT film_anchor_images_dealer FOREIGN KEY (dealer_id, dealer_kind) REFERENCES studio.dealers (id, kind),
  CONSTRAINT film_anchor_images_motion_version FOREIGN KEY (motion_id, motion_version)
    REFERENCES studio.motion_versions (motion_id, version),
  CONSTRAINT film_anchor_images_two_files CHECK (dock_asset_id <> image_asset_id),
  CONSTRAINT film_anchor_images_reviewer CHECK (
    (review = 'pending') = (reviewed_by IS NULL) AND (review = 'pending') = (reviewed_at IS NULL)
  )
);
CREATE INDEX film_anchor_images_of_dealer ON studio.film_anchor_images (dealer_id, dealer_kind);
CREATE INDEX film_anchor_images_job ON studio.film_anchor_images (job_id);

CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.film_anchor_images
  FOR EACH ROW EXECUTE FUNCTION ops.append_only('review', 'reviewed_by', 'reviewed_at');
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.film_anchor_images
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();

-- Raderna ---------------------------------------------------------------------------------------------------------

-- Samma spärrar som filmklippen (062): personen är aktiv, filerna bär dealerns person, och rörelsen är paketets eller hör till
-- en dealer med samma person.
CREATE TRIGGER only_active_person BEFORE INSERT ON studio.film_anchor_images
  FOR EACH ROW EXECUTE FUNCTION studio.only_active_person();
CREATE TRIGGER file_person_follows_dealer BEFORE INSERT ON studio.film_anchor_images
  FOR EACH ROW EXECUTE FUNCTION studio.file_person_follows_dealer('dock_asset_id', 'image_asset_id');

-- Vyn nedan väljer bort en delad fil och en fil i paketets rörelser. Pekade en rad på en sådan svarade raderingen klart med
-- filen kvar. Villkoren är desamma som i vyn: ändras det ena ändras det andra. Båda filerna ligger dessutom i det privata
-- lagret, så att ingen spelare når dem.
CREATE FUNCTION studio.anchor_image_files_are_own() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  files CONSTANT uuid[] := ARRAY[NEW.dock_asset_id, NEW.image_asset_id];
BEGIN
  IF EXISTS (
    SELECT FROM studio.assets a WHERE a.id = ANY (files) AND (a.store = 'repo' OR a.kind IN ('rigg', 'bord', 'bakgrunder'))
  ) THEN
    RAISE EXCEPTION 'En dealer pekar inte på en delad fil' USING ERRCODE = '23514', CONSTRAINT = 'dealer_file_kind';
  ELSIF EXISTS (SELECT FROM studio.dealers d WHERE d.id = NEW.dealer_id AND d.person_id IS NOT NULL) AND EXISTS (
    SELECT FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id
    WHERE m.dealer_id IS NULL AND (v.asset_id = ANY (files) OR v.reference_asset_id = ANY (files))
  ) THEN
    RAISE EXCEPTION 'Paketets fil hör inte till någon' USING ERRCODE = '23514', CONSTRAINT = 'file_has_one_person';
  ELSIF EXISTS (SELECT FROM studio.assets a WHERE a.id = ANY (files) AND a.store <> 'blob') THEN
    RAISE EXCEPTION 'Ankarbildens filer ligger i det privata lagret'
      USING ERRCODE = '23514', CONSTRAINT = 'film_anchor_images_private';
  END IF;
  RETURN NEW;
END $$;
-- Namnet kommer efter file_person_follows_dealer och only_active_person. De har då låst personen, dealern och filerna och nekat
-- en ögonblicksbild, så den som sparar paketets rörelse eller dealerns person samtidigt syns här.
CREATE TRIGGER shared_anchor_image_files BEFORE INSERT ON studio.film_anchor_images
  FOR EACH ROW EXECUTE FUNCTION studio.anchor_image_files_are_own();

-- Dealern ---------------------------------------------------------------------------------------------------------

-- När dealern får sin person. person_link_is_whole (062) och package_file_has_no_person (067) känner inte tabellen. Dealerns egna
-- ankarbilder har ingen fil ur paketets rörelser, och en ankarbild som är gjord ur dealerns rörelse hör till en dealer med samma
-- person. Prövas vid commit, som i 062, så att flera dealrar kan få sin person i valfri ordning. Dealern är låst av
-- person_fits_files (062), så en rad som sparas samtidigt hinner före eller ser personen.
CREATE FUNCTION studio.anchor_images_fit_person() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (
    SELECT FROM studio.film_anchor_images i
    JOIN studio.motion_versions v
      ON v.asset_id IN (i.dock_asset_id, i.image_asset_id) OR v.reference_asset_id IN (i.dock_asset_id, i.image_asset_id)
    JOIN studio.motions m ON m.id = v.motion_id
    WHERE i.dealer_id = NEW.id AND m.dealer_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Paketets fil hör inte till någon' USING ERRCODE = '23514', CONSTRAINT = 'file_has_one_person';
  ELSIF EXISTS (
    SELECT FROM studio.motions m
    JOIN studio.film_anchor_images i ON i.motion_id = m.id
    JOIN studio.dealers d ON d.id = i.dealer_id
    WHERE m.dealer_id = NEW.id AND d.person_id IS DISTINCT FROM NEW.person_id
  ) THEN
    RAISE EXCEPTION 'Dealerns rörelse används av en dealer utan samma person'
      USING ERRCODE = '23514', CONSTRAINT = 'motion_copy_follows_dealer';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER anchor_images_fit_person AFTER UPDATE OF person_id ON studio.dealers DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.person_id IS DISTINCT FROM OLD.person_id) EXECUTE FUNCTION studio.anchor_images_fit_person();

-- Vyn -------------------------------------------------------------------------------------------------------------

-- Ersätter vyn i 062, ordagrant och med ankarbildernas två filer till. studio.person_files läser den, så raderingen av en person
-- tar dem också.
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
) AS f
JOIN studio.assets a ON a.id = f.asset_id
WHERE a.store <> 'repo' AND a.kind NOT IN ('rigg', 'bord', 'bakgrunder')
  AND NOT EXISTS (
    SELECT FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id
    WHERE m.dealer_id IS NULL AND (v.asset_id = a.id OR v.reference_asset_id = a.id)
  );
