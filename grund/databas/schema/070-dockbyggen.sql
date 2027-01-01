-- Dockbyggena: ett bygge av en docka, och filerna som hör till det: ytan, vyerna, mätningen och mellanstegen.
--
-- Filen ersätter vyn studio.dealer_files (069), och inget annat. studio.erase_person (068) är orörd: raderna bär ingen fri text,
-- och filerna tas genom vyn. En fil med lägre nummer som kommer in senare får inte ersätta vyn: i en ny databas körs den före.
-- Filen ändrar ingen rad som finns.

-- Tabellerna ------------------------------------------------------------------------------------------------------

-- source säger vad dockan byggs av: surface är en färdig yta, inputs är personens bilder och film. Raden är fast utom closed_at.
CREATE TABLE studio.doll_builds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dealer_id uuid NOT NULL,
  dealer_kind text NOT NULL DEFAULT 'docka' CHECK (dealer_kind = 'docka'),
  -- Dealerns person när bygget startade. Tomt om den saknades, också när dealern får sin person senare.
  person_id uuid REFERENCES studio.persons (id),
  source text NOT NULL CHECK (source IN ('surface', 'inputs')),
  rig_id uuid NOT NULL REFERENCES studio.rigs (id),
  hand_profile text NOT NULL CHECK (hand_profile ~ '^[a-z][a-z0-9-]{0,39}$'),
  created_by uuid NOT NULL REFERENCES identity.accounts (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  -- Filerna pekar på bygget med dess dealer, genom den här nyckeln.
  CONSTRAINT doll_builds_id_dealer UNIQUE (id, dealer_id),
  CONSTRAINT doll_builds_dealer FOREIGN KEY (dealer_id, dealer_kind) REFERENCES studio.dealers (id, kind),
  CONSTRAINT doll_builds_inputs_has_person CHECK (source <> 'inputs' OR person_id IS NOT NULL)
);
-- Ett öppet bygge per dealer. Två som startar samtidigt har ingen rad att låsa, så indexet nekar den andra.
CREATE UNIQUE INDEX doll_builds_one_open ON studio.doll_builds (dealer_id) WHERE closed_at IS NULL;
CREATE INDEX doll_builds_of_dealer ON studio.doll_builds (dealer_id, dealer_kind);
CREATE INDEX doll_builds_person ON studio.doll_builds (person_id);

-- En fil kan visa ett ansikte. dealer_id står också här, eftersom spärrarna läser dealern ur raden. kind och view är koder, och
-- listan över dem står i innehall/dockor/byggformat.ts. Raden är fast utom valet. En fil till ett stängt bygge går in: den kan
-- vara betald, och utan rad hittar raderingen den inte.
CREATE TABLE studio.doll_build_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  build_id uuid NOT NULL,
  dealer_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind ~ '^[a-z][a-z0-9-]{0,39}$'),
  view text CHECK (view ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  asset_id uuid NOT NULL REFERENCES studio.assets (id),
  -- Tomt för en uppladdad fil.
  job_id uuid REFERENCES studio.jobs (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  chosen_at timestamptz,
  chosen_by uuid REFERENCES identity.accounts (id),
  CONSTRAINT doll_build_files_build FOREIGN KEY (build_id, dealer_id) REFERENCES studio.doll_builds (id, dealer_id),
  -- Ett jobb som körs om ger ingen andra rad.
  CONSTRAINT doll_build_files_one_row UNIQUE (build_id, asset_id),
  CONSTRAINT doll_build_files_chosen_whole CHECK (num_nulls(chosen_at, chosen_by) IN (0, 2))
);
-- Ett val per slag och vy. En tom vy är lika med en annan tom vy.
CREATE UNIQUE INDEX doll_build_files_one_chosen ON studio.doll_build_files (build_id, kind, view) NULLS NOT DISTINCT
  WHERE chosen_at IS NOT NULL;
CREATE INDEX doll_build_files_job ON studio.doll_build_files (job_id);

CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.doll_builds
  FOR EACH ROW EXECUTE FUNCTION ops.append_only('closed_at');
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.doll_builds
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();
CREATE TRIGGER doll_build_close_is_final BEFORE UPDATE ON studio.doll_builds
  FOR EACH ROW EXECUTE FUNCTION ops.set_once('closed_at');
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.doll_build_files
  FOR EACH ROW EXECUTE FUNCTION ops.append_only('chosen_at', 'chosen_by');
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.doll_build_files
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();

-- Raderna ---------------------------------------------------------------------------------------------------------

-- Samma spärrar som tagningarna (069): personen är aktiv, filerna bär dealerns person, och ingen av dem är delad.
CREATE TRIGGER only_active_person BEFORE INSERT ON studio.doll_builds
  FOR EACH ROW EXECUTE FUNCTION studio.only_active_person();
CREATE TRIGGER only_active_person BEFORE INSERT ON studio.doll_build_files
  FOR EACH ROW EXECUTE FUNCTION studio.only_active_person();
CREATE TRIGGER file_person_follows_dealer BEFORE INSERT ON studio.doll_build_files
  FOR EACH ROW EXECUTE FUNCTION studio.file_person_follows_dealer('asset_id');
CREATE TRIGGER dealer_file_kind BEFORE INSERT ON studio.doll_build_files
  FOR EACH ROW EXECUTE FUNCTION studio.dealer_file_kind('asset_id');
CREATE TRIGGER shared_file_has_no_person BEFORE INSERT ON studio.doll_build_files
  FOR EACH ROW EXECUTE FUNCTION studio.package_file_has_no_person('asset_id');

-- Bygget har dealerns person, också när den saknas, som beställningen (062). Raden är fast, så felet går inte att rätta efteråt.
CREATE FUNCTION studio.build_person_follows_dealer() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  dealer_person uuid;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Raden skrivs i READ COMMITTED' USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  PERFORM pg_advisory_xact_lock_shared(11, hashtext(NEW.dealer_id::text));
  SELECT d.person_id INTO dealer_person FROM studio.dealers d WHERE d.id = NEW.dealer_id;
  IF FOUND AND NEW.person_id IS DISTINCT FROM dealer_person THEN
    RAISE EXCEPTION 'Byggets person är inte dealerns' USING ERRCODE = '23514', CONSTRAINT = 'build_person_follows_dealer';
  END IF;
  RETURN NEW;
END $$;
-- Triggrar körs i bokstavsordning. only_active_person har därför redan låst personen före dealern.
CREATE TRIGGER person_follows_dealer BEFORE INSERT ON studio.doll_builds
  FOR EACH ROW EXECUTE FUNCTION studio.build_person_follows_dealer();

-- Alla byggets filer ligger i det privata lagret, som ingen spelare når. De lätta, publika filerna hör till dockans version. En
-- fils lager ändras aldrig, så inget lås behövs.
CREATE FUNCTION studio.build_files_private() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT FROM studio.assets a WHERE a.id = NEW.asset_id AND a.store <> 'blob') THEN
    RAISE EXCEPTION 'Byggets filer ligger i det privata lagret' USING ERRCODE = '23514', CONSTRAINT = 'doll_build_files_private';
  END IF;
  RETURN NEW;
END $$;
-- Namnet kommer efter dealer_file_kind, så en delad fil får den regelns namn också här.
CREATE TRIGGER doll_build_files_private BEFORE INSERT ON studio.doll_build_files
  FOR EACH ROW EXECUTE FUNCTION studio.build_files_private();

-- Dealern ---------------------------------------------------------------------------------------------------------

-- När dealern får sin person. package_file_has_no_person (067) känner inte tabellen, och vyn döljer just de filer som nekas här.
CREATE FUNCTION studio.build_files_fit_person() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (
    SELECT FROM studio.doll_build_files f
    JOIN studio.motion_versions v ON f.asset_id IN (v.asset_id, v.reference_asset_id)
    JOIN studio.motions m ON m.id = v.motion_id
    WHERE f.dealer_id = NEW.id AND m.dealer_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Paketets fil hör inte till någon' USING ERRCODE = '23514', CONSTRAINT = 'file_has_one_person';
  END IF;
  RETURN NEW;
END $$;
-- Namnet kommer efter person_fits_files (062), som har låst dealern: en fil som sparas samtidigt hinner före eller ser personen.
CREATE TRIGGER shared_build_file_has_no_person BEFORE UPDATE OF person_id ON studio.dealers
  FOR EACH ROW WHEN (NEW.person_id IS DISTINCT FROM OLD.person_id) EXECUTE FUNCTION studio.build_files_fit_person();

-- Vyn -------------------------------------------------------------------------------------------------------------

-- Ersätter vyn i 069, ordagrant och med byggenas filer sist. studio.person_files läser den, så raderingen av en person tar dem
-- också.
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
  UNION
  SELECT b.dealer_id, b.asset_id, 'build_file' FROM studio.doll_build_files b
) AS f
JOIN studio.assets a ON a.id = f.asset_id
WHERE a.store <> 'repo' AND a.kind NOT IN ('rigg', 'bord', 'bakgrunder')
  AND NOT EXISTS (
    SELECT FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id
    WHERE m.dealer_id IS NULL AND (v.asset_id = a.id OR v.reference_asset_id = a.id)
  );
