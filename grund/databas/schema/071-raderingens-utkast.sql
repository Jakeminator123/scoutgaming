-- Raderingens utkast: en utlagd scen och dess spel ligger kvar när bara utkastet nämner den raderade personen.
--
-- Filen ersätter vyn studio.person_games och funktionen studio.erase_person, båda ur 068, och inget annat. Kolumnerna, svaret och
-- rättigheterna är desamma. Filen ändrar ingen rad när den körs, och går att köra mitt i en radering. En fil med lägre nummer som
-- kommer in senare får inte ersätta dem: i en ny databas körs den före.
--
-- Ett ord ur ett namn söks som ett mönster. Det är delat vid \W, så det har bara bokstäver, siffror och understreck och behöver
-- ingen egen skrivning i mönstret. Ett ord på två tecken ska stå ensamt, med eller utan genitivens s. Ett längre får inleda ett
-- annat ord.

-- Spelen som raderingen byter namn och adress på, hos alla bolag och i alla lägen. Samma vy som i 068, med en ändring: nämner bara
-- scenens utkast dealern har spelet aldrig visat personen. Då byts det bara när ett ord ur personens eller en av dealrarnas namn
-- står i spelets namn, i en adress eller i journalen. En adress är skriven utan prickar och accenter, så ordet söks också så.
CREATE OR REPLACE VIEW studio.person_games WITH (security_barrier = true) AS
SELECT n.person_id, g.operator_id, o.name AS operator_name, o.is_house, g.id AS game_id, g.name,
  g.status <> 'removed' AND EXISTS (
    SELECT FROM publish.game_versions v JOIN studio.person_scenes s ON s.scene_id = v.scene_id AND s.scene_version = v.scene_version
    WHERE v.game_id = g.id AND v.version = g.current_version AND s.person_id = n.person_id) AS shown_now
FROM (
  SELECT s.person_id, v.game_id
  FROM studio.person_scenes s JOIN publish.game_versions v ON v.scene_id = s.scene_id
  UNION
  SELECT d.person_id, v.game_id
  FROM studio.dealers d JOIN studio.scenes c ON strpos(lower(c.draft::text), d.id::text) > 0
  JOIN publish.game_versions v ON v.scene_id = c.id
  WHERE d.person_id IS NOT NULL AND EXISTS (
    SELECT FROM (
      SELECT lower(p.label) FROM studio.persons p WHERE p.id = d.person_id
      UNION ALL SELECT lower(e.label) FROM studio.dealers e WHERE e.person_id = d.person_id
    ) AS l(label), regexp_split_to_table(l.label || ' ' || translate(l.label, 'åäáàöøóéèëüúí', 'aaaaoooeeeuui'), '\W+') AS w(word), (
      SELECT h.name FROM publish.games h WHERE h.id = v.game_id
      UNION ALL SELECT a.address FROM publish.game_addresses a WHERE a.game_id = v.game_id
      UNION ALL SELECT concat_ws(' ', j.detail ->> 'namn', j.detail ->> 'adress') FROM identity.journal j
        WHERE j.subject_kind = 'game' AND j.subject_id = v.game_id::text
    ) AS t(carried)
    WHERE length(w.word) > 1 AND lower(t.carried) ~ ('\m' || w.word || CASE WHEN length(w.word) = 2 THEN 's?\M' ELSE '' END))
) AS n
JOIN publish.games g ON g.id = n.game_id
JOIN identity.operators o ON o.id = g.operator_id;

-- Samma funktion som i 068, med två ändringar. Scenens senaste låsta version avgör om scenen töms: visar den någon annan töms bara
-- utkastet, och scenen behåller sitt läge, sina versioner och sina tilldelningar. Och personens namn söks i alla scener, också i
-- en som har bytt till en annan dealer före raderingen. Argument, svar och rättigheter är desamma.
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
  person_names := ARRAY(
    SELECT '\m' || string_agg(w.word, '\W+' ORDER BY w.place) || 's?\M'
    FROM unnest(person_labels) AS l(label), regexp_split_to_table(l.label, '\W+') WITH ORDINALITY AS w(word, place)
    WHERE w.word <> '' GROUP BY l.label HAVING length(string_agg(w.word, '')) > 1);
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
