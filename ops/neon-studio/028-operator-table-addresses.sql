-- Optional 028 (operatörsvägen, P2): spelbordets namn i adressen /{bolag}/{spel}/{spelbord} och
-- bolagets portalinställningar (accentfärg, logga och de sajter som får bädda in spelet).
-- Additive: two new tables, one partial unique index and the journal's action CHECK widened with
-- table-address.update and portal-settings.update. No existing table, column, row or other
-- constraint changes, no seed and no backfill; every existing journal row satisfies the wider list.
-- Needs a ledgered 022 (its action list is the base of the widened CHECK).
-- Tolerant code first: without 028 the store reads null (table_addresses_unavailable) and refuses
-- writes (table_addresses_unavailable, portal_settings_unavailable); /game?...&table= is unchanged.
-- Apply only after Jakob's explicit yes ("ja 028"), after a backup branch.
-- Rollback never touches the ledger, the journal or a recorded proof (AGENTS.md). The tables stay,
-- empty and unused: roll the code back (earlier code does not know them) and the wider CHECK keeps
-- accepting every journal row. A real removal is a new forward migration; the store then sees the
-- missing tables (to_regclass, undefined_table) and falls back to its tolerant mode without a restart.
--
-- One address is unique per company (the primary key), not per game. A renamed table keeps its old
-- address as 'previous': no other table may take it, the same table may take it back. The partial
-- unique index keeps one 'current' per table even if two writers race. The app role reads and
-- writes (SELECT, INSERT, UPDATE); nothing deletes, only Scoutgaming releases an old name later.
CREATE TABLE croupier_studio.operator_table_addresses (
  environment_id text NOT NULL CHECK (environment_id ~ '^[a-z][a-z0-9_-]{0,62}$'),
  workspace_id text NOT NULL CHECK (workspace_id ~ '^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$'),
  operator_id text NOT NULL CHECK (operator_id ~ '^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$'),
  address text NOT NULL CHECK (address ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(address) BETWEEN 2 AND 48),
  room_id text NOT NULL CHECK (room_id ~ '^[a-z][a-z0-9-]{0,63}$' AND room_id NOT IN ('original', 'constructor', 'prototype')),
  state text NOT NULL CHECK (state IN ('current', 'previous')),
  revision bigint NOT NULL CHECK (revision >= 1),
  actor_id text NOT NULL CHECK (actor_id ~ '^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$'),
  occurred_at_ms bigint NOT NULL CHECK (occurred_at_ms >= 0),
  PRIMARY KEY (environment_id, workspace_id, operator_id, address),
  FOREIGN KEY (environment_id, workspace_id, operator_id)
    REFERENCES croupier_studio.operators (environment_id, workspace_id, operator_id)
);
CREATE UNIQUE INDEX operator_table_addresses_current_idx ON croupier_studio.operator_table_addresses (environment_id, workspace_id, operator_id, room_id) WHERE state = 'current';
-- One row per company. The logo is served from our own origin (PNG or WebP, at most 128 KiB, no
-- SVG and no external URL), checked and decoded before it is stored; logo_sha256 is its hash,
-- written with it so a read never hashes the bytes. embed_origins is canonical JSON text: a sorted
-- list of at most five https origins without path, written by the store only.
CREATE TABLE croupier_studio.operator_portal_settings (
  environment_id text NOT NULL CHECK (environment_id ~ '^[a-z][a-z0-9_-]{0,62}$'),
  workspace_id text NOT NULL CHECK (workspace_id ~ '^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$'),
  operator_id text NOT NULL CHECK (operator_id ~ '^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$'),
  accent text CHECK (accent ~ '^#[0-9a-f]{6}$'),
  logo bytea CHECK (octet_length(logo) BETWEEN 1 AND 131072),
  logo_type text CHECK (logo_type IN ('image/png', 'image/webp')),
  logo_sha256 text CHECK (logo_sha256 ~ '^[a-f0-9]{64}$'),
  embed_origins text NOT NULL CHECK (length(embed_origins) BETWEEN 2 AND 1400 AND embed_origins ~ '^\[("https://[a-z0-9]([a-z0-9-]*[a-z0-9])?([.][a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?"(,"https://[a-z0-9]([a-z0-9-]*[a-z0-9])?([.][a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?"){0,4})?\]$'),
  revision bigint NOT NULL CHECK (revision >= 1),
  actor_id text NOT NULL CHECK (actor_id ~ '^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$'),
  occurred_at_ms bigint NOT NULL CHECK (occurred_at_ms >= 0),
  CHECK ((logo IS NULL) = (logo_type IS NULL) AND (logo IS NULL) = (logo_sha256 IS NULL)),
  PRIMARY KEY (environment_id, workspace_id, operator_id),
  FOREIGN KEY (environment_id, workspace_id, operator_id)
    REFERENCES croupier_studio.operators (environment_id, workspace_id, operator_id)
);
REVOKE ALL ON croupier_studio.operator_table_addresses, croupier_studio.operator_portal_settings FROM PUBLIC;
ALTER TABLE croupier_studio.operator_audit_events DROP CONSTRAINT operator_audit_events_action_check,
  ADD CONSTRAINT operator_audit_events_action_check CHECK (action IN ('operator.create','role.save','membership.create','membership.update','team.invite','team.role','team.suspend','team.reactivate','membership.activate','membership.compensate','package.publish','room.state','room.settings','request.material','request.key-rotation','table-address.update','portal-settings.update'));
