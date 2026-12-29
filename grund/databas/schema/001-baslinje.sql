-- Grundschemat, version 1: fem scheman, 49 tabeller, vyn studio.scene_files, spärrarna och raden för Scout.
-- installera() kör filen i en transaktion och skriver raden i ops.schema_migrations. Filen har därför varken
-- BEGIN eller COMMIT. Rättigheterna står i ../roller/03-rattigheter.sql, aldrig här.
--
-- Belopp slutar på _minor och är hela ören i bigint. Högsta beloppet är det största heltal som JavaScript
-- återger exakt. Kolumner som slutar på _by och actor_id pekar på ett konto. Konton raderas aldrig, de stängs.
-- Spärrarnas namn når koden som Lagringsfel.regel. Byt dem inte utan att byta där de läses.

CREATE SCHEMA identity;
CREATE SCHEMA play;
CREATE SCHEMA publish;
CREATE SCHEMA studio;
CREATE SCHEMA ops;

-- identity: konton och sessioner ---------------------------------------------------------------------------------

CREATE TABLE identity.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL CHECK (role IN ('admin', 'chief', 'developer', 'operator', 'player')),
  display_name text NOT NULL CHECK (
    char_length(display_name) BETWEEN 2 AND 40 AND display_name = btrim(display_name) AND display_name !~ '[[:cntrl:]]'
  ),
  locale text CHECK (locale IN ('sv', 'en')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked', 'closed')),
  password_salt text CHECK (password_salt ~ '^[0-9a-f]{32}$'),
  password_hash text CHECK (password_hash ~ '^[0-9a-f]{128}$'),
  -- En session bär epoken den skapades med och gäller bara så länge den är kontots.
  epoch bigint NOT NULL DEFAULT 1,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CONSTRAINT accounts_password_pair CHECK ((password_salt IS NULL) = (password_hash IS NULL)),
  CONSTRAINT accounts_closed_at_when_closed CHECK ((status = 'closed') = (closed_at IS NOT NULL))
);

CREATE TABLE identity.account_logins (
  name_key text PRIMARY KEY CHECK (
    char_length(name_key) BETWEEN 1 AND 254 AND name_key = lower(name_key) AND name_key !~ '[[:cntrl:][:space:]]'
  ),
  account_id uuid NOT NULL REFERENCES identity.accounts (id),
  kind text NOT NULL CHECK (kind IN ('name', 'email')),
  CONSTRAINT account_logins_email_form CHECK (kind <> 'email' OR name_key ~ '^[^@]+@[^@]+$')
);
CREATE INDEX account_logins_account ON identity.account_logins (account_id);

CREATE TABLE identity.account_tokens (
  digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  account_id uuid NOT NULL UNIQUE REFERENCES identity.accounts (id),
  kind text NOT NULL CHECK (kind IN ('invite', 'reset')),
  expires_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES identity.accounts (id)
);

CREATE TABLE identity.sessions (
  digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  account_id uuid NOT NULL REFERENCES identity.accounts (id),
  surface text NOT NULL CHECK (surface IN ('scout', 'operator', 'player')),
  epoch bigint NOT NULL,
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_account ON identity.sessions (account_id);
CREATE INDEX sessions_expires ON identity.sessions (expires_at);

CREATE TABLE identity.login_attempts (
  key_digest text PRIMARY KEY CHECK (key_digest ~ '^[0-9a-f]{64}$'),
  failures integer NOT NULL CHECK (failures >= 0),
  window_started_at timestamptz NOT NULL,
  blocked_until timestamptz
);
CREATE INDEX login_attempts_window ON identity.login_attempts (window_started_at);

-- identity: bolag, medlemskap och journal ------------------------------------------------------------------------

CREATE TABLE identity.operators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$' AND char_length(slug) <= 63),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120 AND name = btrim(name) AND name !~ '[[:cntrl:]]'),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'removed')),
  is_house boolean NOT NULL DEFAULT false,
  default_currency char(3) NOT NULL CHECK (default_currency ~ '^[A-Z]{3}$'),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Scout stängs inte av och tas inte bort.
  CONSTRAINT operators_house_is_active CHECK (NOT is_house OR status = 'active')
);
CREATE UNIQUE INDEX operators_one_house ON identity.operators (is_house) WHERE is_house;

CREATE TABLE identity.operator_memberships (
  operator_id uuid NOT NULL REFERENCES identity.operators (id),
  account_id uuid NOT NULL REFERENCES identity.accounts (id),
  role text NOT NULL CHECK (role IN ('admin', 'member')),
  status text NOT NULL CHECK (status IN ('invited', 'active', 'suspended')),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (operator_id, account_id)
);
CREATE INDEX operator_memberships_account ON identity.operator_memberships (account_id);

-- operator_id är tomt för Scouts egna åtgärder. Listan över handlingar ägs av grund/bolag, här prövas bara formen.
CREATE TABLE identity.journal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  operator_id uuid REFERENCES identity.operators (id),
  actor_id uuid NOT NULL REFERENCES identity.accounts (id),
  action text NOT NULL CHECK (action ~ '^[a-z][a-z0-9_-]*([.][a-z][a-z0-9_-]*)+$' AND char_length(action) <= 80),
  subject_kind text NOT NULL CHECK (subject_kind ~ '^[a-z][a-z0-9_-]{0,39}$'),
  subject_id text NOT NULL CHECK (char_length(subject_id) BETWEEN 1 AND 200),
  revision_before bigint CHECK (revision_before >= 1),
  revision_after bigint CHECK (revision_after >= 1),
  detail jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(detail) = 'object' AND char_length(detail::text) <= 16384),
  request_id uuid
);
CREATE INDEX journal_operator ON identity.journal (operator_id, id);
CREATE INDEX journal_subject ON identity.journal (subject_kind, subject_id, id);

-- studio: personer och filer -------------------------------------------------------------------------------------

CREATE TABLE studio.persons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{0,62}$'),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'erasing', 'erased')),
  created_by uuid NOT NULL REFERENCES identity.accounts (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  erased_at timestamptz,
  CONSTRAINT persons_erased_at_when_erased CHECK ((status = 'erased') = (erased_at IS NOT NULL))
);

-- Registret över filerna i repot och i Blob. En radering begärs först och är klar när filen är borta, så att en
-- avbruten radering kan återupptas. kind är samma ord som Slag i grund/filer. store är repo för riggen, blob för det
-- privata lagret och public för det publika, till exempel lobbyns stillbild.
CREATE TABLE studio.assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (
    kind IN ('personer', 'dockor', 'rorelser', 'rigg', 'bord', 'bakgrunder', 'scener', 'filmklipp')
  ),
  store text NOT NULL CHECK (store IN ('repo', 'blob', 'public')),
  path text NOT NULL CHECK (char_length(path) BETWEEN 1 AND 1024),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  bytes bigint NOT NULL CHECK (bytes > 0),
  content_type text NOT NULL CHECK (content_type ~ '^[a-z0-9.+-]+/[a-z0-9.+-]+$'),
  person_id uuid REFERENCES studio.persons (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  delete_requested_at timestamptz,
  deleted_at timestamptz,
  UNIQUE (store, path),
  CONSTRAINT assets_delete_requested_first CHECK (deleted_at IS NULL OR delete_requested_at IS NOT NULL)
);
CREATE INDEX assets_sha256 ON studio.assets (sha256);
CREATE INDEX assets_person ON studio.assets (person_id);

CREATE TABLE studio.person_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES studio.persons (id),
  scope text NOT NULL CHECK (char_length(scope) BETWEEN 1 AND 200),
  document_asset_id uuid REFERENCES studio.assets (id),
  given_at timestamptz NOT NULL,
  withdrawn_at timestamptz,
  recorded_by uuid NOT NULL REFERENCES identity.accounts (id)
);
CREATE INDEX person_consents_person ON studio.person_consents (person_id);

CREATE TABLE studio.person_inputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES studio.persons (id),
  kind text NOT NULL CHECK (kind IN ('scan', 'film', 'image')),
  asset_id uuid NOT NULL REFERENCES studio.assets (id),
  view text CHECK (char_length(view) BETWEEN 1 AND 40),
  selected boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX person_inputs_person ON studio.person_inputs (person_id);

-- studio: dockor och rörelser ------------------------------------------------------------------------------------

CREATE TABLE studio.rigs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 1 AND 120),
  joints integer NOT NULL CHECK (joints > 0),
  morphs integer NOT NULL CHECK (morphs >= 0),
  definition_asset_id uuid NOT NULL REFERENCES studio.assets (id),
  replaces_id uuid REFERENCES studio.rigs (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE studio.dealers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{0,62}$'),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  person_id uuid REFERENCES studio.persons (id),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dealers_person ON studio.dealers (person_id);

-- Den tunga källan stannar i studion. Spelaren får de två lätta varianterna.
CREATE TABLE studio.dealer_versions (
  dealer_id uuid NOT NULL REFERENCES studio.dealers (id),
  version integer NOT NULL CHECK (version >= 1),
  rig_id uuid NOT NULL REFERENCES studio.rigs (id),
  source_asset_id uuid REFERENCES studio.assets (id),
  play_desktop_asset_id uuid REFERENCES studio.assets (id),
  play_mobile_asset_id uuid REFERENCES studio.assets (id),
  hand_profile text NOT NULL CHECK (char_length(hand_profile) BETWEEN 1 AND 40),
  hand_profile_version integer NOT NULL CHECK (hand_profile_version >= 1),
  source_height_mm integer NOT NULL CHECK (source_height_mm > 0),
  scene_height_mm integer NOT NULL CHECK (scene_height_mm > 0),
  footrest_mm integer NOT NULL CHECK (footrest_mm >= 0),
  profile_revision integer NOT NULL CHECK (profile_revision >= 1),
  code_version text NOT NULL CHECK (char_length(code_version) BETWEEN 1 AND 100),
  review text NOT NULL DEFAULT 'pending' CHECK (review IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES identity.accounts (id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dealer_id, version),
  CONSTRAINT dealer_versions_reviewer CHECK (
    (review = 'pending') = (reviewed_by IS NULL) AND (review = 'pending') = (reviewed_at IS NULL)
  )
);

CREATE TABLE studio.motions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{0,62}$'),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  action text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 80)
);

-- Ursprunget i tre led: reference_asset_id är referensen, asset_id de bearbetade rörelsedata och motion_bakes
-- slutresultatet. Ankarets version räknas ur innehållet och är därför text.
CREATE TABLE studio.motion_versions (
  motion_id uuid NOT NULL REFERENCES studio.motions (id),
  version integer NOT NULL CHECK (version >= 1),
  asset_id uuid NOT NULL REFERENCES studio.assets (id),
  reference_asset_id uuid REFERENCES studio.assets (id),
  fps integer NOT NULL CHECK (fps > 0),
  frames integer NOT NULL CHECK (frames > 0),
  start_anchor text NOT NULL CHECK (char_length(start_anchor) BETWEEN 1 AND 40),
  start_anchor_version text NOT NULL CHECK (char_length(start_anchor_version) BETWEEN 1 AND 100),
  end_anchor text NOT NULL CHECK (char_length(end_anchor) BETWEEN 1 AND 40),
  end_anchor_version text NOT NULL CHECK (char_length(end_anchor_version) BETWEEN 1 AND 100),
  table_shape text NOT NULL CHECK (char_length(table_shape) BETWEEN 1 AND 40),
  source text NOT NULL CHECK (source IN ('film', 'editor', 'drawn')),
  rights text NOT NULL DEFAULT 'unclear' CHECK (rights IN ('unclear', 'cleared', 'blocked')),
  remarks text CHECK (char_length(remarks) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (motion_id, version)
);

-- En rörelse färdigbakad för en viss dockversion. Den gäller bara den kombination som står i raden.
CREATE TABLE studio.motion_bakes (
  dealer_id uuid NOT NULL,
  dealer_version integer NOT NULL,
  bake_version integer NOT NULL CHECK (bake_version >= 1),
  motion_id uuid NOT NULL,
  motion_version integer NOT NULL,
  hand_profile text NOT NULL CHECK (char_length(hand_profile) BETWEEN 1 AND 40),
  hand_profile_version integer NOT NULL CHECK (hand_profile_version >= 1),
  scene_height_mm integer NOT NULL CHECK (scene_height_mm > 0),
  footrest_mm integer NOT NULL CHECK (footrest_mm >= 0),
  profile_revision integer NOT NULL CHECK (profile_revision >= 1),
  code_version text NOT NULL CHECK (char_length(code_version) BETWEEN 1 AND 100),
  asset_id uuid NOT NULL REFERENCES studio.assets (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dealer_id, dealer_version, bake_version, motion_id, motion_version),
  CONSTRAINT motion_bakes_dealer_version FOREIGN KEY (dealer_id, dealer_version)
    REFERENCES studio.dealer_versions (dealer_id, version),
  CONSTRAINT motion_bakes_motion_version FOREIGN KEY (motion_id, motion_version)
    REFERENCES studio.motion_versions (motion_id, version)
);

CREATE TABLE studio.motion_schedules (
  id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  game_kind text NOT NULL CHECK (game_kind IN ('blackjack', 'roulette')),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  table_shape text NOT NULL CHECK (char_length(table_shape) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, version)
);

-- required är fältet kravs i formatet: utan handlingen går en runda inte att visa till slutet.
CREATE TABLE studio.motion_schedule_items (
  schedule_id uuid NOT NULL,
  schedule_version integer NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  level integer NOT NULL CHECK (level BETWEEN 1 AND 4),
  action text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 80),
  required boolean NOT NULL,
  motion_id uuid NOT NULL,
  motion_version integer NOT NULL,
  PRIMARY KEY (schedule_id, schedule_version, position),
  CONSTRAINT motion_schedule_items_schedule FOREIGN KEY (schedule_id, schedule_version)
    REFERENCES studio.motion_schedules (id, version),
  CONSTRAINT motion_schedule_items_motion_version FOREIGN KEY (motion_id, motion_version)
    REFERENCES studio.motion_versions (motion_id, version)
);

-- studio: bord, bakgrunder och scener ----------------------------------------------------------------------------

CREATE TABLE studio.table_designs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  table_shape text NOT NULL CHECK (char_length(table_shape) BETWEEN 1 AND 40),
  felt text NOT NULL CHECK (char_length(felt) BETWEEN 1 AND 80),
  surface text NOT NULL CHECK (char_length(surface) BETWEEN 1 AND 80),
  shoe text NOT NULL CHECK (char_length(shoe) BETWEEN 1 AND 80),
  drawer text NOT NULL CHECK (char_length(drawer) BETWEEN 1 AND 80),
  measures jsonb NOT NULL CHECK (jsonb_typeof(measures) = 'object'),
  replaces_id uuid REFERENCES studio.table_designs (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE studio.backgrounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  asset_id uuid NOT NULL REFERENCES studio.assets (id),
  licence text NOT NULL CHECK (char_length(licence) BETWEEN 1 AND 200),
  source text NOT NULL CHECK (char_length(source) BETWEEN 1 AND 500),
  light jsonb NOT NULL CHECK (jsonb_typeof(light) = 'object'),
  horizon real,
  replaces_id uuid REFERENCES studio.backgrounds (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE studio.scenes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  draft jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(draft) = 'object'),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  created_by uuid NOT NULL REFERENCES identity.accounts (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE studio.scene_versions (
  scene_id uuid NOT NULL REFERENCES studio.scenes (id),
  version integer NOT NULL CHECK (version >= 1),
  dealer_id uuid NOT NULL,
  dealer_version integer NOT NULL,
  bake_version integer NOT NULL,
  table_design_id uuid NOT NULL REFERENCES studio.table_designs (id),
  background_id uuid NOT NULL REFERENCES studio.backgrounds (id),
  schedule_id uuid NOT NULL,
  schedule_version integer NOT NULL,
  chair_asset_id uuid NOT NULL REFERENCES studio.assets (id),
  still_asset_id uuid NOT NULL REFERENCES studio.assets (id),
  placement jsonb NOT NULL CHECK (jsonb_typeof(placement) = 'object'),
  created_by uuid NOT NULL REFERENCES identity.accounts (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scene_id, version),
  CONSTRAINT scene_versions_dealer_version FOREIGN KEY (dealer_id, dealer_version)
    REFERENCES studio.dealer_versions (dealer_id, version),
  CONSTRAINT scene_versions_schedule FOREIGN KEY (schedule_id, schedule_version)
    REFERENCES studio.motion_schedules (id, version)
);

-- studio: jobb och köp -------------------------------------------------------------------------------------------

-- Kön till dealerworkern. Raderna är också historiken och raderas aldrig. Ett jobb som körs utan livstecken i
-- lease_seconds räknas som avbrutet: det köas igen så länge attempts är lägre än max_attempts, annars misslyckas det.
CREATE TABLE studio.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind ~ '^[a-z][a-z0-9-]{0,39}$'),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object' AND char_length(payload::text) <= 16384),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  -- Jobbet hämtas först när det här har lyckats.
  after_job_id uuid REFERENCES studio.jobs (id),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 20),
  max_attempts integer NOT NULL CHECK (max_attempts BETWEEN 1 AND 20),
  lease_seconds integer NOT NULL CHECK (lease_seconds BETWEEN 30 AND 86400),
  worker_id text CHECK (worker_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
  heartbeat_at timestamptz,
  progress jsonb CHECK (jsonb_typeof(progress) = 'object' AND char_length(progress::text) <= 16384),
  last_error text CHECK (char_length(last_error) BETWEEN 1 AND 2000),
  cancel_requested_at timestamptz,
  cancel_requested_by uuid REFERENCES identity.accounts (id),
  created_by uuid NOT NULL REFERENCES identity.accounts (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  available_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  CONSTRAINT jobs_not_after_itself CHECK (after_job_id <> id),
  CONSTRAINT jobs_attempts_within_max CHECK (attempts <= max_attempts),
  CONSTRAINT jobs_queued_has_attempts_left CHECK (status <> 'queued' OR attempts < max_attempts),
  CONSTRAINT jobs_running_has_worker CHECK (
    status <> 'running'
    OR started_at IS NOT NULL AND heartbeat_at IS NOT NULL AND worker_id IS NOT NULL AND attempts >= 1
  ),
  CONSTRAINT jobs_finished_at_when_done CHECK (
    (status IN ('succeeded', 'failed', 'cancelled')) = (finished_at IS NOT NULL)
  ),
  CONSTRAINT jobs_cancel_has_time CHECK (cancel_requested_by IS NULL OR cancel_requested_at IS NOT NULL)
);
CREATE INDEX jobs_queue ON studio.jobs (available_at, created_at) WHERE status = 'queued';

-- Raden finns före anropet till leverantören, så samma steg köps aldrig två gånger. unknown körs aldrig om av sig
-- självt och räknas mot taket med credits_max.
CREATE TABLE studio.purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES studio.jobs (id),
  step text NOT NULL CHECK (char_length(step) BETWEEN 1 AND 80),
  person_id uuid NOT NULL REFERENCES studio.persons (id),
  provider text NOT NULL CHECK (provider ~ '^[a-z][a-z0-9-]{0,39}$'),
  credits_max integer NOT NULL CHECK (credits_max > 0),
  credits_charged integer CHECK (credits_charged >= 0),
  state text NOT NULL DEFAULT 'approved' CHECK (state IN ('approved', 'submitted', 'unknown', 'succeeded', 'failed')),
  approved_by uuid NOT NULL REFERENCES identity.accounts (id),
  approved_at timestamptz NOT NULL DEFAULT now(),
  provider_task_id text UNIQUE CHECK (char_length(provider_task_id) BETWEEN 1 AND 200),
  finished_at timestamptz,
  CONSTRAINT purchases_job_step UNIQUE (job_id, step),
  CONSTRAINT purchases_succeeded_has_amount CHECK (state <> 'succeeded' OR credits_charged IS NOT NULL),
  CONSTRAINT purchases_finished_at_when_done CHECK ((state IN ('succeeded', 'failed')) = (finished_at IS NOT NULL))
);
CREATE INDEX purchases_approved ON studio.purchases (approved_at);
CREATE INDEX purchases_person ON studio.purchases (person_id);

CREATE TABLE studio.purchase_limits (
  provider text PRIMARY KEY CHECK (provider ~ '^[a-z][a-z0-9-]{0,39}$'),
  per_purchase integer NOT NULL CHECK (per_purchase >= 0),
  per_day integer NOT NULL CHECK (per_day >= 0),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- publish: tilldelning, spel och spelversioner -------------------------------------------------------------------

CREATE TABLE publish.operator_scenes (
  operator_id uuid NOT NULL REFERENCES identity.operators (id),
  scene_id uuid NOT NULL REFERENCES studio.scenes (id),
  granted_by uuid NOT NULL REFERENCES identity.accounts (id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  PRIMARY KEY (operator_id, scene_id)
);
CREATE INDEX operator_scenes_scene ON publish.operator_scenes (scene_id);

-- create_request_id gör att två klick på Skapa ger ett spel.
CREATE TABLE publish.games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES identity.operators (id),
  kind text NOT NULL CHECK (kind IN ('blackjack', 'roulette')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120 AND name = btrim(name) AND name !~ '[[:cntrl:]]'),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'live', 'paused', 'removed')),
  paused_by text CHECK (paused_by IN ('scout', 'operator', 'erasure')),
  current_version integer,
  create_request_id uuid NOT NULL,
  revision bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  CONSTRAINT games_create_request UNIQUE (create_request_id),
  CONSTRAINT games_operator_id UNIQUE (operator_id, id),
  CONSTRAINT games_id_currency UNIQUE (id, currency),
  CONSTRAINT games_paused_by_when_paused CHECK ((status = 'paused') = (paused_by IS NOT NULL)),
  CONSTRAINT games_removed_at_when_removed CHECK ((status = 'removed') = (removed_at IS NOT NULL)),
  CONSTRAINT games_playable_has_version CHECK (status IN ('draft', 'removed') OR current_version IS NOT NULL)
);

-- Ett gammalt namn hålls reserverat som previous: inget annat spel kan ta det, men samma spel kan ta tillbaka det.
CREATE TABLE publish.game_addresses (
  operator_id uuid NOT NULL,
  address text NOT NULL CHECK (address ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(address) BETWEEN 2 AND 48),
  game_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('current', 'previous')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (operator_id, address),
  CONSTRAINT game_addresses_game FOREIGN KEY (operator_id, game_id) REFERENCES publish.games (operator_id, id)
);
CREATE UNIQUE INDEX game_addresses_one_current ON publish.game_addresses (game_id) WHERE state = 'current';

-- Det spelaren möter, fryst. Gränser och tider står som tal, så att ett ändrat förval i koden aldrig ändrar ett
-- publicerat spel. Varje belopp är hela kronor: halva insatsen och 3:2 blir då alltid hela ören. En CHECK kan inte
-- räkna på varje tal i en lista, så markerna prövas som text.
CREATE TABLE publish.game_versions (
  game_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  operator_id uuid NOT NULL,
  scene_id uuid NOT NULL,
  scene_version integer NOT NULL,
  language text NOT NULL CHECK (language IN ('sv', 'en')),
  limit_preset text NOT NULL CHECK (limit_preset ~ '^[a-z][a-z0-9-]{0,39}$'),
  min_minor bigint NOT NULL CHECK (min_minor > 0),
  max_minor bigint NOT NULL CHECK (max_minor <= 9007199254740991),
  side_max_minor bigint NOT NULL CHECK (side_max_minor BETWEEN 0 AND 9007199254740991),
  refill_minor bigint NOT NULL CHECK (refill_minor BETWEEN 0 AND 9007199254740991),
  chips_minor bigint[] NOT NULL CHECK (
    cardinality(chips_minor) BETWEEN 1 AND 12 AND array_position(chips_minor, NULL) IS NULL
    AND 0 < ALL (chips_minor) AND 9007199254740991 >= ALL (chips_minor)
  ),
  bet_ms integer NOT NULL CHECK (bet_ms BETWEEN 1 AND 600000),
  action_ms integer NOT NULL CHECK (action_ms BETWEEN 1 AND 600000),
  lead_ms integer NOT NULL CHECK (lead_ms BETWEEN 0 AND 60000),
  card_ms integer NOT NULL CHECK (card_ms BETWEEN 1 AND 60000),
  request_id uuid NOT NULL,
  published_by uuid NOT NULL REFERENCES identity.accounts (id),
  published_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, version),
  CONSTRAINT game_versions_request UNIQUE (request_id),
  CONSTRAINT game_versions_limits CHECK (max_minor >= min_minor),
  CONSTRAINT game_versions_whole CHECK (min_minor % 100 = 0 AND max_minor % 100 = 0 AND side_max_minor % 100 = 0
    AND refill_minor % 100 = 0 AND chips_minor::text ~ '^[{][0-9]+00(,[0-9]+00)*[}]$'),
  CONSTRAINT game_versions_smallest_chip CHECK (min_minor <= ALL (chips_minor)),
  CONSTRAINT game_versions_game FOREIGN KEY (operator_id, game_id) REFERENCES publish.games (operator_id, id),
  CONSTRAINT game_versions_operator_scene FOREIGN KEY (operator_id, scene_id)
    REFERENCES publish.operator_scenes (operator_id, scene_id),
  CONSTRAINT game_versions_scene_version FOREIGN KEY (scene_id, scene_version)
    REFERENCES studio.scene_versions (scene_id, version)
);
ALTER TABLE publish.games ADD CONSTRAINT games_current_version FOREIGN KEY (id, current_version)
  REFERENCES publish.game_versions (game_id, version) DEFERRABLE INITIALLY DEFERRED;

-- play: spelare --------------------------------------------------------------------------------------------------

-- Spelaren delar id med sitt konto. Namn och språk står på kontot. Saldot är alltid summan av raderna i ledger.
CREATE TABLE play.players (
  id uuid PRIMARY KEY REFERENCES identity.accounts (id),
  operator_id uuid NOT NULL REFERENCES identity.operators (id),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  balance_minor bigint NOT NULL DEFAULT 0 CHECK (balance_minor BETWEEN 0 AND 9007199254740991),
  wallet_gen bigint NOT NULL DEFAULT 0 CHECK (wallet_gen >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT players_operator_id UNIQUE (operator_id, id),
  CONSTRAINT players_id_currency UNIQUE (id, currency)
);

-- play: bord, skor och rundor ------------------------------------------------------------------------------------

-- state är spelets eget tillstånd med den oöppnade skon och läses bara av spelservern. Den är json och inte jsonb,
-- liksom proof och response: jsonb sorterar om fälten, och då stämmer inte det som är hashat. Ett bord som ingen har
-- öppnat har JSON-värdet null. Raden skapas av databasen, aldrig av spelservern.
CREATE TABLE play.tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL,
  game_id uuid NOT NULL,
  table_no integer NOT NULL CHECK (table_no >= 1),
  game_version integer NOT NULL,
  phase text NOT NULL DEFAULT 'open' CHECK (phase IN ('open', 'running', 'settled')),
  open_round_id uuid,
  version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
  state json NOT NULL,
  presentation jsonb,
  presentation_ver bigint NOT NULL DEFAULT 0 CHECK (presentation_ver >= 0),
  due_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tables_game_table_no UNIQUE (game_id, table_no),
  CONSTRAINT tables_operator_id UNIQUE (operator_id, id),
  CONSTRAINT tables_id_game UNIQUE (id, game_id),
  CONSTRAINT tables_round_unless_open CHECK ((phase = 'open') = (open_round_id IS NULL)),
  CONSTRAINT tables_game FOREIGN KEY (operator_id, game_id) REFERENCES publish.games (operator_id, id),
  CONSTRAINT tables_game_version FOREIGN KEY (game_id, game_version) REFERENCES publish.game_versions (game_id, version)
);
CREATE INDEX tables_due ON play.tables (due_at) WHERE due_at IS NOT NULL;

CREATE TABLE play.shoes (
  id uuid PRIMARY KEY,
  table_id uuid NOT NULL REFERENCES play.tables (id),
  commitment text NOT NULL CHECK (commitment ~ '^[0-9a-f]{64}$'),
  opened_at timestamptz NOT NULL,
  closed_at timestamptz,
  proof json,
  CONSTRAINT shoes_id_table UNIQUE (id, table_id),
  CONSTRAINT shoes_proof_when_closed CHECK ((closed_at IS NULL) = (proof IS NULL))
);
CREATE INDEX shoes_table ON play.shoes (table_id);

-- Nycklar mot rounds och shoes prövas vid commit, så att ordningen inne i en transaktion är fri. De bär också bordet, så
-- att ingen rad blandar två bord.
CREATE TABLE play.rounds (
  id uuid PRIMARY KEY,
  table_id uuid NOT NULL,
  game_id uuid NOT NULL,
  game_version integer NOT NULL,
  shoe_id uuid,
  started_at timestamptz NOT NULL,
  settled_at timestamptz,
  CONSTRAINT rounds_id_table UNIQUE (id, table_id),
  CONSTRAINT rounds_id_table_game UNIQUE (id, table_id, game_id),
  CONSTRAINT rounds_id_table_version UNIQUE (id, table_id, game_id, game_version),
  CONSTRAINT rounds_shoe FOREIGN KEY (shoe_id, table_id) REFERENCES play.shoes (id, table_id) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT rounds_table FOREIGN KEY (table_id, game_id) REFERENCES play.tables (id, game_id),
  CONSTRAINT rounds_game_version FOREIGN KEY (game_id, game_version) REFERENCES publish.game_versions (game_id, version)
);
CREATE INDEX rounds_table_started ON play.rounds (table_id, started_at);

-- Bordets öppna runda är en runda vid just det bordet, med bordets spelversion.
ALTER TABLE play.tables ADD CONSTRAINT tables_open_round FOREIGN KEY (open_round_id, id, game_id, game_version)
  REFERENCES play.rounds (id, table_id, game_id, game_version) DEFERRABLE INITIALLY DEFERRED;

-- Scouts spelare får spela vid andra bolags bord. Bordets och spelarens bolag står därför i var sin kolumn, och
-- ingen spärr kräver att de är lika. Tillträdet prövar spelservern.
CREATE TABLE play.table_members (
  table_id uuid NOT NULL,
  player_id uuid NOT NULL,
  table_operator_id uuid NOT NULL,
  player_operator_id uuid NOT NULL,
  generation bigint NOT NULL CHECK (generation >= 0),
  active boolean NOT NULL,
  joined_at timestamptz NOT NULL,
  left_at timestamptz,
  PRIMARY KEY (table_id, player_id),
  CONSTRAINT table_members_table_operator FOREIGN KEY (table_operator_id, table_id) REFERENCES play.tables (operator_id, id),
  CONSTRAINT table_members_player_operator FOREIGN KEY (player_operator_id, player_id) REFERENCES play.players (operator_id, id)
);
CREATE INDEX table_members_active_player ON play.table_members (player_id, table_id) WHERE active;

CREATE TABLE play.table_presence (
  table_id uuid NOT NULL REFERENCES play.tables (id),
  player_id uuid NOT NULL REFERENCES play.players (id),
  seen_at timestamptz NOT NULL,
  PRIMARY KEY (table_id, player_id)
);

-- Samma kommando två gånger ger samma svar och ingen andra effekt.
CREATE TABLE play.table_receipts (
  table_id uuid NOT NULL REFERENCES play.tables (id),
  player_id uuid NOT NULL REFERENCES play.players (id),
  command_id uuid NOT NULL,
  input_fingerprint text NOT NULL CHECK (input_fingerprint ~ '^[0-9a-f]{64}$'),
  response json NOT NULL,
  at timestamptz NOT NULL,
  PRIMARY KEY (table_id, player_id, command_id)
);

-- Samma sak för klockstyrda händelser.
CREATE TABLE play.table_ticks (
  tick_id text PRIMARY KEY CHECK (char_length(tick_id) BETWEEN 1 AND 1024),
  table_id uuid NOT NULL REFERENCES play.tables (id),
  outcome text NOT NULL CHECK (outcome IN ('applied', 'superseded', 'rejected', 'blocked')),
  body jsonb NOT NULL,
  at timestamptz NOT NULL
);
CREATE INDEX table_ticks_table ON play.table_ticks (table_id);

-- Spelets journal med hashkedja. payload är text, eftersom hashen räknas på exakt den texten. Kedjan är gemensam
-- för alla bord till steg 8, som tar bort table_audit_global_seq.
CREATE TABLE play.table_audit (
  table_id uuid NOT NULL REFERENCES play.tables (id),
  seq bigint NOT NULL CHECK (seq >= 1),
  round_id uuid,
  shoe_id uuid,
  at_ms bigint NOT NULL CHECK (at_ms >= 0),
  parent_seq bigint,
  type text NOT NULL CHECK (char_length(type) BETWEEN 1 AND 80),
  payload text NOT NULL,
  previous_hash text NOT NULL CHECK (previous_hash ~ '^(genesis|[0-9a-f]{64})$'),
  hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (table_id, seq),
  CONSTRAINT table_audit_round FOREIGN KEY (round_id, table_id) REFERENCES play.rounds (id, table_id) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT table_audit_shoe FOREIGN KEY (shoe_id, table_id) REFERENCES play.shoes (id, table_id) DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX table_audit_global_seq ON play.table_audit (seq);
CREATE INDEX table_audit_table_shoe ON play.table_audit (table_id, shoe_id) WHERE shoe_id IS NOT NULL;

CREATE TABLE play.player_breaks (
  player_id uuid PRIMARY KEY REFERENCES play.players (id),
  until_at timestamptz NOT NULL
);

-- play: plånboken ------------------------------------------------------------------------------------------------

-- En insats som är lagd men inte dragen. generation sätts av spärren, inte av den som skriver.
CREATE TABLE play.wallet_reservations (
  reservation_id text PRIMARY KEY CHECK (char_length(reservation_id) BETWEEN 1 AND 1024),
  player_id uuid NOT NULL REFERENCES play.players (id),
  table_id uuid NOT NULL REFERENCES play.tables (id),
  kind text NOT NULL CHECK (kind IN ('stake', 'insurance')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  generation bigint NOT NULL DEFAULT 0
);
CREATE INDEX wallet_reservations_player ON play.wallet_reservations (player_id);
CREATE INDEX wallet_reservations_table ON play.wallet_reservations (table_id);

-- En dragen insats som ligger i en öppen hand. Pengarna är inte längre reserverade, men kontot får inte stängas.
CREATE TABLE play.wallet_hands (
  table_id uuid NOT NULL REFERENCES play.tables (id),
  player_id uuid NOT NULL REFERENCES play.players (id),
  PRIMARY KEY (table_id, player_id)
);
CREATE INDEX wallet_hands_player ON play.wallet_hands (player_id);

-- Varje rörelse på saldot. ledger_source_key stoppar dubbel in- och utbetalning. En rad med en runda har också bordet:
-- utan det prövas inte nyckeln mot rundan.
CREATE TABLE play.ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id uuid NOT NULL,
  table_id uuid REFERENCES play.tables (id),
  round_id uuid,
  kind text NOT NULL CHECK (kind IN ('start_credit', 'stake', 'insurance', 'double', 'split', 'payout', 'refill')),
  amount_minor bigint NOT NULL CHECK (amount_minor BETWEEN -9007199254740991 AND 9007199254740991),
  balance_after_minor bigint NOT NULL CHECK (balance_after_minor BETWEEN 0 AND 9007199254740991),
  currency char(3) NOT NULL,
  source_key text NOT NULL CHECK (char_length(source_key) BETWEEN 1 AND 1024),
  source_fingerprint text NOT NULL CHECK (source_fingerprint ~ '^[0-9a-f]{64}$'),
  at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_source_key UNIQUE (source_key),
  CONSTRAINT ledger_amount_sign CHECK (
    CASE WHEN kind IN ('stake', 'insurance', 'double', 'split') THEN amount_minor < 0 ELSE amount_minor > 0 END
  ),
  CONSTRAINT ledger_round_has_table CHECK (round_id IS NULL OR table_id IS NOT NULL),
  CONSTRAINT ledger_round FOREIGN KEY (round_id, table_id) REFERENCES play.rounds (id, table_id) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT ledger_player_currency FOREIGN KEY (player_id, currency) REFERENCES play.players (id, currency)
);
CREATE INDEX ledger_player ON play.ledger (player_id, id);

-- En rad per spelare och avgjord runda, skriven i samma transaktion som utbetalningen. Rapporten räknas på spelets
-- bolag. Nyckeln mot rundan bär också bord och spel, så att intäkten aldrig hamnar på ett annat spel. Valutan är både
-- spelarens och spelets.
CREATE TABLE play.settlements (
  round_id uuid NOT NULL,
  player_id uuid NOT NULL,
  game_operator_id uuid NOT NULL,
  player_operator_id uuid NOT NULL,
  game_id uuid NOT NULL,
  table_id uuid NOT NULL,
  currency char(3) NOT NULL,
  staked_minor bigint NOT NULL CHECK (staked_minor BETWEEN 0 AND 9007199254740991),
  returned_minor bigint NOT NULL CHECK (returned_minor BETWEEN 0 AND 9007199254740991),
  settled_at timestamptz NOT NULL,
  PRIMARY KEY (round_id, player_id),
  CONSTRAINT settlements_round FOREIGN KEY (round_id, table_id, game_id)
    REFERENCES play.rounds (id, table_id, game_id) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT settlements_game_operator FOREIGN KEY (game_operator_id, game_id) REFERENCES publish.games (operator_id, id),
  CONSTRAINT settlements_player_operator FOREIGN KEY (player_operator_id, player_id) REFERENCES play.players (operator_id, id),
  CONSTRAINT settlements_player_currency FOREIGN KEY (player_id, currency) REFERENCES play.players (id, currency),
  CONSTRAINT settlements_game_currency FOREIGN KEY (game_id, currency) REFERENCES publish.games (id, currency)
);
CREATE INDEX settlements_operator_settled ON play.settlements (game_operator_id, settled_at);
CREATE INDEX settlements_game_settled ON play.settlements (game_id, settled_at);
CREATE INDEX settlements_player_settled ON play.settlements (player_id, settled_at);

-- play: utkorgen, tas bort i steg 8 ------------------------------------------------------------------------------

CREATE TABLE play.presentation_outbox (
  table_id uuid NOT NULL REFERENCES play.tables (id),
  ver bigint NOT NULL CHECK (ver > 0),
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'superseded')),
  PRIMARY KEY (table_id, ver)
);
CREATE INDEX presentation_outbox_pending ON play.presentation_outbox (table_id, ver) WHERE status = 'pending';

CREATE TABLE play.presentation_delivery (
  table_id uuid PRIMARY KEY REFERENCES play.tables (id),
  ver bigint NOT NULL CHECK (ver > 0)
);

-- Den senaste versionen som togs emot. En äldre version som kommer efteråt visas aldrig.
CREATE TABLE play.presentation_receiver (
  table_id uuid PRIMARY KEY REFERENCES play.tables (id),
  ver bigint NOT NULL CHECK (ver > 0),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  body text NOT NULL
);

-- ops: schemats version ------------------------------------------------------------------------------------------

CREATE TABLE ops.schema_migrations (
  version integer PRIMARY KEY CHECK (version >= 1),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  checksum text NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
  applied_at timestamptz NOT NULL DEFAULT now(),
  applied_by text NOT NULL DEFAULT current_user,
  commit_sha text NOT NULL CHECK (char_length(commit_sha) BETWEEN 1 AND 100)
);

-- Vyn över filerna i låsta scener ---------------------------------------------------------------------------------

-- Webbens enda väg till filregistret: filerna som en låst scenversion använder. Varje del visar bara sitt eget slag, så
-- en persons fil syns aldrig, inte ens innan den har en rad i person_inputs. Underlaget visas inte heller: samtyckets
-- dokument, den tunga dockan, källspåren och deras referenser. Det gäller också om någon av misstag väljer en sådan fil
-- som stol eller stillbild. En fil som håller på att raderas visas inte.
CREATE VIEW studio.scene_files WITH (security_barrier = true) AS
SELECT f.scene_id, f.scene_version, f.part, f.motion_id, f.motion_version,
  a.id AS asset_id, a.kind, a.store, a.path, a.sha256, a.bytes, a.content_type
FROM (
  SELECT s.scene_id, s.version AS scene_version, d.part, NULL::uuid AS motion_id, NULL::integer AS motion_version, d.asset_id
  FROM studio.scene_versions s
  JOIN studio.dealer_versions v ON v.dealer_id = s.dealer_id AND v.version = s.dealer_version
  CROSS JOIN LATERAL (
    VALUES ('dealer_desktop', v.play_desktop_asset_id), ('dealer_mobile', v.play_mobile_asset_id)
  ) AS d (part, asset_id)
  UNION ALL
  SELECT s.scene_id, s.version, d.part, NULL, NULL, d.asset_id
  FROM studio.scene_versions s
  JOIN studio.backgrounds b ON b.id = s.background_id
  CROSS JOIN LATERAL (
    VALUES ('background', b.asset_id), ('chair', s.chair_asset_id), ('still', s.still_asset_id)
  ) AS d (part, asset_id)
  UNION ALL
  SELECT s.scene_id, s.version, 'motion', b.motion_id, b.motion_version, b.asset_id
  FROM studio.scene_versions s
  JOIN studio.motion_bakes b
    ON b.dealer_id = s.dealer_id AND b.dealer_version = s.dealer_version AND b.bake_version = s.bake_version
  WHERE EXISTS (
    SELECT FROM studio.motion_schedule_items i
    WHERE i.schedule_id = s.schedule_id AND i.schedule_version = s.schedule_version
      AND i.motion_id = b.motion_id AND i.motion_version = b.motion_version
  )
) AS f
JOIN studio.assets a ON a.id = f.asset_id
WHERE a.delete_requested_at IS NULL
  AND a.kind = CASE f.part
    WHEN 'dealer_desktop' THEN 'dockor' WHEN 'dealer_mobile' THEN 'dockor' WHEN 'motion' THEN 'rorelser'
    WHEN 'background' THEN 'bakgrunder' WHEN 'chair' THEN 'bord' WHEN 'still' THEN 'scener'
  END
  AND NOT EXISTS (SELECT FROM studio.person_inputs u WHERE u.asset_id = a.id)
  AND NOT EXISTS (SELECT FROM studio.person_consents u WHERE u.document_asset_id = a.id)
  AND NOT EXISTS (SELECT FROM studio.dealer_versions u WHERE u.source_asset_id = a.id)
  AND NOT EXISTS (SELECT FROM studio.motion_versions u WHERE u.asset_id = a.id)
  AND NOT EXISTS (SELECT FROM studio.motion_versions u WHERE u.reference_asset_id = a.id);

-- Spärrar ---------------------------------------------------------------------------------------------------------

-- Funktionerna kör med anroparens rätt. En roll som får skriva i tabellen behöver därför läsrätt på det som
-- spärren läser. Alla nekar med 23514 och regelns namn. Ingen spärr låser något annat än spelarens rad.

-- Fasta tabeller. Argumenten är de kolumner som ändå får ändras.
CREATE FUNCTION ops.append_only() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND TG_NARGS > 0 AND to_jsonb(NEW) - TG_ARGV = to_jsonb(OLD) - TG_ARGV THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Raden är fast' USING ERRCODE = '23514', CONSTRAINT = 'append_only';
END $$;

DO $$
DECLARE
  fast text;
BEGIN
  FOREACH fast IN ARRAY ARRAY[
    'identity.journal',
    'studio.rigs', 'studio.motion_bakes', 'studio.motion_schedules', 'studio.motion_schedule_items',
    'studio.table_designs', 'studio.backgrounds', 'studio.scene_versions',
    'publish.game_versions',
    'play.ledger', 'play.settlements', 'play.table_receipts', 'play.table_ticks', 'play.table_audit',
    'ops.schema_migrations'
  ] LOOP
    EXECUTE 'CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON ' || fast
      || ' FOR EACH ROW EXECUTE FUNCTION ops.append_only()';
    EXECUTE 'CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON ' || fast
      || ' FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only()';
  END LOOP;
END $$;

-- Granskningen och rättighetsläget skrivs efteråt.
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.dealer_versions
  FOR EACH ROW EXECUTE FUNCTION ops.append_only('review', 'reviewed_by', 'reviewed_at');
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.dealer_versions
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON studio.motion_versions
  FOR EACH ROW EXECUTE FUNCTION ops.append_only('rights', 'remarks');
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON studio.motion_versions
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();

-- Argumenten är kolumner som sätts en gång. Regeln heter som triggern. Ett nytt samtycke är en ny rad, och en begärd
-- radering av en fil återupptas men ångras aldrig.
CREATE FUNCTION ops.set_once() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  kolumn text;
BEGIN
  FOREACH kolumn IN ARRAY TG_ARGV LOOP
    IF to_jsonb(OLD) ->> kolumn IS NOT NULL AND to_jsonb(NEW) ->> kolumn IS DISTINCT FROM to_jsonb(OLD) ->> kolumn THEN
      RAISE EXCEPTION '% sätts en gång', kolumn USING ERRCODE = '23514', CONSTRAINT = TG_NAME;
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER consent_withdrawn_is_final BEFORE UPDATE ON studio.person_consents
  FOR EACH ROW EXECUTE FUNCTION ops.set_once('withdrawn_at');
CREATE TRIGGER asset_deletion_is_final BEFORE UPDATE ON studio.assets
  FOR EACH ROW EXECUTE FUNCTION ops.set_once('delete_requested_at', 'deleted_at');
-- Den första begäran om avbrott gäller. UPDATE OF: workerns livstecken ska inte prövas.
CREATE TRIGGER job_cancel_is_final BEFORE UPDATE OF cancel_requested_at, cancel_requested_by ON studio.jobs
  FOR EACH ROW EXECUTE FUNCTION ops.set_once('cancel_requested_at', 'cancel_requested_by');

-- En person går från active till erasing till erased, aldrig tillbaka: en del av filerna kan redan vara borta.
CREATE FUNCTION studio.person_erasure_forward() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN (('active', 'erasing'), ('erasing', 'erased'))
      OR OLD.erased_at IS NOT NULL AND NEW.erased_at IS DISTINCT FROM OLD.erased_at THEN
    RAISE EXCEPTION 'En persons radering går bara framåt' USING ERRCODE = '23514', CONSTRAINT = 'person_erasure_forward';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER person_erasure_forward BEFORE UPDATE ON studio.persons
  FOR EACH ROW EXECUTE FUNCTION studio.person_erasure_forward();

-- Epoken höjs när roll, lösenord eller status ändras, så att äldre sessioner slutar gälla. Ingen sätter den själv.
CREATE FUNCTION identity.account_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.epoch <> 1 THEN
      RAISE EXCEPTION 'Epoken sätts av databasen' USING ERRCODE = '23514', CONSTRAINT = 'account_epoch';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.epoch IS DISTINCT FROM OLD.epoch THEN
    RAISE EXCEPTION 'Epoken sätts av databasen' USING ERRCODE = '23514', CONSTRAINT = 'account_epoch';
  END IF;
  IF OLD.status = 'closed' AND (NEW.status, NEW.closed_at) IS DISTINCT FROM (OLD.status, OLD.closed_at) THEN
    RAISE EXCEPTION 'Ett stängt konto öppnas aldrig' USING ERRCODE = '23514', CONSTRAINT = 'account_closed_is_final';
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role AND 'player' IN (NEW.role, OLD.role) THEN
    RAISE EXCEPTION 'Rollen byts aldrig till eller från spelare' USING ERRCODE = '23514', CONSTRAINT = 'account_player_link';
  END IF;
  IF (NEW.role, NEW.password_salt, NEW.password_hash, NEW.status)
      IS DISTINCT FROM (OLD.role, OLD.password_salt, OLD.password_hash, OLD.status) THEN
    NEW.epoch := OLD.epoch + 1;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER account_guard BEFORE INSERT OR UPDATE ON identity.accounts
  FOR EACH ROW EXECUTE FUNCTION identity.account_guard();

-- Prövas vid commit: ett spelarkonto har en rad i players med samma status, och inget annat konto har en.
CREATE FUNCTION identity.account_player_link() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  account uuid;
  account_role text;
  account_status text;
  player_status text;
BEGIN
  IF TG_OP = 'DELETE' THEN account := OLD.id; ELSE account := NEW.id; END IF;
  SELECT a.role, a.status INTO account_role, account_status FROM identity.accounts a WHERE a.id = account;
  SELECT p.status INTO player_status FROM play.players p WHERE p.id = account;
  IF account_role IS NULL THEN
    RETURN NULL;
  END IF;
  IF (CASE WHEN account_role = 'player' THEN account_status END) IS DISTINCT FROM player_status THEN
    RAISE EXCEPTION 'Kontot och spelaren stämmer inte överens' USING ERRCODE = '23514', CONSTRAINT = 'account_player_link';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER account_player_link AFTER INSERT OR UPDATE OF role, status ON identity.accounts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION identity.account_player_link();
CREATE CONSTRAINT TRIGGER account_player_link AFTER INSERT OR DELETE OR UPDATE OF status ON play.players
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION identity.account_player_link();

CREATE FUNCTION identity.operator_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.status = 'removed' AND NEW.status IS DISTINCT FROM 'removed' THEN
    RAISE EXCEPTION 'Ett borttaget bolag kommer inte tillbaka'
      USING ERRCODE = '23514', CONSTRAINT = 'operator_removed_is_final';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER operator_guard BEFORE UPDATE ON identity.operators
  FOR EACH ROW EXECUTE FUNCTION identity.operator_guard();

CREATE FUNCTION publish.game_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'Spelets valuta är fast' USING ERRCODE = '23514', CONSTRAINT = 'game_currency_fixed';
  END IF;
  IF (NEW.operator_id, NEW.kind, NEW.create_request_id)
      IS DISTINCT FROM (OLD.operator_id, OLD.kind, OLD.create_request_id) THEN
    RAISE EXCEPTION 'Spelets bolag och slag är fasta' USING ERRCODE = '23514', CONSTRAINT = 'game_identity_fixed';
  END IF;
  IF OLD.status = 'removed' AND NEW.status IS DISTINCT FROM 'removed' THEN
    RAISE EXCEPTION 'Ett borttaget spel kommer inte tillbaka' USING ERRCODE = '23514', CONSTRAINT = 'game_removed_is_final';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER game_guard BEFORE UPDATE ON publish.games FOR EACH ROW EXECUTE FUNCTION publish.game_guard();

CREATE FUNCTION studio.scene_bake_exists() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM studio.motion_bakes b
    WHERE b.dealer_id = NEW.dealer_id AND b.dealer_version = NEW.dealer_version AND b.bake_version = NEW.bake_version
  ) THEN
    RAISE EXCEPTION 'Dockversionen har ingen sådan bakning' USING ERRCODE = '23514', CONSTRAINT = 'scene_bake_exists';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scene_bake_exists BEFORE INSERT ON studio.scene_versions
  FOR EACH ROW EXECUTE FUNCTION studio.scene_bake_exists();

-- Saldot är spelarens hela saldo. Reserverade pengar räknas in men får inte lämna det. wallet_gen höjs vid varje
-- ändring, så att den som väntar på pengar ser att något har hänt.
CREATE FUNCTION play.player_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  held numeric;
BEGIN
  IF (NEW.id, NEW.operator_id, NEW.currency) IS DISTINCT FROM (OLD.id, OLD.operator_id, OLD.currency) THEN
    RAISE EXCEPTION 'Spelarens bolag och valuta är fasta' USING ERRCODE = '23514', CONSTRAINT = 'player_identity_guard';
  END IF;
  IF OLD.status = 'closed' AND NEW.status IS DISTINCT FROM 'closed' THEN
    RAISE EXCEPTION 'Ett stängt konto öppnas aldrig' USING ERRCODE = '23514', CONSTRAINT = 'account_closed_is_final';
  END IF;
  SELECT coalesce(sum(r.amount_minor), 0) INTO held FROM play.wallet_reservations r WHERE r.player_id = OLD.id;
  IF NEW.balance_minor < held THEN
    RAISE EXCEPTION 'Saldot får inte understiga det reserverade'
      USING ERRCODE = '23514', CONSTRAINT = 'wallet_balance_guard';
  END IF;
  IF NEW.status = 'closed' AND OLD.status <> 'closed'
      AND (held > 0 OR EXISTS (SELECT FROM play.wallet_hands h WHERE h.player_id = OLD.id)) THEN
    RAISE EXCEPTION 'Spelaren har en öppen hand eller en reservation'
      USING ERRCODE = '23514', CONSTRAINT = 'wallet_account_guard';
  END IF;
  IF (NEW.balance_minor, NEW.status) IS DISTINCT FROM (OLD.balance_minor, OLD.status) THEN
    NEW.wallet_gen := OLD.wallet_gen + 1;
  ELSIF NEW.wallet_gen < OLD.wallet_gen THEN
    RAISE EXCEPTION 'Plånbokens generation sänks aldrig' USING ERRCODE = '23514', CONSTRAINT = 'wallet_generation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER player_guard BEFORE UPDATE ON play.players FOR EACH ROW EXECUTE FUNCTION play.player_guard();

-- Spelarens status ändras i players och följer med till kontot i samma transaktion.
CREATE FUNCTION play.player_status_to_account() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  UPDATE identity.accounts SET status = NEW.status, closed_at = CASE WHEN NEW.status = 'closed' THEN now() END
    WHERE id = NEW.id AND status <> NEW.status;
  RETURN NULL;
END $$;
CREATE TRIGGER player_status_to_account AFTER UPDATE OF status ON play.players
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status) EXECUTE FUNCTION play.player_status_to_account();

-- Alla som skriver reservationer och händer köar på spelarens rad. FOR NO KEY UPDATE stoppar två dragningar samtidigt
-- men inte en ny rad som pekar på spelaren. Med FOR UPDATE hade spelarens närvaro vid bordet väntat på hela rundan.
CREATE FUNCTION play.wallet_reservation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  player play.players%ROWTYPE;
  held numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM FROM play.players p WHERE p.id = OLD.player_id FOR NO KEY UPDATE;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.reservation_id, NEW.player_id, NEW.table_id, NEW.kind)
      IS DISTINCT FROM (OLD.reservation_id, OLD.player_id, OLD.table_id, OLD.kind) THEN
    RAISE EXCEPTION 'Reservationens identitet är fast' USING ERRCODE = '23514', CONSTRAINT = 'wallet_reservation_guard';
  END IF;
  SELECT * INTO player FROM play.players p WHERE p.id = NEW.player_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Spelaren finns inte' USING ERRCODE = '23503', CONSTRAINT = 'wallet_reservation_guard';
  END IF;
  SELECT coalesce(sum(r.amount_minor), 0) INTO held FROM play.wallet_reservations r
    WHERE r.player_id = NEW.player_id AND r.reservation_id <> NEW.reservation_id;
  IF held + NEW.amount_minor > player.balance_minor THEN
    RAISE EXCEPTION 'Reservationen ryms inte i saldot' USING ERRCODE = '23514', CONSTRAINT = 'wallet_reservation_guard';
  END IF;
  -- En spärrad spelare får behålla eller minska det som redan är lagt, men inte lägga mer.
  IF player.status <> 'active' AND (TG_OP = 'INSERT' OR NEW.amount_minor > OLD.amount_minor) THEN
    RAISE EXCEPTION 'Spelaren är inte aktiv' USING ERRCODE = '23514', CONSTRAINT = 'wallet_reservation_guard';
  END IF;
  IF TG_OP = 'INSERT' OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor THEN
    NEW.generation := player.wallet_gen + 1;
  ELSE
    NEW.generation := OLD.generation;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER wallet_reservation_guard BEFORE INSERT OR UPDATE OR DELETE ON play.wallet_reservations
  FOR EACH ROW EXECUTE FUNCTION play.wallet_reservation_guard();

CREATE FUNCTION play.wallet_generation() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE play.players SET wallet_gen = wallet_gen + 1 WHERE id = OLD.player_id;
  ELSIF TG_OP = 'INSERT' OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor THEN
    UPDATE play.players SET wallet_gen = wallet_gen + 1 WHERE id = NEW.player_id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER wallet_generation AFTER INSERT OR UPDATE OR DELETE ON play.wallet_reservations
  FOR EACH ROW EXECUTE FUNCTION play.wallet_generation();

CREATE FUNCTION play.wallet_hand_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  player_status text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Handens identitet är fast' USING ERRCODE = '23514', CONSTRAINT = 'wallet_hand_guard';
  END IF;
  IF TG_OP = 'DELETE' THEN
    PERFORM FROM play.players p WHERE p.id = OLD.player_id FOR NO KEY UPDATE;
    RETURN OLD;
  END IF;
  SELECT p.status INTO player_status FROM play.players p WHERE p.id = NEW.player_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Spelaren finns inte' USING ERRCODE = '23503', CONSTRAINT = 'wallet_hand_guard';
  END IF;
  -- En spärrad spelare får spela klart en insats som redan är tagen. En stängd har ingen.
  IF player_status = 'closed' THEN
    RAISE EXCEPTION 'Spelaren är stängd' USING ERRCODE = '23514', CONSTRAINT = 'wallet_hand_guard';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER wallet_hand_guard BEFORE INSERT OR UPDATE OR DELETE ON play.wallet_hands
  FOR EACH ROW EXECUTE FUNCTION play.wallet_hand_guard();

-- En pågående runda byter aldrig regler.
CREATE FUNCTION play.table_version_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.phase <> 'open'
      OR EXISTS (SELECT FROM play.wallet_reservations r WHERE r.table_id = OLD.id)
      OR EXISTS (SELECT FROM play.wallet_hands h WHERE h.table_id = OLD.id) THEN
    RAISE EXCEPTION 'Bordet byter version först när rundan är klar'
      USING ERRCODE = '23514', CONSTRAINT = 'table_version_guard';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER table_version_guard BEFORE UPDATE OF game_version ON play.tables
  FOR EACH ROW WHEN (NEW.game_version IS DISTINCT FROM OLD.game_version) EXECUTE FUNCTION play.table_version_guard();

-- Rundan får bordets regler när den skrivs, så bordet byter version före rundan och aldrig efter. Sedan håller nyckeln
-- tables_open_round ihop dem så länge rundan är öppen. Saknas bordet svarar nyckeln rounds_table.
CREATE FUNCTION play.round_version_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT FROM play.tables t WHERE t.id = NEW.table_id AND t.game_version <> NEW.game_version) THEN
    RAISE EXCEPTION 'Rundan har inte bordets spelversion' USING ERRCODE = '23514', CONSTRAINT = 'round_version_guard';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER round_version_guard BEFORE INSERT ON play.rounds FOR EACH ROW EXECUTE FUNCTION play.round_version_guard();

CREATE FUNCTION play.round_settled_once() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.settled_at IS NOT NULL OR to_jsonb(NEW) - 'settled_at' <> to_jsonb(OLD) - 'settled_at' THEN
    RAISE EXCEPTION 'Rundan avslutas en gång och är annars fast'
      USING ERRCODE = '23514', CONSTRAINT = 'round_settled_once';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER round_settled_once BEFORE UPDATE ON play.rounds FOR EACH ROW EXECUTE FUNCTION play.round_settled_once();
CREATE TRIGGER append_only BEFORE DELETE ON play.rounds FOR EACH ROW EXECUTE FUNCTION ops.append_only();
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON play.rounds
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();

CREATE FUNCTION play.shoe_closed_once() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.closed_at IS NOT NULL
      OR to_jsonb(NEW) - '{closed_at,proof}'::text[] <> to_jsonb(OLD) - '{closed_at,proof}'::text[] THEN
    RAISE EXCEPTION 'Skon stängs en gång och är annars fast' USING ERRCODE = '23514', CONSTRAINT = 'shoe_closed_once';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER shoe_closed_once BEFORE UPDATE ON play.shoes FOR EACH ROW EXECUTE FUNCTION play.shoe_closed_once();
CREATE TRIGGER append_only BEFORE DELETE ON play.shoes FOR EACH ROW EXECUTE FUNCTION ops.append_only();
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON play.shoes
  FOR EACH STATEMENT EXECUTE FUNCTION ops.append_only();

CREATE FUNCTION play.player_break_extends() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.player_id IS DISTINCT FROM OLD.player_id OR NEW.until_at < OLD.until_at THEN
    RAISE EXCEPTION 'En paus kan bara förlängas' USING ERRCODE = '23514', CONSTRAINT = 'player_break_extends';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER player_break_extends BEFORE UPDATE ON play.player_breaks
  FOR EACH ROW EXECUTE FUNCTION play.player_break_extends();

-- Scout ----------------------------------------------------------------------------------------------------------

-- Enda raden som grundschemat lägger in. Id:t är fast, så att koden kan känna igen Scout.
INSERT INTO identity.operators (id, slug, name, status, is_house, default_currency)
VALUES ('00000000-0000-4000-8000-000000000001', 'scout', 'Scout', 'active', true, 'SEK');
