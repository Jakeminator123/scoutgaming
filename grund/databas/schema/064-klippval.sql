-- Klippkorten och klippvalen, lugn och öppna nivåer i schemat, raderingens tömning av dem och äldre spelversioner i bruk.
--
-- Filen ersätter ingen vy. Ur 062 byter den spärren på filmdealerns klipp och tar bort dess funktion, och inget annat. Den rör
-- inget ur 066 eller 067. Den behöver 060 och 062, och går att köra både före och efter 066 och 067: i en ny databas körs den
-- före, i en äldre efter.
--
-- Ingen av tabellerna pekar på en fil. sha256 är källans avtryck, ett minne som ligger kvar när filen är borta.

-- Korten ----------------------------------------------------------------------------------------------------------

-- En rad per dealer och klippkort, när ägaren har skrivit något. Direktivet överlever att klippets filer byts. Därför finns
-- här inget avtryck, ingen pekare till ett klipp och ingen version av ankaret.
CREATE TABLE studio.clip_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dealer_id uuid NOT NULL REFERENCES studio.dealers (id),
  action text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 80),
  seat integer CHECK (seat BETWEEN 1 AND 7),
  hand integer CHECK (hand BETWEEN 1 AND 4),
  card integer CHECK (card >= 1),
  direction text CHECK (direction IN ('ut', 'in')),
  start_anchor text NOT NULL CHECK (char_length(start_anchor) BETWEEN 1 AND 40),
  end_anchor text NOT NULL CHECK (char_length(end_anchor) BETWEEN 1 AND 40),
  description text CHECK (char_length(description) BETWEEN 1 AND 500),
  mood text CHECK (char_length(mood) BETWEEN 1 AND 40),
  calm boolean NOT NULL DEFAULT false,
  revision bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
  -- Ett tomt mål är lika med ett annat tomt mål.
  CONSTRAINT clip_cards_one_per_card
    UNIQUE NULLS NOT DISTINCT (dealer_id, action, seat, hand, card, direction, start_anchor, end_anchor)
);

-- Valen -----------------------------------------------------------------------------------------------------------

-- En rad per klipp som ägaren har tagit ställning till: en rörelses version eller ett filmklipp. Fälten från choice till mood
-- betyder detsamma som i de frysta tabellerna (060). En tom beskrivning eller stämning betyder kortets. resting är vilande.
CREATE TABLE studio.clip_choices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dealer_id uuid NOT NULL REFERENCES studio.dealers (id),
  motion_id uuid,
  motion_version integer,
  clip_id uuid,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  action text CHECK (char_length(action) BETWEEN 1 AND 80),
  seat integer CHECK (seat BETWEEN 1 AND 7),
  hand integer CHECK (hand BETWEEN 1 AND 4),
  card integer CHECK (card >= 1),
  direction text CHECK (direction IN ('ut', 'in')),
  start_anchor text CHECK (char_length(start_anchor) BETWEEN 1 AND 40),
  end_anchor text CHECK (char_length(end_anchor) BETWEEN 1 AND 40),
  choice text NOT NULL CHECK (choice IN ('forval', 'variant', 'bortvald')),
  frequency text CHECK (frequency IN ('sallan', 'ibland', 'ofta')),
  steerable boolean NOT NULL DEFAULT false,
  suffix text CHECK (suffix ~ '^[a-z0-9-]{1,40}$'),
  description text CHECK (char_length(description) BETWEEN 1 AND 500),
  mood text CHECK (char_length(mood) BETWEEN 1 AND 40),
  resting boolean NOT NULL DEFAULT false,
  withdrawn_at timestamptz,
  withdrawn_by uuid REFERENCES identity.accounts (id),
  removed_at timestamptz,
  removed_by uuid REFERENCES identity.accounts (id),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
  -- Högst en rad per dealer och klipp. Kolumnernas ordning gör att nycklarna nedan också har index.
  CONSTRAINT clip_choices_one_per_motion UNIQUE (motion_id, motion_version, dealer_id),
  CONSTRAINT clip_choices_one_per_clip UNIQUE (clip_id, dealer_id),
  CONSTRAINT clip_choices_motion_version FOREIGN KEY (motion_id, motion_version)
    REFERENCES studio.motion_versions (motion_id, version),
  -- Ett filmklipp hör till samma dealer.
  CONSTRAINT clip_choices_clip FOREIGN KEY (clip_id, dealer_id) REFERENCES studio.film_clips (id, dealer_id),
  CONSTRAINT clip_choices_one_source CHECK (
    num_nulls(motion_id, motion_version) IN (0, 2) AND num_nonnulls(motion_id, clip_id) = 1
  ),
  -- Ett klipp utan plats har inget kort att spelas på.
  CONSTRAINT clip_choices_place_whole CHECK (
    num_nulls(action, start_anchor, end_anchor) IN (0, 3)
      AND (action IS NOT NULL OR num_nonnulls(seat, hand, card, direction) = 0 AND choice = 'bortvald')
  ),
  CONSTRAINT clip_choices_only_variant CHECK (choice = 'variant' OR num_nonnulls(frequency, suffix) = 0),
  CONSTRAINT clip_choices_withdrawn_whole CHECK (num_nulls(withdrawn_at, withdrawn_by) IN (0, 2)),
  CONSTRAINT clip_choices_removed_whole CHECK (num_nulls(removed_at, removed_by) IN (0, 2)),
  CONSTRAINT clip_choices_removed_is_empty CHECK (removed_at IS NULL OR num_nonnulls(description, mood, suffix) = 0)
);
-- Två klipp kan dela fil, så avtrycket är inte unikt.
CREATE INDEX clip_choices_sha256 ON studio.clip_choices (dealer_id, sha256);
-- Högst ett förval per dealer och kort, också bland vilande och tillbakadragna. Den som byter ändrar det gamla först.
CREATE UNIQUE INDEX clip_choices_one_default
  ON studio.clip_choices (dealer_id, action, seat, hand, card, direction, start_anchor, end_anchor) NULLS NOT DISTINCT
  WHERE choice = 'forval' AND removed_at IS NULL;

-- Raderat är slutgiltigt. Raden ligger kvar som minne av avtrycket och går inte att väcka.
CREATE TRIGGER clip_choice_removed_is_final BEFORE UPDATE ON studio.clip_choices
  FOR EACH ROW WHEN (OLD.removed_at IS NOT NULL) EXECUTE FUNCTION ops.append_only();

-- Samma spärrar som dealerns andra rader (062): en ny rad kräver en aktiv person, och efter raderingen är raden fast.
CREATE TRIGGER only_active_person BEFORE INSERT ON studio.clip_cards
  FOR EACH ROW EXECUTE FUNCTION studio.only_active_person();
CREATE TRIGGER only_active_person BEFORE INSERT ON studio.clip_choices
  FOR EACH ROW EXECUTE FUNCTION studio.only_active_person();
-- Rörelsen är paketets eller hör till samma person, som för bakningarna. Annars töms inte texten om den när personen raderas.
CREATE TRIGGER file_person_follows_dealer BEFORE INSERT ON studio.clip_choices
  FOR EACH ROW EXECUTE FUNCTION studio.file_person_follows_dealer();
CREATE TRIGGER erased_is_final BEFORE UPDATE ON studio.clip_cards
  FOR EACH ROW EXECUTE FUNCTION studio.erased_is_final();
CREATE TRIGGER erased_is_final BEFORE UPDATE ON studio.clip_choices
  FOR EACH ROW EXECUTE FUNCTION studio.erased_is_final();

-- Schemats rader --------------------------------------------------------------------------------------------------

-- calm är detsamma som i film_dealer_clips: bara det lugna spelas medan en spelare väljer. Nivåerna är öppna uppåt.
ALTER TABLE studio.motion_schedule_items
  ADD COLUMN calm boolean NOT NULL DEFAULT false,
  DROP CONSTRAINT motion_schedule_items_level_check,
  ADD CONSTRAINT motion_schedule_items_level_check CHECK (level >= 1);

-- En dealers eget schema har dealerns id. Raden får klippets eller kortets texter när scenen läggs ut, och det får också
-- filmdealerns klipp. Raderingen får tömma just de tre, i båda tabellerna. Allt annat är fast som förut. Ingen roll har rätten,
-- bara raderingen.
CREATE FUNCTION studio.frozen_texts_are_fixed() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  texts CONSTANT text[] := ARRAY['description', 'mood', 'suffix'];
BEGIN
  IF TG_OP = 'UPDATE' AND to_jsonb(NEW) <> to_jsonb(OLD) AND to_jsonb(NEW) - texts = to_jsonb(OLD) - texts
      AND coalesce(NEW.description, OLD.description) IS NOT DISTINCT FROM OLD.description
      AND coalesce(NEW.mood, OLD.mood) IS NOT DISTINCT FROM OLD.mood
      AND coalesce(NEW.suffix, OLD.suffix) IS NOT DISTINCT FROM OLD.suffix THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Raden är fast' USING ERRCODE = '23514', CONSTRAINT = 'append_only';
END $$;
DROP TRIGGER append_only ON studio.motion_schedule_items;
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.motion_schedule_items
  FOR EACH ROW EXECUTE FUNCTION studio.frozen_texts_are_fixed();
-- Spärren ur 062 släppte bara beskrivningen. Ingen annan använder dess funktion.
DROP TRIGGER append_only ON studio.film_dealer_clips;
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.film_dealer_clips
  FOR EACH ROW EXECUTE FUNCTION studio.frozen_texts_are_fixed();
DROP FUNCTION studio.film_dealer_clip_is_fixed();

-- Schemat har ingen dealer_id, så only_active_person ur 062 ser inte vems det är. Samma regel och samma lås, med dealern hittad
-- genom schemats id. Ett schema som ingen dealer äger går igenom orört. Argumentet är kolumnen med schemats id.
CREATE FUNCTION studio.schedule_only_active_person() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  dealer uuid;
  dealer_person uuid;
  linked uuid;
BEGIN
  SELECT d.id, d.person_id INTO dealer, dealer_person FROM studio.dealers d WHERE d.id = (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
  IF dealer IS NULL THEN
    RETURN NEW;
  END IF;
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Raden skrivs i READ COMMITTED' USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  IF dealer_person IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock_shared(10, hashtext(dealer_person::text));
  END IF;
  PERFORM pg_advisory_xact_lock_shared(11, hashtext(dealer::text));
  -- Dealern kan ha fått sin person under väntan.
  SELECT d.person_id INTO linked FROM studio.dealers d WHERE d.id = dealer;
  IF linked IS DISTINCT FROM dealer_person THEN
    PERFORM pg_advisory_xact_lock_shared(10, hashtext(linked::text));
  END IF;
  IF EXISTS (SELECT FROM studio.persons p WHERE p.id = linked AND p.status <> 'active') THEN
    RAISE EXCEPTION 'Personen raderas eller är raderad' USING ERRCODE = '23514', CONSTRAINT = 'only_active_person';
  END IF;
  RETURN NEW;
END $$;
-- Namnet kommer före scene_locks_schedule: personen och dealern låses före schemats version.
CREATE TRIGGER only_active_person BEFORE INSERT ON studio.motion_schedules
  FOR EACH ROW EXECUTE FUNCTION studio.schedule_only_active_person('id');
CREATE TRIGGER only_active_person BEFORE INSERT ON studio.motion_schedule_items
  FOR EACH ROW EXECUTE FUNCTION studio.schedule_only_active_person('schedule_id');

-- Raderingen av en person -----------------------------------------------------------------------------------------

-- studio.erase_person (062) sätter läget erased sist, i samma transaktion som den tömmer resten. Då töms också texterna här.
-- Raden är ännu inte ändrad när utlösaren kör (BEFORE), så erased_is_final släpper igenom det.
-- Korten och valen töms också där de ser tomma ut: någon kan just nu skriva i raden, och då väntar tömningen.
CREATE FUNCTION studio.erase_clip_texts() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  person_dealers CONSTANT uuid[] := ARRAY(SELECT d.id FROM studio.dealers d WHERE d.person_id = NEW.id);
BEGIN
  UPDATE studio.clip_cards SET description = NULL, mood = NULL, revision = revision + 1
    WHERE dealer_id = ANY (person_dealers);
  UPDATE studio.clip_choices SET description = NULL, mood = NULL, suffix = NULL, revision = revision + 1
    WHERE removed_at IS NULL AND dealer_id = ANY (person_dealers);
  UPDATE studio.motion_schedule_items SET description = NULL, mood = NULL, suffix = NULL
    WHERE num_nonnulls(description, mood, suffix) > 0 AND schedule_id = ANY (person_dealers);
  -- Beskrivningen har erase_person redan tömt.
  UPDATE studio.film_dealer_clips SET mood = NULL, suffix = NULL
    WHERE num_nonnulls(mood, suffix) > 0 AND dealer_id = ANY (person_dealers);
  RETURN NEW;
END $$;
-- Utan erased_at nekar persons_erased_at_when_erased raden, så då behövs ingen tömning. Namnet kommer efter
-- person_status_lock, som låser personen.
CREATE TRIGGER person_texts_erased BEFORE UPDATE OF status ON studio.persons
  FOR EACH ROW WHEN (NEW.status = 'erased' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.erased_at IS NOT NULL)
  EXECUTE FUNCTION studio.erase_clip_texts();

-- Äldre spelversioner i bruk --------------------------------------------------------------------------------------

-- Vilka äldre versioner av spelen i listan som ett bord eller en oavgjord runda fortfarande använder. Studion når inte play,
-- så funktionen kör med ägarens rätt och svarar bara med spel och version: inget om bord, spelare eller pengar.
-- Ett borttaget spel visar ingen version. Dess stilla bord räknas därför inte, men varje oavgjord runda gör det.
CREATE INDEX rounds_unsettled_game ON play.rounds (game_id) WHERE settled_at IS NULL;

CREATE FUNCTION publish.older_versions_in_use(games uuid[]) RETURNS TABLE (game_id uuid, game_version integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT t.game_id, t.game_version
  FROM publish.games g JOIN play.tables t ON t.game_id = g.id
  WHERE g.id = ANY (older_versions_in_use.games) AND g.status <> 'removed' AND t.game_version < g.current_version
  UNION
  SELECT r.game_id, r.game_version
  FROM publish.games g JOIN play.rounds r ON r.game_id = g.id
  WHERE g.id = ANY (older_versions_in_use.games) AND r.settled_at IS NULL
    AND (g.status = 'removed' OR r.game_version < g.current_version)
$$;

REVOKE ALL ON FUNCTION publish.older_versions_in_use(uuid[]) FROM PUBLIC;
