-- Källhanden: handen som en delning tar sitt kort från, när det inte är handen närmast före.
--
-- Tomt betyder den vanliga vägen, alltså handen närmast före. Den skrivs aldrig ut, så ingen väg finns två gånger. Kolumnen
-- är därför bara ifylld på en delning till hand 3 eller 4. Varje rad som finns är tom och ändras inte: ett låst schema, ett
-- kort och ett val betyder detsamma som förut.
--
-- hand och action får vara tomma. Regeln svarar därför alltid ja eller nej: ett okänt svar hade släppt igenom raden.
--
-- Scenen läses av spelborden medan filen körs. Den ger därför upp efter tre sekunder om en tabell är upptagen, i stället för
-- att hålla dem som läser bakom sig i kön. Då är inget sparat, och installationen körs igen.
SET LOCAL lock_timeout = '3s';

ALTER TABLE studio.motions
  ADD COLUMN source_hand integer CHECK (source_hand BETWEEN 1 AND 3),
  ADD CONSTRAINT motions_source_hand_on_split
    CHECK (source_hand IS NULL OR coalesce(action = 'dela' AND source_hand < hand - 1, false));

ALTER TABLE studio.motion_schedule_items
  ADD COLUMN source_hand integer CHECK (source_hand BETWEEN 1 AND 3),
  ADD CONSTRAINT motion_schedule_items_source_hand_on_split
    CHECK (source_hand IS NULL OR coalesce(action = 'dela' AND source_hand < hand - 1, false));

ALTER TABLE studio.film_clips
  ADD COLUMN source_hand integer CHECK (source_hand BETWEEN 1 AND 3),
  ADD CONSTRAINT film_clips_source_hand_on_split
    CHECK (source_hand IS NULL OR coalesce(action = 'dela' AND source_hand < hand - 1, false));

-- De två unika nycklarna ur 064, med källhanden sist. Tomt är lika med tomt, så inga två rader som var olika blir lika.
ALTER TABLE studio.clip_cards
  ADD COLUMN source_hand integer CHECK (source_hand BETWEEN 1 AND 3),
  ADD CONSTRAINT clip_cards_source_hand_on_split
    CHECK (source_hand IS NULL OR coalesce(action = 'dela' AND source_hand < hand - 1, false)),
  DROP CONSTRAINT clip_cards_one_per_card,
  ADD CONSTRAINT clip_cards_one_per_card
    UNIQUE NULLS NOT DISTINCT (dealer_id, action, seat, hand, card, direction, start_anchor, end_anchor, source_hand);

ALTER TABLE studio.clip_choices
  ADD COLUMN source_hand integer CHECK (source_hand BETWEEN 1 AND 3),
  ADD CONSTRAINT clip_choices_source_hand_on_split
    CHECK (source_hand IS NULL OR coalesce(action = 'dela' AND source_hand < hand - 1, false));
DROP INDEX studio.clip_choices_one_default;
CREATE UNIQUE INDEX clip_choices_one_default
  ON studio.clip_choices (dealer_id, action, seat, hand, card, direction, start_anchor, end_anchor, source_hand) NULLS NOT DISTINCT
  WHERE choice = 'forval' AND removed_at IS NULL;
