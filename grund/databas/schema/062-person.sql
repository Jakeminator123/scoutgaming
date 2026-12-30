-- Personen: samtyckets text, rörelsens dealer, spärrarna kring en person, vyerna över personens filer och raderingen.
--
-- Två transaktionslås: klass 10 är en person och klass 11 en dealer, med hashtext(id::text). Den som sparar något om dem tar
-- låset delat. Den som ändrar personens status eller dealerns person tar det ensam: den väntar in det som sparas just nu, och
-- det som kommer efteråt ser ändringen. Personen låses alltid före dealern. Det är inte radlås, eftersom dealerworkern inte
-- får låsa rader i persons och dealers.
--
-- Den som knyter en fil till någon tar sedan filens lås ensam: klass 9, med samma nyckel som filmklippen i 060. Två som knyter
-- samma fil till var sin person väntar därför på varandra, och den andra nekas.
--
-- Läget läses i en egen fråga efter låset. En ögonblicksbild hade inte sett det som sparades under väntan, och nekas därför
-- som i 003, så snart en person eller en dealer prövas.

-- Samtyckets nya kolumner måste ha ett värde. Finns en rad gissas inget: filen faller och inget sparas. Koden är P0001,
-- eftersom installationen bara visar texten då. Texten säger vilken tabell det är, aldrig vad raden innehåller.
DO $$
BEGIN
  IF EXISTS (SELECT FROM studio.person_consents) THEN
    RAISE EXCEPTION 'studio.person_consents har rader. Filen 062 kräver att tabellen är tom.';
  END IF;
END $$;

-- Kolumner och tabell ---------------------------------------------------------------------------------------------

-- Båda är koder, aldrig fri text: vilken text personen sa ja till, och hur svaret lämnades.
ALTER TABLE studio.person_consents
  ADD COLUMN text_version text NOT NULL CHECK (text_version ~ '^[a-z0-9][a-z0-9._-]{0,39}$'),
  ADD COLUMN how text NOT NULL CHECK (how ~ '^[a-z][a-z0-9-]{0,39}$');

-- Tomt är paketets rörelse, som alla dockor delar. En uppladdad eller justerad rörelse hör till en dealer.
ALTER TABLE studio.motions ADD COLUMN dealer_id uuid REFERENCES studio.dealers (id);
CREATE INDEX motions_dealer ON studio.motions (dealer_id);

-- Sätts när raderingen av en person tömmer scenen. Då är den fast, så att en gammal flik inte skriver tillbaka namnet.
ALTER TABLE studio.scenes ADD COLUMN erased_at timestamptz;

-- Delarna av en docka som godkänns var för sig, till exempel ansikte och händer. Listan över delar står i koden.
CREATE TABLE studio.dealer_version_checks (
  dealer_id uuid NOT NULL,
  version integer NOT NULL,
  part text NOT NULL CHECK (part ~ '^[a-z][a-z0-9-]{0,39}$'),
  checked_by uuid NOT NULL REFERENCES identity.accounts (id),
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dealer_id, version, part),
  CONSTRAINT dealer_version_checks_version FOREIGN KEY (dealer_id, version)
    REFERENCES studio.dealer_versions (dealer_id, version)
);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.dealer_version_checks
  FOR EACH ROW EXECUTE FUNCTION ops.append_only();
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.dealer_version_checks
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();

-- Vyerna ----------------------------------------------------------------------------------------------------------

-- Allt som hör till en dealer, också det som redan är borta: deleted_at läses i studio.assets. Repots filer är aldrig med,
-- och inte heller det som delas: rigg, bord, tillbehör, bakgrunder och paketets rörelser. En ny tabell med dealer och fil
-- läggs till här och i raderingens lista.
CREATE VIEW studio.dealer_files WITH (security_barrier = true) AS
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
) AS f
JOIN studio.assets a ON a.id = f.asset_id
WHERE a.store <> 'repo' AND a.kind NOT IN ('rigg', 'bord', 'bakgrunder')
  AND NOT EXISTS (
    SELECT FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id
    WHERE m.dealer_id IS NULL AND (v.asset_id = a.id OR v.reference_asset_id = a.id)
  );

-- Allt som ska bort när en person raderas. En fil med en annan persons märke är aldrig med. En publik fil kan inte bära ett
-- märke, men spärrarna nedan nekar att en fil hör till två personer. En fil som en låst scen eller ett utlagt spel pekar på är
-- med: raderingen går före, och spelen pausas först.
CREATE VIEW studio.person_files WITH (security_barrier = true) AS
SELECT p.id AS person_id, p.status AS person_status, f.asset_id
FROM (
  SELECT a.person_id, a.id AS asset_id FROM studio.assets a
  UNION
  SELECT u.person_id, u.asset_id FROM studio.person_inputs u
  UNION
  SELECT c.person_id, c.document_asset_id FROM studio.person_consents c
  UNION
  SELECT d.person_id, x.asset_id FROM studio.dealers d JOIN studio.dealer_files x ON x.dealer_id = d.id
) AS f
JOIN studio.persons p ON p.id = f.person_id
JOIN studio.assets a ON a.id = f.asset_id
WHERE a.store <> 'repo' AND (a.person_id IS NULL OR a.person_id = p.id);

-- Spärrarna -------------------------------------------------------------------------------------------------------

-- Personens status ändras ensam, så att en rad som sparas just nu hinner före eller ser den nya.
CREATE FUNCTION studio.person_status_lock() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Personen ändras i READ COMMITTED' USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  PERFORM pg_advisory_xact_lock(10, hashtext(NEW.id::text));
  RETURN NEW;
END $$;
CREATE TRIGGER person_status_lock BEFORE UPDATE OF status ON studio.persons
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status) EXECUTE FUNCTION studio.person_status_lock();

-- En ny rad gäller bara en aktiv person, antingen radens egen eller dealerns. Undantagen är jobbet som raderar personen, och
-- en fil som är begärd bort från början: den raden finns för att filen ska tas bort.
CREATE FUNCTION studio.only_active_person() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  new_row CONSTANT jsonb := to_jsonb(NEW);
  own_person CONSTANT uuid := (new_row ->> 'person_id')::uuid;
  dealer uuid := coalesce(new_row ->> 'dealer_id', new_row ->> 'film_dealer_id')::uuid;
  dealer_person uuid;
  linked uuid;
  person uuid;
BEGIN
  IF TG_TABLE_NAME = 'jobs' AND new_row ->> 'kind' = 'radera-person'
      OR TG_TABLE_NAME = 'assets' AND TG_OP = 'INSERT' AND new_row ->> 'delete_requested_at' IS NOT NULL
      OR TG_OP = 'UPDATE' AND new_row ->> 'person_id' IS NOT DISTINCT FROM to_jsonb(OLD) ->> 'person_id' THEN
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'motion_versions' THEN
    SELECT m.dealer_id INTO dealer FROM studio.motions m WHERE m.id = (new_row ->> 'motion_id')::uuid;
  END IF;
  IF own_person IS NULL AND dealer IS NULL THEN
    RETURN NEW;
  END IF;
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Raden skrivs i READ COMMITTED' USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  SELECT d.person_id INTO dealer_person FROM studio.dealers d WHERE d.id = dealer;
  FOR person IN SELECT DISTINCT p FROM unnest(ARRAY[own_person, dealer_person]) AS p WHERE p IS NOT NULL ORDER BY p LOOP
    PERFORM pg_advisory_xact_lock_shared(10, hashtext(person::text));
  END LOOP;
  IF dealer IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock_shared(11, hashtext(dealer::text));
    -- Dealern kan ha fått sin person under väntan. Då låses också den, efter dealern. Möts två så fälls den ena med 40P01.
    SELECT d.person_id INTO linked FROM studio.dealers d WHERE d.id = dealer;
    IF linked IS DISTINCT FROM dealer_person THEN
      PERFORM pg_advisory_xact_lock_shared(10, hashtext(linked::text));
      dealer_person := linked;
    END IF;
  END IF;
  IF EXISTS (SELECT FROM studio.persons p WHERE p.id IN (own_person, dealer_person) AND p.status <> 'active') THEN
    RAISE EXCEPTION 'Personen raderas eller är raderad' USING ERRCODE = '23514', CONSTRAINT = 'only_active_person';
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE
  om_person text;
BEGIN
  FOREACH om_person IN ARRAY ARRAY[
    'upload_permits', 'person_inputs', 'person_consents', 'jobs', 'purchases', 'orders',
    'motions', 'motion_versions', 'dealer_versions', 'motion_bakes', 'film_clips', 'film_dealer_clips', 'scene_versions'
  ] LOOP
    EXECUTE 'CREATE TRIGGER only_active_person BEFORE INSERT ON studio.' || om_person
      || ' FOR EACH ROW EXECUTE FUNCTION studio.only_active_person()';
  END LOOP;
END $$;
-- De två som kan få sin person efteråt.
CREATE TRIGGER only_active_person BEFORE INSERT OR UPDATE OF person_id ON studio.assets
  FOR EACH ROW EXECUTE FUNCTION studio.only_active_person();
CREATE TRIGGER only_active_person BEFORE INSERT OR UPDATE OF person_id ON studio.dealers
  FOR EACH ROW EXECUTE FUNCTION studio.only_active_person();

-- Ett tomt värde går att fylla. En person byts eller töms aldrig.
CREATE TRIGGER dealer_person_is_final BEFORE UPDATE OF person_id ON studio.dealers
  FOR EACH ROW EXECUTE FUNCTION ops.set_once('person_id');
CREATE TRIGGER asset_person_is_final BEFORE UPDATE OF person_id ON studio.assets
  FOR EACH ROW EXECUTE FUNCTION ops.set_once('person_id');

-- Beställningen har dealerns person, också när den saknas. Raden är fast, så felet går inte att rätta efteråt.
CREATE FUNCTION studio.order_person_follows_dealer() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  dealer_person uuid;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Raden skrivs i READ COMMITTED' USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  PERFORM pg_advisory_xact_lock_shared(11, hashtext(NEW.dealer_id::text));
  SELECT d.person_id INTO dealer_person FROM studio.dealers d WHERE d.id = NEW.dealer_id;
  IF FOUND AND NEW.person_id IS DISTINCT FROM dealer_person THEN
    RAISE EXCEPTION 'Beställningens person är inte dealerns'
      USING ERRCODE = '23514', CONSTRAINT = 'order_person_follows_dealer';
  END IF;
  RETURN NEW;
END $$;
-- Triggrar körs i bokstavsordning. only_active_person har därför redan låst personen före dealern.
CREATE TRIGGER order_person_follows_dealer BEFORE INSERT ON studio.orders
  FOR EACH ROW EXECUTE FUNCTION studio.order_person_follows_dealer();

-- En fil hör till högst en person. Det gäller varje väg i person_files, också en publik fil, som aldrig kan bära ett märke:
-- annars tar raderingen av den ena personen med sig den andras fil, scener och spel. En privat fil som en dealers rad pekar på
-- har dessutom dealerns person som märke, också när den saknas. En scens stillbild får vara omärkt, men har den ett märke är det
-- dealerns. Argumenten är kolumnerna med filer.
--
-- En halv knytning nekas också: en dealer utan person får ingen fil som redan är en persons, och en dealer med person ingen fil
-- som är en del av en dealer utan. Annars tar raderingen filen och lämnar den andra dealerns namn och övriga filer.
--
-- Raden är ibland gjord ur en annan dealers rörelse. Har den dealern en person måste raden ha samma, annars blir kopian kvar.
--
-- Paketets rörelser delas av alla och tas aldrig bort. En fil där hör därför aldrig till någon, och en kopia av en dealers
-- rörelse eller en justerad rörelse blir aldrig paketets.
CREATE FUNCTION studio.file_person_follows_dealer() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  new_row CONSTANT jsonb := to_jsonb(NEW);
  files CONSTANT uuid[] := ARRAY(
    SELECT (new_row ->> k)::uuid FROM unnest(TG_ARGV) AS k WHERE new_row ->> k IS NOT NULL);
  dealer uuid := coalesce(new_row ->> 'dealer_id', new_row ->> 'film_dealer_id')::uuid;
  dealer_person uuid;
  source_dealer uuid;
  source_person uuid;
  one uuid;
  file_key integer;
BEGIN
  IF TG_TABLE_NAME = 'motion_versions' THEN
    SELECT m.dealer_id INTO dealer FROM studio.motions m WHERE m.id = (new_row ->> 'motion_id')::uuid;
    SELECT m.dealer_id INTO source_dealer FROM studio.motions m WHERE m.id = (new_row ->> 'derived_motion_id')::uuid;
  ELSE
    SELECT m.dealer_id INTO source_dealer FROM studio.motions m WHERE m.id = (new_row ->> 'motion_id')::uuid;
  END IF;
  IF dealer IS NULL AND TG_TABLE_NAME <> 'motion_versions' OR cardinality(files) = 0 AND source_dealer IS NULL THEN
    RETURN NEW;
  END IF;
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Raden skrivs i READ COMMITTED' USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  SELECT d.person_id INTO dealer_person FROM studio.dealers d WHERE d.id = dealer;
  IF dealer_person IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock_shared(10, hashtext(dealer_person::text));
  END IF;
  FOR one IN SELECT DISTINCT d FROM unnest(ARRAY[dealer, source_dealer]) AS d WHERE d IS NOT NULL ORDER BY d LOOP
    PERFORM pg_advisory_xact_lock_shared(11, hashtext(one::text));
  END LOOP;
  FOR file_key IN SELECT DISTINCT hashtext(f::text) FROM unnest(files) AS f ORDER BY 1 LOOP
    PERFORM pg_advisory_xact_lock(9, file_key);
  END LOOP;

  IF dealer IS NULL THEN
    IF source_dealer IS NOT NULL OR new_row ->> 'derived_by' = 'justerad' THEN
      RAISE EXCEPTION 'Rörelsen ska höra till en dealer' USING ERRCODE = '23514', CONSTRAINT = 'motion_copy_follows_dealer';
    ELSIF EXISTS (SELECT FROM studio.person_files f WHERE f.asset_id = ANY (files)) THEN
      RAISE EXCEPTION 'Filen hör till en person' USING ERRCODE = '23514', CONSTRAINT = 'file_has_one_person';
    END IF;
    RETURN NEW;
  END IF;

  SELECT d.person_id INTO source_person FROM studio.dealers d WHERE d.id = source_dealer;
  SELECT d.person_id INTO dealer_person FROM studio.dealers d WHERE d.id = dealer;
  IF NOT FOUND THEN
    -- Nyckeln nekar.
    RETURN NEW;
  ELSIF source_person <> dealer_person OR source_person IS NOT NULL AND dealer_person IS NULL THEN
    RAISE EXCEPTION 'Rörelsen hör till en annan person' USING ERRCODE = '23514', CONSTRAINT = 'motion_copy_follows_dealer';
  ELSIF EXISTS (
    SELECT FROM studio.assets a
    WHERE a.id = ANY (files) AND a.store = 'blob' AND a.person_id IS DISTINCT FROM dealer_person
      AND (TG_TABLE_NAME <> 'scene_versions' OR a.person_id IS NOT NULL)
      AND NOT EXISTS (
        SELECT FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id
        WHERE m.dealer_id IS NULL AND (v.asset_id = a.id OR v.reference_asset_id = a.id)
      )
  ) THEN
    RAISE EXCEPTION 'Filens person är inte dealerns' USING ERRCODE = '23514', CONSTRAINT = 'file_person_follows_dealer';
  ELSIF EXISTS (SELECT FROM studio.person_files f WHERE f.asset_id = ANY (files) AND f.person_id <> dealer_person) THEN
    RAISE EXCEPTION 'Filen hör till en annan person' USING ERRCODE = '23514', CONSTRAINT = 'file_has_one_person';
  ELSIF dealer_person IS NULL AND (
    -- Dealern saknar person, men filen har en. Scenens stillbild får vara en annan dealers, men aldrig någons underlag eller
    -- samtycke: scenen töms av raderingen, och dess dealer är orörd.
    EXISTS (SELECT FROM studio.person_inputs u WHERE u.asset_id = ANY (files))
    OR EXISTS (SELECT FROM studio.person_consents c WHERE c.document_asset_id = ANY (files))
    OR TG_TABLE_NAME <> 'scene_versions' AND EXISTS (SELECT FROM studio.person_files f WHERE f.asset_id = ANY (files))
  ) OR dealer_person IS NOT NULL AND EXISTS (
    -- Dealern har en person, och filen blir personens. Då får den inte redan vara en del av en dealer utan person.
    SELECT FROM studio.dealer_files o JOIN studio.dealers d ON d.id = o.dealer_id
    WHERE o.asset_id = ANY (files) AND o.part <> 'still' AND d.person_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Filen hör till en person, men en dealer som använder den saknar person'
      USING ERRCODE = '23514', CONSTRAINT = 'file_person_follows_dealer';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER file_person_follows_dealer BEFORE INSERT ON studio.dealer_versions FOR EACH ROW
  EXECUTE FUNCTION studio.file_person_follows_dealer('source_asset_id', 'play_desktop_asset_id', 'play_mobile_asset_id');
CREATE TRIGGER file_person_follows_dealer BEFORE INSERT ON studio.motion_bakes FOR EACH ROW
  EXECUTE FUNCTION studio.file_person_follows_dealer('asset_id');
CREATE TRIGGER file_person_follows_dealer BEFORE INSERT ON studio.motion_versions FOR EACH ROW
  EXECUTE FUNCTION studio.file_person_follows_dealer('asset_id', 'reference_asset_id');
CREATE TRIGGER file_person_follows_dealer BEFORE INSERT ON studio.film_clips FOR EACH ROW
  EXECUTE FUNCTION studio.file_person_follows_dealer(
    'film_asset_id', 'track_asset_id', 'original_asset_id', 'reference_asset_id', 'processed_asset_id');
-- Namnet kommer efter scene_bake_exists: filens lås tas efter schemats, bakningens och filmdealerns. Annars kan den som väntar på
-- schemat hålla stillbilden för den som har skrivit schemats rader.
CREATE TRIGGER scene_still_follows_dealer BEFORE INSERT ON studio.scene_versions FOR EACH ROW
  EXECUTE FUNCTION studio.file_person_follows_dealer('still_asset_id');

-- Samma sak för underlaget och samtyckets dokument. Filen bär personens märke eller inget: ett annat märke hade fått
-- raderingen att hoppa över den och ändå svara klart.
CREATE FUNCTION studio.person_file_is_own() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  file CONSTANT uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
BEGIN
  IF file IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(9, hashtext(file::text));
  IF EXISTS (SELECT FROM studio.person_files f WHERE f.asset_id = file AND f.person_id <> NEW.person_id) OR EXISTS (
    SELECT FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id
    WHERE m.dealer_id IS NULL AND (v.asset_id = file OR v.reference_asset_id = file)
  ) THEN
    RAISE EXCEPTION 'Filen hör till en annan person eller till paketet'
      USING ERRCODE = '23514', CONSTRAINT = 'file_has_one_person';
  END IF;
  RETURN NEW;
END $$;
-- Namnet kommer efter only_active_person, som låser personen och nekar en ögonblicksbild.
CREATE TRIGGER person_file_is_own BEFORE INSERT ON studio.person_inputs
  FOR EACH ROW EXECUTE FUNCTION studio.person_file_is_own('asset_id');
CREATE TRIGGER person_file_is_own BEFORE INSERT ON studio.person_consents
  FOR EACH ROW EXECUTE FUNCTION studio.person_file_is_own('document_asset_id');

-- Dealern får sin person ensam: en rad som sparas just nu hinner före eller ser personen. Hör en av dealerns filer redan till en
-- annan person nekas det, åt båda hållen. Omärkta filer går bra: raderingen hittar dem genom dealern.
CREATE FUNCTION studio.dealer_person_fits_files() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  files uuid[];
  file_key integer;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Raden skrivs i READ COMMITTED' USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  IF TG_TABLE_NAME = 'dealers' THEN
    PERFORM pg_advisory_xact_lock(11, hashtext(NEW.id::text));
    files := ARRAY(SELECT f.asset_id FROM studio.dealer_files f WHERE f.dealer_id = NEW.id);
  ELSE
    files := ARRAY[NEW.id];
  END IF;
  FOR file_key IN SELECT DISTINCT hashtext(f::text) FROM unnest(files) AS f ORDER BY 1 LOOP
    PERFORM pg_advisory_xact_lock(9, file_key);
  END LOOP;
  IF EXISTS (SELECT FROM studio.person_files f WHERE f.asset_id = ANY (files) AND f.person_id <> NEW.person_id) THEN
    RAISE EXCEPTION 'Filens person är inte dealerns' USING ERRCODE = '23514', CONSTRAINT = 'file_person_follows_dealer';
  ELSIF TG_TABLE_NAME = 'assets' AND EXISTS (
    SELECT FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id
    WHERE m.dealer_id IS NULL AND (v.asset_id = NEW.id OR v.reference_asset_id = NEW.id)
  ) THEN
    RAISE EXCEPTION 'Paketets fil hör inte till någon' USING ERRCODE = '23514', CONSTRAINT = 'file_has_one_person';
  END IF;
  RETURN NEW;
END $$;
-- Namnet kommer efter only_active_person, som låser personen.
CREATE TRIGGER person_fits_files BEFORE UPDATE OF person_id ON studio.dealers
  FOR EACH ROW WHEN (NEW.person_id IS DISTINCT FROM OLD.person_id) EXECUTE FUNCTION studio.dealer_person_fits_files();
CREATE TRIGGER person_fits_files BEFORE UPDATE OF person_id ON studio.assets
  FOR EACH ROW WHEN (NEW.person_id IS DISTINCT FROM OLD.person_id) EXECUTE FUNCTION studio.dealer_person_fits_files();

-- Knytningen är hel vid commit, så ordningen i transaktionen är fri. En fil som är en persons, genom märket, underlaget eller
-- samtycket, har samma person som varje dealer den hör till: är dealern utan person svarar raderingen klart, med dealerns namn
-- och publika filer kvar. Argumentet är kolumnen med filen.
--
-- För dealern gäller två saker. Det som är gjort ur dealerns rörelser hör till en dealer med samma person. Och en fil som är
-- en del av en annan dealer blir personens bara om den dealern har samma person. De dealrarna knyts därför före, eller i samma
-- transaktion. Undantaget är en scen som bara visar filen som stillbild: den töms av raderingen, och dess dealer är orörd.
CREATE FUNCTION studio.person_link_is_whole() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  new_row CONSTANT jsonb := to_jsonb(NEW);
BEGIN
  IF TG_TABLE_NAME <> 'dealers' THEN
    IF EXISTS (
      SELECT FROM studio.dealer_files f JOIN studio.dealers d ON d.id = f.dealer_id
      WHERE f.asset_id = (new_row ->> TG_ARGV[0])::uuid AND d.person_id IS DISTINCT FROM (new_row ->> 'person_id')::uuid
    ) THEN
      RAISE EXCEPTION 'Filens dealer har inte samma person'
        USING ERRCODE = '23514', CONSTRAINT = 'file_person_follows_dealer';
    END IF;
  ELSIF EXISTS (
    SELECT FROM studio.dealer_files mine
    JOIN studio.dealer_files other ON other.asset_id = mine.asset_id AND other.part <> 'still'
    JOIN studio.dealers d ON d.id = other.dealer_id
    WHERE mine.dealer_id = NEW.id AND d.person_id IS DISTINCT FROM NEW.person_id
  ) THEN
    RAISE EXCEPTION 'Dealerns fil är en del av en dealer utan samma person'
      USING ERRCODE = '23514', CONSTRAINT = 'file_person_follows_dealer';
  ELSIF EXISTS (
    SELECT FROM studio.motions m
    JOIN LATERAL (
      SELECT b.dealer_id FROM studio.motion_bakes b WHERE b.motion_id = m.id
      UNION ALL
      SELECT c.dealer_id FROM studio.film_clips c WHERE c.motion_id = m.id
      UNION ALL
      SELECT t.dealer_id FROM studio.motion_versions v JOIN studio.motions t ON t.id = v.motion_id
        WHERE v.derived_motion_id = m.id
    ) AS k ON true
    LEFT JOIN studio.dealers d ON d.id = k.dealer_id
    WHERE m.dealer_id = NEW.id AND d.person_id IS DISTINCT FROM NEW.person_id
  ) THEN
    RAISE EXCEPTION 'Dealerns rörelse används av en dealer utan samma person'
      USING ERRCODE = '23514', CONSTRAINT = 'motion_copy_follows_dealer';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER person_link_is_whole AFTER UPDATE OF person_id ON studio.dealers DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.person_id IS DISTINCT FROM OLD.person_id) EXECUTE FUNCTION studio.person_link_is_whole();
CREATE CONSTRAINT TRIGGER person_link_is_whole AFTER UPDATE OF person_id ON studio.assets DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.person_id IS DISTINCT FROM OLD.person_id) EXECUTE FUNCTION studio.person_link_is_whole('id');
CREATE CONSTRAINT TRIGGER person_link_is_whole AFTER INSERT ON studio.person_inputs DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION studio.person_link_is_whole('asset_id');
CREATE CONSTRAINT TRIGGER person_link_is_whole AFTER INSERT ON studio.person_consents DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.document_asset_id IS NOT NULL) EXECUTE FUNCTION studio.person_link_is_whole('document_asset_id');

-- Efter raderingen är det tömda fast. Annars skriver en gammal flik, eller en ändring som väntade på raden, tillbaka namnet, och
-- nästa anrop svarar klart utan att tömma igen. Raderingen tömmer medan personen är erasing och går därför igenom.
CREATE FUNCTION studio.erased_is_final() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  old_row CONSTANT jsonb := to_jsonb(OLD);
  dealer uuid := (old_row ->> CASE TG_TABLE_NAME WHEN 'dealers' THEN 'id' ELSE 'dealer_id' END)::uuid;
BEGIN
  IF TG_TABLE_NAME = 'motion_versions' THEN
    SELECT m.dealer_id INTO dealer FROM studio.motions m WHERE m.id = (old_row ->> 'motion_id')::uuid;
  END IF;
  IF TG_TABLE_NAME IN ('persons', 'scenes') OR EXISTS (
    SELECT FROM studio.dealers d JOIN studio.persons p ON p.id = d.person_id WHERE d.id = dealer AND p.status = 'erased'
  ) THEN
    RAISE EXCEPTION 'Raden är tömd' USING ERRCODE = '23514', CONSTRAINT = 'erased_is_final';
  END IF;
  RETURN NEW;
END $$;
-- Personens läge går bara framåt sedan förut (001).
CREATE TRIGGER erased_is_final BEFORE UPDATE OF label ON studio.persons
  FOR EACH ROW WHEN (OLD.status = 'erased') EXECUTE FUNCTION studio.erased_is_final();
CREATE TRIGGER erased_is_final BEFORE UPDATE ON studio.scenes
  FOR EACH ROW WHEN (OLD.erased_at IS NOT NULL) EXECUTE FUNCTION studio.erased_is_final();
CREATE TRIGGER erased_is_final BEFORE UPDATE OF label, status ON studio.dealers
  FOR EACH ROW EXECUTE FUNCTION studio.erased_is_final();
CREATE TRIGGER erased_is_final BEFORE UPDATE OF label ON studio.motions
  FOR EACH ROW EXECUTE FUNCTION studio.erased_is_final();
CREATE TRIGGER erased_is_final BEFORE UPDATE OF remarks ON studio.motion_versions
  FOR EACH ROW EXECUTE FUNCTION studio.erased_is_final();
CREATE TRIGGER erased_is_final BEFORE UPDATE OF remarks ON studio.film_clips
  FOR EACH ROW EXECUTE FUNCTION studio.erased_is_final();

-- Två fasta rader som kan bära ett namn ---------------------------------------------------------------------------

-- Klippets beskrivning är fri text. Just den får tömmas, och inget annat. Ingen roll har rätten, bara raderingen.
CREATE FUNCTION studio.film_dealer_clip_is_fixed() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.description IS NOT NULL AND NEW.description IS NULL
      AND to_jsonb(NEW) - 'description' = to_jsonb(OLD) - 'description' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Raden är fast' USING ERRCODE = '23514', CONSTRAINT = 'append_only';
END $$;
DROP TRIGGER append_only ON studio.film_dealer_clips;
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.film_dealer_clips
  FOR EACH ROW EXECUTE FUNCTION studio.film_dealer_clip_is_fixed();

-- Ett spel kan heta som dealern, och journalen skriver spelets namn och adress. Just de två fälten får tas bort, ur just de
-- handlingar som bär dem. Ett värde går aldrig att byta. Ingen roll har rätten, bara raderingen.
CREATE FUNCTION identity.journal_is_fixed() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.action IN ('game.created', 'game.renamed', 'game.address', 'game.removed')
      AND NEW.detail <> OLD.detail
      AND NEW.detail IN (OLD.detail - 'namn', OLD.detail - 'adress', OLD.detail - 'namn' - 'adress')
      AND to_jsonb(NEW) - 'detail' = to_jsonb(OLD) - 'detail' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Raden är fast' USING ERRCODE = '23514', CONSTRAINT = 'append_only';
END $$;
DROP TRIGGER append_only ON identity.journal;
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON identity.journal
  FOR EACH ROW EXECUTE FUNCTION identity.journal_is_fixed();

-- Raderingen ------------------------------------------------------------------------------------------------------

-- Går inte att ångra. Den kör med ägarens rätt, eftersom dealerworkern inte når spelen, journalen eller personens rad.
-- Dealerworkern anropar den två gånger: först pausas spelen, och när filerna är borta töms namnen. Den tar aldrig bort en fil
-- eller en rad, utom spelens gamla adresser. Är något kvar svarar den med antalen och tömmer inget.
--
-- Låsen: bolagen i id-ordning (klass 1), personen, dealrarna i id-ordning. Allt läses en gång före låsen, för att veta vilka
-- bolag det gäller, och en gång under dem. Svar och fel bär aldrig ett namn.
--
-- En senare databasfil med dealer och fil, eller med fri text om en person, ersätter hela funktionen.
CREATE FUNCTION studio.erase_person(target_person uuid, erasure_job uuid) RETURNS TABLE (
  done boolean, files_left integer, permits_left integer, purchases_left integer, jobs_left integer, workdirs_left integer
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  person_status text;
  started_by uuid;
  -- Bolagens spel som ägaren kryssade i, som en lista av id:n.
  chosen jsonb;
  person_dealers uuid[];
  -- Scenversionerna som visar en av dealrarna, som scen:version.
  shown_versions text[];
  shown_scenes uuid[];
  shown_games uuid[];
  shown_companies uuid[];
  locked_companies uuid[] := '{}';
  person_jobs uuid[];
  one uuid;
  game record;
  token text;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Raderingen körs i READ COMMITTED' USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;

  FOR pass IN 1..2 LOOP
    SELECT j.created_by, j.payload -> 'spel' INTO started_by, chosen FROM studio.jobs j
      WHERE j.id = erasure_job AND j.kind = 'radera-person' AND j.status = 'running' AND j.person_id = target_person;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Jobbet raderar inte den personen just nu' USING ERRCODE = '23514', CONSTRAINT = 'erase_person_job';
    END IF;
    SELECT p.status INTO person_status FROM studio.persons p WHERE p.id = target_person;
    IF person_status = 'erased' THEN
      -- Svaret kan ha försvunnit på vägen. Samma fråga ger samma svar.
      RETURN QUERY SELECT true, 0, 0, 0, 0, 0;
      RETURN;
    ELSIF person_status IS DISTINCT FROM 'erasing' THEN
      RAISE EXCEPTION 'Personens radering har inte börjat'
        USING ERRCODE = '23514', CONSTRAINT = 'erase_person_not_erasing';
    END IF;

    person_dealers := ARRAY(SELECT d.id FROM studio.dealers d WHERE d.person_id = target_person ORDER BY d.id);
    SELECT coalesce(array_agg(s.scene_id::text || ':' || s.version::text), '{}'), coalesce(array_agg(DISTINCT s.scene_id), '{}')
      INTO shown_versions, shown_scenes
      FROM studio.scene_versions s
      WHERE s.dealer_id = ANY (person_dealers) OR s.film_dealer_id = ANY (person_dealers)
        OR s.still_asset_id IN (SELECT f.asset_id FROM studio.person_files f WHERE f.person_id = target_person)
          -- Spärrarna nekar redan en delad bild. En pausad granne går inte att öppna igen, så det prövas här också.
          AND NOT EXISTS (
            SELECT FROM studio.dealers d WHERE d.id IN (s.dealer_id, s.film_dealer_id) AND d.person_id <> target_person);
    SELECT coalesce(array_agg(DISTINCT v.game_id), '{}'), coalesce(array_agg(DISTINCT v.operator_id), '{}')
      INTO shown_games, shown_companies
      FROM publish.game_versions v WHERE v.scene_id::text || ':' || v.scene_version::text = ANY (shown_versions);
    EXIT WHEN pass = 2;

    FOR one IN SELECT c FROM unnest(shown_companies) AS c ORDER BY c LOOP
      PERFORM pg_advisory_xact_lock(1, hashtext(one::text));
    END LOOP;
    PERFORM pg_advisory_xact_lock(10, hashtext(target_person::text));
    FOREACH one IN ARRAY person_dealers LOOP
      PERFORM pg_advisory_xact_lock(11, hashtext(one::text));
    END LOOP;
    locked_companies := shown_companies;
  END LOOP;
  -- Ett bolag till hade låsts i fel ordning. Anroparen rullar tillbaka och börjar om.
  IF NOT shown_companies <@ locked_companies THEN
    RAISE EXCEPTION 'Ett bolag till visar dealern' USING ERRCODE = '40001';
  END IF;

  -- Pausen gäller också ett spel som någon annan har pausat, så att ingen öppnar det igen.
  UPDATE publish.games g SET status = 'paused', paused_by = 'erasure', revision = g.revision + 1
    FROM publish.game_versions v
    WHERE v.game_id = g.id AND v.version = g.current_version
      AND v.scene_id::text || ':' || v.scene_version::text = ANY (shown_versions)
      AND g.status <> 'removed' AND g.paused_by IS DISTINCT FROM 'erasure';

  -- Vad som är kvar. Det sista steget går inte att ångra, så databasen litar inte på att arbetaren har väntat.
  SELECT count(*) INTO files_left
    FROM studio.person_files f JOIN studio.assets a ON a.id = f.asset_id
    WHERE f.person_id = target_person AND a.deleted_at IS NULL;
  -- Ett tillstånd som gäller kan lägga upp filen igen. Ett utan rad i registret kan ha lämnat en fil som ingen ser.
  SELECT count(*) INTO permits_left FROM studio.upload_permits u
    WHERE u.person_id = target_person
      AND (u.expires_at > now() OR NOT EXISTS (SELECT FROM studio.assets a WHERE a.id = u.id));
  -- Bara ett misslyckat köp utan nummer har aldrig nått leverantören.
  SELECT count(*) INTO purchases_left FROM studio.purchases k
    WHERE (k.person_id = target_person OR k.dealer_id = ANY (person_dealers)) AND k.provider_erased_at IS NULL
      AND NOT (k.state = 'failed' AND k.provider_task_id IS NULL);
  -- Personens jobb hittas genom personen, beställningens dealer eller ett id i målet.
  person_jobs := ARRAY(
    SELECT j.id FROM studio.jobs j LEFT JOIN studio.orders o ON o.id = j.order_id
    WHERE j.id <> erasure_job AND (
      j.person_id = target_person OR o.person_id = target_person OR o.dealer_id = ANY (person_dealers)
      OR EXISTS (SELECT FROM unnest(person_dealers || target_person) AS i WHERE strpos(lower(j.target_key), i::text) > 0)
    ));
  SELECT count(*) INTO jobs_left FROM studio.jobs j WHERE j.id = ANY (person_jobs) AND j.status IN ('queued', 'running');
  SELECT count(*) INTO workdirs_left FROM studio.job_workdirs w WHERE w.job_id = ANY (person_jobs) AND w.cleared_at IS NULL;
  done := files_left + permits_left + purchases_left + jobs_left + workdirs_left = 0;
  IF NOT done THEN
    RETURN NEXT;
    RETURN;
  END IF;

  -- Inget är kvar. Härifrån töms namnen.
  UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = target_person AND withdrawn_at IS NULL;

  -- Scouts spel byts utan att namnen jämförs: ett bytt namn kostar inget, ett missat mycket. Hos ett bolag byts bara de som är
  -- kryssade och som visar eller har visat dealern. Ett borttaget spel får ingen ny adress om det saknar en.
  FOR game IN
    SELECT g.id, g.operator_id,
      EXISTS (SELECT FROM publish.game_addresses a WHERE a.game_id = g.id AND a.state = 'current') AS has_address
    FROM publish.games g JOIN identity.operators o ON o.id = g.operator_id
    WHERE g.id = ANY (shown_games) AND (o.is_house OR chosen ? g.id::text)
    ORDER BY g.id
  LOOP
    token := left(replace(gen_random_uuid()::text, '-', ''), 12);
    DELETE FROM publish.game_addresses WHERE game_id = game.id;
    IF game.has_address THEN
      INSERT INTO publish.game_addresses (operator_id, address, game_id, state)
        VALUES (game.operator_id, 'spel-' || token, game.id, 'current');
    END IF;
    UPDATE publish.games SET name = 'Spel ' || left(token, 6), revision = revision + 1 WHERE id = game.id;
    UPDATE identity.journal SET detail = detail - 'namn' - 'adress'
      WHERE subject_kind = 'game' AND subject_id = game.id::text AND detail ?| ARRAY['namn', 'adress']
        AND action IN ('game.created', 'game.renamed', 'game.address', 'game.removed');
  END LOOP;

  -- En scen töms när den senaste versionen visar personen, eller när utkastet nämner dealern. Har den bytt till en annan dealer
  -- byter den bara namn: utkastet och läget är någon annans. En scen som är tömd sedan förut är fast.
  UPDATE studio.scenes SET label = 'Raderad scen', draft = '{}', status = 'retired', erased_at = now(), revision = revision + 1
    WHERE erased_at IS NULL AND (
      id::text || ':' || (SELECT max(v.version) FROM studio.scene_versions v WHERE v.scene_id = scenes.id)::text = ANY (shown_versions)
      OR EXISTS (SELECT FROM unnest(person_dealers) AS i WHERE strpos(lower(draft::text), i::text) > 0));
  UPDATE studio.scenes SET label = 'Raderad scen', revision = revision + 1 WHERE id = ANY (shown_scenes) AND erased_at IS NULL;
  -- Anmärkningarna töms också där de ser tomma ut: någon kan just nu skriva i raden, och då väntar tömningen.
  UPDATE studio.motion_versions SET remarks = NULL
    WHERE motion_id IN (SELECT m.id FROM studio.motions m WHERE m.dealer_id = ANY (person_dealers));
  UPDATE studio.motions SET label = 'Raderad rörelse' WHERE dealer_id = ANY (person_dealers);
  UPDATE studio.film_clips SET remarks = NULL WHERE dealer_id = ANY (person_dealers);
  UPDATE studio.film_dealer_clips SET description = NULL WHERE description IS NOT NULL AND dealer_id = ANY (person_dealers);
  UPDATE studio.orders SET note = NULL WHERE note IS NOT NULL AND (person_id = target_person OR dealer_id = ANY (person_dealers));
  UPDATE studio.dealers SET label = 'Raderad dealer', status = 'retired' WHERE id = ANY (person_dealers);

  INSERT INTO identity.journal (actor_id, action, subject_kind, subject_id, detail, request_id)
    VALUES (started_by, 'person.erased', 'person', target_person::text, jsonb_build_object('jobbId', erasure_job), erasure_job);
  UPDATE studio.persons SET label = 'Raderad person', status = 'erased', erased_at = now() WHERE id = target_person;
  RETURN NEXT;
END $$;

REVOKE ALL ON FUNCTION studio.erase_person(uuid, uuid) FROM PUBLIC;
