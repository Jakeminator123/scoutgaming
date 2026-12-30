-- Uppladdningstillstånd: vem får lägga upp exakt vilken fil, och till när.
-- Raden sparas innan leverantören ger en nyckel. Raderingen i etapp 6 väntar tills sista tillståndet för sökvägen har gått ut.
CREATE TABLE studio.upload_permits (
  -- Blir filens id i studio.assets.
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  path text NOT NULL UNIQUE CHECK (char_length(path) <= 1024),
  kind text NOT NULL CHECK (kind IN ('personer', 'dockor', 'rorelser', 'bord', 'bakgrunder', 'scener', 'filmklipp')),
  person_id uuid REFERENCES studio.persons (id),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  bytes bigint NOT NULL CHECK (bytes BETWEEN 1 AND 1073741824),
  content_type text NOT NULL CHECK (content_type ~ '^[a-z0-9.+-]+/[a-z0-9.+-]+$'),
  created_by uuid NOT NULL REFERENCES identity.accounts (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  finished_at timestamptz,
  -- Sökvägen bär slag, id och avtryck, så ett tillstånd kan aldrig gälla en annan fil.
  CONSTRAINT upload_permits_path_is_own CHECK (starts_with(path, kind || '/' || id::text || '/' || sha256 || '.')),
  CONSTRAINT upload_permits_person_named CHECK (kind <> 'personer' OR person_id IS NOT NULL),
  CONSTRAINT upload_permits_expires_later CHECK (expires_at > created_at)
);
CREATE INDEX upload_permits_person ON studio.upload_permits (person_id);

-- En persons fil får aldrig ligga i det publika lagret, och inte i repot som också är publikt.
ALTER TABLE studio.assets
  ADD CONSTRAINT assets_person_private CHECK (store = 'blob' OR (person_id IS NULL AND kind <> 'personer'));
