-- Bibliotekets namn: raderingen av en person tvättar personens namn ur en egen bakgrund och ett eget bord.
--
-- En rad i biblioteket ändras aldrig. En rad som sparades innan personen lades till bar därför kvar namnet efter raderingen.
--
-- Filen ersätter studio.erase_person ur 071, spärrarna append_only och background_licence_is_final på studio.backgrounds ur 073
-- och append_only på studio.table_designs ur 001, och inget annat. Argument, svar och rättigheter på raderingen är desamma. Filen
-- ändrar ingen rad när den körs och går att köra mitt i en radering. En fil med lägre nummer som kommer in senare får inte ersätta
-- dem: i en ny databas körs den före.

-- Namnen ----------------------------------------------------------------------------------------------------------

-- Personens och dealrarnas hela namn som mönster, som de heter innan raderingen byter dem: orden i följd, vad som än skiljer dem
-- åt, och det sista med eller utan genitivens s. Ett namn på ett enda tecken söks inte. Det är person_names ur 071, som
-- raderingen nu läser härifrån, med en ändring: namnet sätts först samman (NFC), så att ett löst accenttecken inte delar ordet.
-- innehall/scener har samma ordgränser i sin kod: ändra dem tillsammans.
CREATE FUNCTION studio.person_name_patterns(target_person uuid) RETURNS text[]
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT ARRAY(
    SELECT '\m' || string_agg(w.word, '\W+' ORDER BY w.place) || 's?\M'
    FROM (
      SELECT lower(normalize(p.label, NFC)) FROM studio.persons p WHERE p.id = target_person
      UNION SELECT lower(normalize(d.label, NFC)) FROM studio.dealers d WHERE d.person_id = target_person
    ) AS l(label), regexp_split_to_table(l.label, '\W+') WITH ORDINALITY AS w(word, place)
    WHERE w.word <> '' GROUP BY l.label HAVING length(string_agg(w.word, '')) > 1)
$$;
REVOKE ALL ON FUNCTION studio.person_name_patterns(uuid) FROM PUBLIC;

-- Andras namn som ett av personens namn står i, som mönster på samma sätt. De står kvar i en text: förnamnet i en annan persons
-- hela namn är den personens, och tas när den raderas. Med är varje annan person som inte är raderad, och varje dealer som inte
-- är personens och inte en raderad persons. Något ska bli kvar av namnet när vart och ett av personens namn är borttaget ur
-- det. Är det lika med ett av dem, med eller utan genitivens s, går de två inte att skilja åt, och då tas det.
CREATE FUNCTION studio.other_name_patterns(target_person uuid) RETURNS text[]
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT ARRAY(
    SELECT '\m' || string_agg(w.word, '\W+' ORDER BY w.place) || 's?\M'
    FROM (SELECT studio.person_name_patterns(target_person)) AS own(names), (
      SELECT lower(normalize(p.label, NFC)) FROM studio.persons p WHERE p.id <> target_person AND p.status <> 'erased'
      UNION SELECT lower(normalize(d.label, NFC)) FROM studio.dealers d LEFT JOIN studio.persons p ON p.id = d.person_id
        WHERE d.person_id IS DISTINCT FROM target_person AND p.status IS DISTINCT FROM 'erased'
    ) AS l(label), regexp_split_to_table(l.label, '\W+') WITH ORDINALITY AS w(word, place)
    WHERE w.word <> '' AND l.label ~ ANY (own.names)
      AND NOT EXISTS (SELECT FROM unnest(own.names) AS n(name) WHERE regexp_replace(l.label, n.name, '', 'g') !~ '\w')
    GROUP BY l.label)
$$;
REVOKE ALL ON FUNCTION studio.other_name_patterns(uuid) FROM PUBLIC;

-- Raden utan namnen. entry är en rad ur studio.backgrounds eller studio.table_designs, names är personens namn, kept andras
-- namn som står kvar, och neutral är namnet som raden får. label byts helt när ett av namnen står i det, som scenens namn. Ur
-- source och licence tas bara namnen bort, och resten av texten står kvar. Blir texten tom, eller står ett namn ändå kvar,
-- skrivs ett neutralt ord: en bild har alltid en källa, och en licens som finns töms aldrig, för en låst scen kräver den
-- (scene_background_has_licence i 073). En text utan något av namnen är orörd, och det är också varje annan kolumn.
--
-- Texten sätts samman (NFC) innan den söks, som namnen, och en tvättad text sparas så. Där ett av personens namn och ett av
-- andras börjar på samma ställe gäller det längsta, och är de lika långa är det personens. Utan ett av argumenten är svaret
-- tomt, och då är ingen ändring tvätten.
CREATE FUNCTION studio.library_row_without(entry jsonb, names text[], kept text[], neutral text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
DECLARE
  emptied CONSTANT jsonb := '{"source": "Raderad källa", "licence": "Raderad licens"}';
  -- Personens namn, och efter dem andras i en grupp. Det som gruppen fångar skrivs tillbaka, så bara personens namn tas bort.
  sought CONSTANT text := '(?:' || array_to_string(names, '|') || ')'
    || CASE WHEN kept = '{}' THEN '' ELSE '|(' || array_to_string(kept, '|') || ')' END;
  put_back CONSTANT text := CASE WHEN kept = '{}' THEN '' ELSE '\1' END;
  clean jsonb := entry;
  field text;
  whole text;
  washed text;
BEGIN
  IF names = '{}' THEN
    RETURN entry;
  END IF;
  FOREACH field IN ARRAY ARRAY['label', 'source', 'licence'] LOOP
    whole := normalize(entry ->> field, NFC);
    washed := regexp_replace(whole, sought, put_back, 'gi');
    CONTINUE WHEN washed IS NOT DISTINCT FROM whole;
    IF field = 'label' THEN
      washed := neutral;
    ELSE
      washed := btrim(regexp_replace(washed, '\s+', ' ', 'g'));
      IF washed = '' OR regexp_replace(washed, sought, put_back, 'gi') <> washed THEN
        washed := emptied ->> field;
      END IF;
    END IF;
    clean := clean || jsonb_build_object(field, washed);
  END LOOP;
  RETURN clean;
END $$;
REVOKE ALL ON FUNCTION studio.library_row_without(jsonb, text[], text[], text) FROM PUBLIC;

-- Spärrarna -------------------------------------------------------------------------------------------------------

-- Raderna är lika fasta som förut. Det enda nya som går igenom är tvätten, och bara för den som kör med tabellägarens rätt, som
-- studio.erase_person gör. Ändringen ska dessutom vara precis den som raderingen av en person som raderas just nu gör, räknad
-- en gång till här ur namnen. Ett annat namn, en annan text, en rad utan personens namn och en person som inte raderas nekas som
-- förut, också för ägaren.
--
-- Ingen roll har den rätten. Studion fyller i en licens och får lägga in en person i läget erasing, så utan villkoret hade den
-- kunnat ta ett ord ur en licens som finns genom att ge en person det namnet. Villkoret står i en egen yttre IF: för en roll
-- prövas funktionerna ovan aldrig, och ingen roll behöver rätten att köra dem.
--
-- Första argumentet är radens neutrala namn, och de följande är kolumner som ändå får ändras, som i ops.append_only. Namnet är
-- ingen kolumn, så det stör inte jämförelsen.
CREATE FUNCTION studio.library_row_is_fixed() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  old_row CONSTANT jsonb := to_jsonb(OLD);
  new_row CONSTANT jsonb := to_jsonb(NEW);
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF TG_NARGS > 1 AND new_row - TG_ARGV = old_row - TG_ARGV THEN
      RETURN NEW;
    END IF;
    IF new_row <> old_row AND pg_has_role((SELECT c.relowner FROM pg_class c WHERE c.oid = TG_RELID), 'USAGE') THEN
      IF EXISTS (
        SELECT FROM studio.persons p WHERE p.status = 'erasing' AND new_row = studio.library_row_without(
          old_row, studio.person_name_patterns(p.id), studio.other_name_patterns(p.id), TG_ARGV[0])
      ) THEN
        RETURN NEW;
      END IF;
    END IF;
  END IF;
  RAISE EXCEPTION 'Raden är fast' USING ERRCODE = '23514', CONSTRAINT = 'append_only';
END $$;

-- Licensen sätts en gång, som i 073. Bara tvätten får ändra en licens som finns, och den tömmer den aldrig.
CREATE FUNCTION studio.background_licence_is_final() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.licence IS NULL OR NEW.licence IS NOT DISTINCT FROM OLD.licence THEN
    RETURN NEW;
  END IF;
  IF pg_has_role((SELECT c.relowner FROM pg_class c WHERE c.oid = TG_RELID), 'USAGE') THEN
    IF EXISTS (
      SELECT FROM studio.persons p WHERE p.status = 'erasing' AND to_jsonb(NEW) = studio.library_row_without(
        to_jsonb(OLD), studio.person_name_patterns(p.id), studio.other_name_patterns(p.id), TG_ARGV[0])
    ) THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'licence sätts en gång' USING ERRCODE = '23514', CONSTRAINT = TG_NAME;
END $$;

-- append_only_truncate är orörd på båda tabellerna.
DROP TRIGGER append_only ON studio.backgrounds;
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.backgrounds
  FOR EACH ROW EXECUTE FUNCTION studio.library_row_is_fixed('Raderad bakgrund', 'licence');
DROP TRIGGER background_licence_is_final ON studio.backgrounds;
CREATE TRIGGER background_licence_is_final BEFORE UPDATE ON studio.backgrounds
  FOR EACH ROW EXECUTE FUNCTION studio.background_licence_is_final('Raderad bakgrund');
DROP TRIGGER append_only ON studio.table_designs;
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.table_designs
  FOR EACH ROW EXECUTE FUNCTION studio.library_row_is_fixed('Raderat bord');

-- Raderingen ------------------------------------------------------------------------------------------------------

-- Samma funktion som i 071, med två ändringar. person_names läses ur studio.person_name_patterns, med samma mönster som förut
-- utom att namnet sätts samman (NFC). Och biblioteket tvättas, efter scenerna och innan dealrarna byter namn: spärrarna räknar
-- om tvätten ur namnen.
CREATE OR REPLACE FUNCTION studio.erase_person(target_person uuid, erasure_job uuid) RETURNS TABLE (
  done boolean, files_left integer, permits_left integer, purchases_left integer, jobs_left integer, workdirs_left integer
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  person_status text;
  started_by uuid;
  person_dealers uuid[];
  -- Scenversionerna som visar personen, som scen:version.
  shown_versions text[];
  -- Scenerna som kan bära personens namn: alla med en sådan version, och de vars utkast nämner dealern.
  named_scenes uuid[];
  -- Personens och dealrarnas namn i gemener, som de heter innan de byts. Sedan som mönster: hela namnen, och dessutom orden.
  person_labels text[];
  person_names text[];
  person_words text[];
  -- Andras namn som ett av personens namn står i. De står kvar i bibliotekets texter.
  kept_names text[];
  named_games uuid[];
  scene_companies uuid[];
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
    SELECT j.created_by INTO started_by FROM studio.jobs j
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
    shown_versions := ARRAY(
      SELECT s.scene_id::text || ':' || s.scene_version::text FROM studio.person_scenes s WHERE s.person_id = target_person);
    named_scenes := ARRAY(
      SELECT s.scene_id FROM studio.person_scenes s WHERE s.person_id = target_person
      UNION
      SELECT c.id FROM studio.scenes c JOIN unnest(person_dealers) AS i ON strpos(lower(c.draft::text), i::text) > 0);
    named_games := ARRAY(SELECT g.game_id FROM studio.person_games g WHERE g.person_id = target_person);
    -- Den som lägger ut ett spel håller bolagets lås, och scenen är alltid tilldelad bolaget. En stillbild har ingen dealer att
    -- låsa. Därför väntas varje bolag med scenen in, också ett som inte har något sparat spel än. Raden finns kvar när scenen
    -- återkallas, så bolagen med ett sparat spel är alltid med.
    scene_companies := ARRAY(SELECT DISTINCT o.operator_id FROM publish.operator_scenes o WHERE o.scene_id = ANY (named_scenes));
    EXIT WHEN pass = 2;

    FOR one IN SELECT c FROM unnest(scene_companies) AS c ORDER BY c LOOP
      PERFORM pg_advisory_xact_lock(1, hashtext(one::text));
    END LOOP;
    PERFORM pg_advisory_xact_lock(10, hashtext(target_person::text));
    FOREACH one IN ARRAY person_dealers LOOP
      PERFORM pg_advisory_xact_lock(11, hashtext(one::text));
    END LOOP;
    locked_companies := scene_companies;
  END LOOP;
  -- Ett bolag till hade låsts i fel ordning. Anroparen rullar tillbaka och börjar om.
  IF NOT scene_companies <@ locked_companies THEN
    RAISE EXCEPTION 'Ett bolag till har scenen' USING ERRCODE = '40001';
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

  -- Varje spel i vyn byts, hos alla bolag och utan att namnen jämförs: ett bytt namn kostar lite, ett missat mycket. Det jobbet
  -- bär läses aldrig. Ett borttaget spel får ingen ny adress om det saknar en.
  FOR game IN
    SELECT g.id, g.operator_id,
      EXISTS (SELECT FROM publish.game_addresses a WHERE a.game_id = g.id AND a.state = 'current') AS has_address
    FROM publish.games g WHERE g.id = ANY (named_games) ORDER BY g.id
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

  person_labels := ARRAY(
    SELECT lower(p.label) FROM studio.persons p WHERE p.id = target_person
    UNION SELECT lower(d.label) FROM studio.dealers d WHERE d.id = ANY (person_dealers));
  person_names := studio.person_name_patterns(target_person);
  person_words := person_names || ARRAY(
    SELECT DISTINCT '\m' || w.word || CASE WHEN length(w.word) = 2 THEN 's?\M' ELSE '' END
    FROM unnest(person_labels) AS l(label), regexp_split_to_table(l.label, '\W+') AS w(word) WHERE length(w.word) > 1);
  -- En scen töms när den senaste versionen visar personen, eller när den saknar version och utkastet nämner dealern. En scen som
  -- är tömd sedan förut är fast.
  UPDATE studio.scenes SET label = 'Raderad scen', draft = '{}', status = 'retired', erased_at = now(), revision = revision + 1
    WHERE erased_at IS NULL AND (
      id::text || ':' || (SELECT max(v.version) FROM studio.scene_versions v WHERE v.scene_id = scenes.id)::text = ANY (shown_versions)
      OR NOT EXISTS (SELECT FROM studio.scene_versions v WHERE v.scene_id = scenes.id)
        AND EXISTS (SELECT FROM unnest(person_dealers) AS i WHERE strpos(lower(draft::text), i::text) > 0));
  -- De andra visar någon annan, och läget är deras. Nämner utkastet dealern töms hela utkastet: ett tomt utkast är den låsta
  -- versionen. Annars tas bara namnet som väntar bort. Scenens eget namn byts när scenen har visat personen, eller när ett ord ur
  -- namnet står i det. En scen som inte nämner personen nu kan ha gjort det förut. Den tas bara om hela namnet står i den, för
  -- annars hade en annan scen med samma förnamn bytts.
  UPDATE studio.scenes SET revision = revision + 1,
      label = CASE WHEN id IN (SELECT s.scene_id FROM studio.person_scenes s WHERE s.person_id = target_person)
        OR lower(label) ~ ANY (person_words) THEN 'Raderad scen' ELSE label END,
      draft = CASE WHEN EXISTS (SELECT FROM unnest(person_dealers) AS i WHERE strpos(lower(draft::text), i::text) > 0) THEN '{}'
        WHEN id = ANY (named_scenes) OR lower(draft ->> 'namn') ~ ANY (person_words) THEN draft - 'namn' ELSE draft END
    WHERE erased_at IS NULL
      AND (id = ANY (named_scenes) OR lower(label) ~ ANY (person_names) OR lower(draft ->> 'namn') ~ ANY (person_names));
  -- Biblioteket. En egen bakgrund och ett eget bord har ingen dealer och hittas därför bara genom hela namnet, som en scen som inte
  -- längre nämner personen. Varje text för sig: namnet byts, och ur källan och licensen tas personens namn bort. Startinnehållets
  -- rader är aldrig med, för koden jämför dem med sina egna namn vid varje Lägg ut.
  --
  -- Först väntas den in som just nu skriver i någon av tabellerna: en rad som inte är sparad än syns inte här, och hade annars
  -- burit namnet kvar. Låset hindrar också nya rader tills raderingen är sparad. Läsningar och scenversioner går som vanligt.
  --
  -- Borden låses före bakgrunderna, i samma ordning som Lägg ut och startinnehållet skriver dem. Den som har skrivit ett bord
  -- skriver då sin bakgrund medan raderingen väntar på borden. Med bakgrunderna först hade de två väntat på varandra (40P01):
  -- en scen som inte visar personen delar inget annat lås med raderingen. Den som skriver i båda tabellerna skriver därför
  -- alltid bordet först. Den som dessutom tar bolagens, personens eller dealrarnas lås tar dem före sin första rad här, för
  -- raderingen håller dem redan.
  LOCK TABLE studio.table_designs, studio.backgrounds IN SHARE ROW EXCLUSIVE MODE;
  kept_names := studio.other_name_patterns(target_person);
  UPDATE studio.backgrounds b SET
      label = studio.library_row_without(to_jsonb(b), person_names, kept_names, 'Raderad bakgrund') ->> 'label',
      source = studio.library_row_without(to_jsonb(b), person_names, kept_names, 'Raderad bakgrund') ->> 'source',
      licence = studio.library_row_without(to_jsonb(b), person_names, kept_names, 'Raderad bakgrund') ->> 'licence'
    WHERE b.created_by IS NOT NULL
      AND studio.library_row_without(to_jsonb(b), person_names, kept_names, 'Raderad bakgrund') <> to_jsonb(b);
  -- Ett eget bord utan egen 3D-fil har dessutom en rad som Lägg ut har räknat fram, med den gemensamma filen. Den saknar
  -- created_by men är bordets kopia och byter namn med det. Annars bär den kvar namnet, och nästa Lägg ut hittar den inte.
  UPDATE studio.table_designs t SET label = studio.library_row_without(to_jsonb(t), person_names, kept_names, 'Raderat bord') ->> 'label'
    WHERE studio.library_row_without(to_jsonb(t), person_names, kept_names, 'Raderat bord') <> to_jsonb(t)
      AND (t.created_by IS NOT NULL OR EXISTS (
        SELECT FROM studio.table_designs e WHERE e.created_by IS NOT NULL
          AND (e.label, e.table_shape, e.felt, e.print, e.surface) = (t.label, t.table_shape, t.felt, t.print, t.surface)));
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
