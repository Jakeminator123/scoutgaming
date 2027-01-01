-- När scenen senast sparades. Studions första sida visar det senaste arbetet först, och created_at säger bara när scenen skapades.
--
-- Scenerna som finns får created_at. Värdet sätts genom ALTER TABLE, som i 060, eftersom en UPDATE nekas för en scen som är
-- tömd (erased_is_final i 062). Därför läggs kolumnen till tom och får sitt värde i nästa sats.
ALTER TABLE studio.scenes ADD COLUMN saved_at timestamptz;
ALTER TABLE studio.scenes
  ALTER COLUMN saved_at TYPE timestamptz USING created_at,
  ALTER COLUMN saved_at SET DEFAULT now(),
  ALTER COLUMN saved_at SET NOT NULL;
