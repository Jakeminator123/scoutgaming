-- Raderingens spel: alla spel på en persons scener byter namn, vyerna som rutan läser, och spärren mot sena jobb.
--
-- Filen ersätter studio.erase_person ur 062, den enda fil som har skrivit den. Tömningen ur 064 är en egen utlösare och körs som
-- förut. Inget annat ur 062, 064, 066 eller 067 ersätts. Filen behöver bara 061 och 062, och går att köra både före och efter de
-- andra. En fil med lägre nummer som kommer in senare får inte ersätta funktionen eller vyerna: i en ny databas körs den före.

-- Vyerna ----------------------------------------------------------------------------------------------------------

-- Scenversionerna som visar en person: dockan, filmen eller en stillbild som är personens. Spärrarna i 062 nekar redan en delad
-- stillbild. En pausad granne går inte att öppna igen, så det prövas här också. Ingen roll läser vyn, bara raderingen och vyn
-- nedan.
CREATE VIEW studio.person_scenes WITH (security_barrier = true) AS
SELECT d.person_id, s.scene_id, s.version AS scene_version
FROM studio.dealers d JOIN studio.scene_versions s ON d.id IN (s.dealer_id, s.film_dealer_id)
WHERE d.person_id IS NOT NULL
UNION
SELECT f.person_id, s.scene_id, s.version
FROM studio.person_files f JOIN studio.scene_versions s ON s.still_asset_id = f.asset_id
WHERE NOT EXISTS (
  SELECT FROM studio.dealers d WHERE d.id IN (s.dealer_id, s.film_dealer_id) AND d.person_id <> f.person_id);

-- Spelen som raderingen byter namn och adress på, hos alla bolag och i alla lägen. Ett nytt spel får scenens namn som förslag, och
-- scenen heter ofta som personen. Därför räknas varje version av en scen som har visat personen, också en senare med en annan
-- dealer, och en scen vars utkast nämner personens dealer. shown_now är spelen som visar personen nu, och de pausas. Namnen är
-- bolagens, så bara studion läser vyn, för Scouts utvecklare. Den får aldrig nå ett bolag.
CREATE VIEW studio.person_games WITH (security_barrier = true) AS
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
  WHERE d.person_id IS NOT NULL
) AS n
JOIN publish.games g ON g.id = n.game_id
JOIN identity.operators o ON o.id = g.operator_id;

-- Raderingen ------------------------------------------------------------------------------------------------------

-- Samma funktion som i 062, med tre ändringar. Scenerna och spelen läses ur vyerna ovan, så rutan och raderingen aldrig kan säga
-- olika. Varje spel byts, inte bara Scouts och de kryssade. Och varje bolag som har fått en av scenerna låses, också utan ett
-- sparat spel. Argument, svar och rättigheter är desamma.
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

  -- En scen töms när den senaste versionen visar personen, eller när utkastet nämner dealern. Har den bytt till en annan dealer
  -- byter den bara namn: utkastet och läget är någon annans. En scen som är tömd sedan förut är fast.
  UPDATE studio.scenes SET label = 'Raderad scen', draft = '{}', status = 'retired', erased_at = now(), revision = revision + 1
    WHERE erased_at IS NULL AND (
      id::text || ':' || (SELECT max(v.version) FROM studio.scene_versions v WHERE v.scene_id = scenes.id)::text = ANY (shown_versions)
      OR EXISTS (SELECT FROM unnest(person_dealers) AS i WHERE strpos(lower(draft::text), i::text) > 0));
  UPDATE studio.scenes SET label = 'Raderad scen', revision = revision + 1 WHERE id = ANY (named_scenes) AND erased_at IS NULL;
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

-- Sena jobb -------------------------------------------------------------------------------------------------------

-- Ett jobb kan gälla en person bara genom id:t i målet, till exempel dealer/<id>/3. only_active_person (062) ser inte det, så
-- jobbet gick in under raderingen, och raderingen fick vänta in det. Här läses målet på samma sätt som i erase_person: personens
-- id, eller en dealers. Samma regel och samma lås som i 062.
--
-- Undantagen är jobbet som raderar personen, och det som reder ut ett oklart köp: utan det blir raderingen aldrig klar.
CREATE FUNCTION studio.target_only_active_person() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  ids CONSTANT uuid[] := ARRAY(
    SELECT part::uuid FROM regexp_split_to_table(lower(NEW.target_key), '[/:]') AS part
    WHERE part ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$');
  target_dealers uuid[];
  target_persons uuid[];
  one uuid;
BEGIN
  IF cardinality(ids) = 0 OR NEW.kind IN ('radera-person', 'red-ut-kop') THEN
    RETURN NEW;
  END IF;
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Raden skrivs i READ COMMITTED' USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  target_dealers := ARRAY(SELECT d.id FROM studio.dealers d WHERE d.id = ANY (ids) ORDER BY d.id);
  target_persons := ARRAY(
    SELECT p.id FROM studio.persons p
    WHERE p.id = ANY (ids) OR p.id IN (SELECT d.person_id FROM studio.dealers d WHERE d.id = ANY (target_dealers))
    ORDER BY p.id);
  FOREACH one IN ARRAY target_persons LOOP
    PERFORM pg_advisory_xact_lock_shared(10, hashtext(one::text));
  END LOOP;
  FOREACH one IN ARRAY target_dealers LOOP
    PERFORM pg_advisory_xact_lock_shared(11, hashtext(one::text));
  END LOOP;
  -- En dealer kan ha fått sin person under väntan. Då låses också den, som i 062.
  FOR one IN
    SELECT DISTINCT d.person_id FROM studio.dealers d
    WHERE d.id = ANY (target_dealers) AND d.person_id IS NOT NULL AND d.person_id <> ALL (target_persons) ORDER BY 1
  LOOP
    PERFORM pg_advisory_xact_lock_shared(10, hashtext(one::text));
    target_persons := target_persons || one;
  END LOOP;
  IF EXISTS (SELECT FROM studio.persons p WHERE p.id = ANY (target_persons) AND p.status <> 'active') THEN
    RAISE EXCEPTION 'Personen raderas eller är raderad' USING ERRCODE = '23514', CONSTRAINT = 'only_active_person';
  END IF;
  RETURN NEW;
END $$;
-- Namnet kommer efter only_active_person: jobbets egen person låses före dealern i målet.
CREATE TRIGGER target_only_active_person BEFORE INSERT ON studio.jobs
  FOR EACH ROW EXECUTE FUNCTION studio.target_only_active_person();

REVOKE ALL ON FUNCTION studio.target_only_active_person() FROM PUBLIC;
