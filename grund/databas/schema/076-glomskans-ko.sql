-- Glömskans kö: spelare som har bett att bli glömda hos tjänsten Sprites. Spelservern skriver raden innan spelaren får sitt
-- svar, och skickar den tills Sprites säger att det är gjort. Därför överlever begäran en omstart och en tjänst som är nere.
--
-- Raden bär bara det som Sprites behöver. player_ref är spelarens avtryck hos Sprites, aldrig kontot, namnet eller adressen.
-- Den pekar inte på någon annan tabell: en spelare, ett bolag eller en dealer som tas bort ska ändå bli glömd.
CREATE TABLE play.forget_requests (
  player_ref text NOT NULL CHECK (player_ref ~ '^[0-9a-f]{64}$'),
  -- dealer: hos en dealer i ett bolag. player: överallt.
  kind text NOT NULL CHECK (kind IN ('dealer', 'player')),
  operator_id uuid,
  dealer_id uuid,
  requested_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  -- Tomt när Sprites har sagt att det är gjort.
  next_attempt_at timestamptz,
  -- När Sprites sade det. Varje server läser de nyaste, för bordet behöver en ny bild efter glömskan. Raden tas bort en kort stund
  -- efter den här tiden.
  done_at timestamptz,
  CONSTRAINT forget_requests_done CHECK ((next_attempt_at IS NULL) = (done_at IS NOT NULL)),
  CONSTRAINT forget_requests_kind CHECK (
    (kind = 'dealer') = (operator_id IS NOT NULL) AND (kind = 'dealer') = (dealer_id IS NOT NULL)
  ),
  -- Högst en rad per spelare och slag, och per dealer. Ett tomt bolag är lika med ett annat tomt bolag.
  CONSTRAINT forget_requests_one_each UNIQUE NULLS NOT DISTINCT (player_ref, operator_id, dealer_id)
);

-- Den äldsta skickas först, och varje server läser de nyaste.
CREATE INDEX forget_requests_by_time ON play.forget_requests (requested_at);
