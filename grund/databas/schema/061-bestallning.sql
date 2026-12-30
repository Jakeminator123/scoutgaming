-- Beställningen: studio.orders, jobbens beställning, person och mål, arbetarnas mappar, och köp per dealer.
--
-- Filen bär kontraktet och inget mer. Den prövar jobbets och köpets person. Beställningens person, och att en person är
-- aktiv, prövas inte här: det hör till filen person (6.3-F1). Köpens tak räknas av köpspärren (6.4-F5).
--
-- Personen prövas när raden skrivs. Får dealern sin person efteråt står raden kvar utan. Den som söker allt om en person
-- går därför också genom dealern: köpen genom dealer_id, och jobben genom beställningens dealer.

-- Köpen och taken får kolumner som måste ha ett värde. Finns en rad gissas inget: filen faller och inget sparas. Koden är
-- P0001, eftersom installationen bara visar texten då. Texten säger vilken tabell det är, aldrig vad raden innehåller.
DO $$
BEGIN
  IF EXISTS (SELECT FROM studio.purchases) THEN
    RAISE EXCEPTION 'studio.purchases har rader. Filen 061 kräver att tabellen är tom.';
  END IF;
  IF EXISTS (SELECT FROM studio.purchase_limits) THEN
    RAISE EXCEPTION 'studio.purchase_limits har rader. Filen 061 kräver att tabellen är tom.';
  END IF;
END $$;

-- Beställningen ---------------------------------------------------------------------------------------------------

-- request_key gör att två klick ger en beställning. number är det nummer som människor säger. Det kan ha luckor, eftersom
-- en krock på request_key förbrukar ett. method är sättet, i samma form som jobs.kind, och listan över sätt står i koden.
CREATE TABLE studio.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number bigint GENERATED ALWAYS AS IDENTITY,
  request_key uuid NOT NULL,
  dealer_id uuid NOT NULL REFERENCES studio.dealers (id),
  person_id uuid REFERENCES studio.persons (id),
  method text NOT NULL CHECK (method ~ '^[a-z][a-z0-9-]{0,39}$'),
  recipe jsonb NOT NULL CHECK (jsonb_typeof(recipe) = 'object' AND char_length(recipe::text) <= 16384),
  -- Den enda fria texten. Den står för sig, så att raderingen av en person kan tömma den.
  note text CHECK (char_length(note) BETWEEN 1 AND 500),
  plan_hash text NOT NULL CHECK (plan_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid NOT NULL REFERENCES identity.accounts (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT orders_number_key UNIQUE (number),
  CONSTRAINT orders_request_key UNIQUE (request_key)
);
CREATE INDEX orders_dealer ON studio.orders (dealer_id);
CREATE INDEX orders_person ON studio.orders (person_id);

CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.orders
  FOR EACH ROW EXECUTE FUNCTION ops.append_only('note');
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.orders
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();

-- Jobben ----------------------------------------------------------------------------------------------------------

-- target_key är det som jobbet gör, till exempel en dealers version. Två jobb av samma slag med samma mål är aldrig köade
-- eller igång samtidigt. Ett jobb utan mål prövas inte.
ALTER TABLE studio.jobs
  ADD COLUMN order_id uuid REFERENCES studio.orders (id),
  ADD COLUMN person_id uuid REFERENCES studio.persons (id),
  ADD COLUMN target_key text CHECK (target_key ~ '^[A-Za-z0-9._:/-]{1,200}$');
CREATE INDEX jobs_order ON studio.jobs (order_id);
CREATE INDEX jobs_person ON studio.jobs (person_id);
CREATE UNIQUE INDEX jobs_active_target ON studio.jobs (kind, target_key) WHERE status IN ('queued', 'running');

-- Ett jobb ur en beställning har samma person som beställningens dealer, annars missar raderingen jobbet och dess mappar.
-- FOR SHARE gör att dealern inte kan få sin person medan jobbet sparas. Ett jobb utan beställning har ingen dealer att
-- jämföras med. Finns beställningen inte nekar nyckeln.
CREATE FUNCTION studio.job_person_follows_dealer() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  dealer_person uuid;
BEGIN
  SELECT d.person_id INTO dealer_person
    FROM studio.orders o JOIN studio.dealers d ON d.id = o.dealer_id WHERE o.id = NEW.order_id FOR SHARE OF d;
  IF FOUND AND NEW.person_id IS DISTINCT FROM dealer_person THEN
    RAISE EXCEPTION 'Jobbets person är inte dealerns'
      USING ERRCODE = '23514', CONSTRAINT = 'job_person_follows_dealer';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER job_person_follows_dealer BEFORE INSERT OR UPDATE OF order_id, person_id ON studio.jobs
  FOR EACH ROW EXECUTE FUNCTION studio.job_person_follows_dealer();

-- Vilka arbetare som har haft ett jobbs filer på sin disk. jobs.worker_id räcker inte: den skrivs över när en annan
-- arbetare tar om jobbet. opened_at är första gången. Tar samma arbetare om jobbet blir cleared_at tom igen.
CREATE TABLE studio.job_workdirs (
  job_id uuid NOT NULL REFERENCES studio.jobs (id),
  worker_id text NOT NULL CHECK (worker_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
  opened_at timestamptz NOT NULL DEFAULT now(),
  cleared_at timestamptz,
  PRIMARY KEY (job_id, worker_id),
  CONSTRAINT job_workdirs_cleared_after_opened CHECK (cleared_at >= opened_at)
);

-- Klippet vet vilken beställning det kom ur. Raden är fast, så numret skrivs när klippet läggs in.
ALTER TABLE studio.film_clips ADD COLUMN order_id uuid REFERENCES studio.orders (id);
CREATE INDEX film_clips_order ON studio.film_clips (order_id);

-- Köpen -----------------------------------------------------------------------------------------------------------

-- Ett köp hör till en dealer. Personen är tom bara om dealern saknade person när köpet skrevs. provider_erased_at och
-- provider_erasure är beviset för att leverantören har raderat det köpta. De finns bara ihop, och aldrig med en tid före
-- köpets slut. Tiden är vår: när vi fick svaret, inte klockan hos leverantören.
ALTER TABLE studio.purchases
  ADD COLUMN dealer_id uuid NOT NULL REFERENCES studio.dealers (id),
  ADD COLUMN provider_erased_at timestamptz,
  ADD COLUMN provider_erasure jsonb CHECK (
    jsonb_typeof(provider_erasure) = 'object' AND char_length(provider_erasure::text) <= 16384
  ),
  ALTER COLUMN person_id DROP NOT NULL,
  ADD CONSTRAINT purchases_erasure_whole CHECK ((provider_erased_at IS NULL) = (provider_erasure IS NULL)),
  ADD CONSTRAINT purchases_erasure_after_finish CHECK (
    provider_erased_at IS NULL OR (finished_at IS NOT NULL AND provider_erased_at >= finished_at)
  );
CREATE INDEX purchases_dealer ON studio.purchases (dealer_id);

-- Ett köp utan person för en dealer som har en hittas aldrig av raderingen. FOR SHARE gör att dealern inte kan få sin
-- person medan köpet sparas. Finns dealern inte nekar nyckeln.
CREATE FUNCTION studio.purchase_person_follows_dealer() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  dealer_person uuid;
BEGIN
  SELECT d.person_id INTO dealer_person FROM studio.dealers d WHERE d.id = NEW.dealer_id FOR SHARE;
  IF FOUND AND NEW.person_id IS DISTINCT FROM dealer_person THEN
    RAISE EXCEPTION 'Köpets person är inte dealerns'
      USING ERRCODE = '23514', CONSTRAINT = 'purchase_person_follows_dealer';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER purchase_person_follows_dealer BEFORE INSERT OR UPDATE OF dealer_id, person_id ON studio.purchases
  FOR EACH ROW EXECUTE FUNCTION studio.purchase_person_follows_dealer();

-- Köpet gäller samma dealer och person som jobbet. Annars kan ett köp för en person stå på en dealer utan person, och då
-- hittar raderingen det varken genom personen eller genom dealern. Ett jobb som saknar person kan ha skrivits innan
-- dealern fick sin, och då räcker det att köpet har dealerns. Jobbets fält ändras aldrig av någon roll, så inget låses.
CREATE FUNCTION studio.purchase_follows_job() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (
    SELECT FROM studio.jobs j LEFT JOIN studio.orders o ON o.id = j.order_id
    WHERE j.id = NEW.job_id AND (o.dealer_id <> NEW.dealer_id OR j.person_id IS NOT NULL AND j.person_id IS DISTINCT FROM NEW.person_id)
  ) THEN
    RAISE EXCEPTION 'Köpets dealer eller person är inte jobbets'
      USING ERRCODE = '23514', CONSTRAINT = 'purchase_follows_job';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER purchase_follows_job BEFORE INSERT OR UPDATE OF job_id, dealer_id, person_id ON studio.purchases
  FOR EACH ROW EXECUTE FUNCTION studio.purchase_follows_job();

CREATE TRIGGER purchase_erasure_is_final BEFORE UPDATE OF provider_erased_at, provider_erasure ON studio.purchases
  FOR EACH ROW EXECUTE FUNCTION ops.set_once('provider_erased_at', 'provider_erasure');

-- Taken -----------------------------------------------------------------------------------------------------------

-- approver_id är kontot som får säga ja till ett köp hos leverantören. Bara ett kommando skriver raden. Studion har
-- UPDATE på revision, för att kunna låsa raden med FOR UPDATE, och spärren nekar den som bara ändrar numret. Den gäller
-- alla, också kommandot: varje ändring syns som ett nytt nummer.
ALTER TABLE studio.purchase_limits
  ADD COLUMN approver_id uuid NOT NULL REFERENCES identity.accounts (id);

CREATE FUNCTION studio.purchase_limit_revision() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.provider <> OLD.provider OR NEW.revision <> OLD.revision + 1
      OR (NEW.per_purchase, NEW.per_day, NEW.approver_id)
        IS NOT DISTINCT FROM (OLD.per_purchase, OLD.per_day, OLD.approver_id) THEN
    RAISE EXCEPTION 'En ändring av taket eller kontot höjer numret med ett'
      USING ERRCODE = '23514', CONSTRAINT = 'purchase_limit_revision';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER purchase_limit_revision BEFORE UPDATE ON studio.purchase_limits
  FOR EACH ROW EXECUTE FUNCTION studio.purchase_limit_revision();
