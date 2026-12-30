-- En rörelse kan också vara justerad: ägaren har flyttat handen, armbågen eller blicken i en annan rörelse. Receptet
-- ligger i rörelsens fil. Ett filmklipp går inte att justera, så regeln för studio.film_clips är som förut.
ALTER TABLE studio.motion_versions
  DROP CONSTRAINT motion_versions_derived_by_check,
  ADD CONSTRAINT motion_versions_derived_by_check CHECK (derived_by IN ('flyttat-kort', 'baklanges', 'justerad'));
