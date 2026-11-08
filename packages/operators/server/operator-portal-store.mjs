// Operatörsvägen (P2), Studio 028: spelbordets namn i adressen /{bolag}/{spel}/{spelbord}
// (croupier_studio.operator_table_addresses) och bolagets portalinställningar: accentfärg,
// logga och de sajter som får bädda in spelet (croupier_studio.operator_portal_settings).
// operator-store.mjs bygger delen med sin egen fråga, sitt bolagslås och sin journal, så att
// varje ändring och dess journalpost skrivs i samma transaktion under bolagets lås.
//
// Regler (implementationsplanen, avsnitt 2):
// - ett namn är unikt per bolag (primärnyckeln), inte per spel;
// - ett gammalt namn blir 'previous' och leder vidare; inget annat bord får ta det, men samma
//   bord får ta tillbaka sitt eget; högst 10 gamla namn per bord (422 table_address_history_full);
// - fel revision ger 409 studio_conflict och ett namn hos ett annat bord 409 table_address_taken;
// - spelbordet måste stå i bolagets aktuella paket (404 table_not_found), så inget bolag kan ge
//   ett annat bolags spelbord en adress. Allt läses och skrivs i bolagets eget scope.
// Tolerant före 028: läsningarna svarar null (koden table_addresses_unavailable, se
// tableAddressesAvailable) och skrivningarna nekas med 503 table_addresses_unavailable
// respektive portal_settings_unavailable. Kontrollen nämner aldrig en saknad tabell, så den
// kan inte avbryta anroparens transaktion.
import { createHash } from 'node:crypto';
import { StudioStorageError, canonicalStudioJson } from '../../studio-registry/server/storage-contract.mjs';
import { OPERATOR_PORTAL_STORAGE_VERSION, PORTAL_SETTINGS_ACTION, TABLE_ADDRESS_ACTION } from './operator-audit-actions.mjs';

export const TABLE_ADDRESSES_UNAVAILABLE = 'table_addresses_unavailable';
export const PORTAL_SETTINGS_UNAVAILABLE = 'portal_settings_unavailable';
export const TABLE_ADDRESS_HISTORY_LIMIT = 10;
export const PORTAL_LOGO_MAX_BYTES = 131072;
export const PORTAL_EMBED_ORIGINS_MAX = 5;
export const PORTAL_LOGO_TYPES = Object.freeze(['image/png', 'image/webp']);
// Samma form som 028:s CHECK. P1 (packages/navigation/table-address.mjs) bär samma regel för
// rutten; den här kopian håller lagret oberoende av den.
const addressPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const isStoredTableAddress = value => typeof value === 'string' && value.length >= 2 && value.length <= 48 && addressPattern.test(value);
const roomPattern = /^[a-z][a-z0-9-]{0,63}$/;
const reservedRooms = new Set(['original', 'constructor', 'prototype']);
const accentPattern = /^#[0-9a-f]{6}$/;
const hostPattern = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const fail = (code, status = 503) => { throw new StudioStorageError(code, status); };
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function roomText(value) {
  if (typeof value !== 'string' || !roomPattern.test(value) || reservedRooms.has(value)) fail('studio_invalid_data', 422);
  return value;
}

/** A sorted, duplicate-free list of at most five https origins exactly as URL#origin prints them. */
export function canonicalEmbedOrigins(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > PORTAL_EMBED_ORIGINS_MAX) fail('portal_settings_invalid', 422);
  const origins = value.map(item => {
    if (typeof item !== 'string' || item.length > 270) fail('portal_settings_invalid', 422);
    let url;
    try { url = new URL(item); } catch { fail('portal_settings_invalid', 422); }
    if (url.protocol !== 'https:' || url.origin !== item || !hostPattern.test(url.hostname) || url.hostname.length > 253) fail('portal_settings_invalid', 422);
    return item;
  });
  if (new Set(origins).size !== origins.length) fail('portal_settings_invalid', 422);
  return canonicalStudioJson([...origins].sort());
}

function logoBytes(value, type) {
  if (!(value instanceof Uint8Array) || value.byteLength < 1 || value.byteLength > PORTAL_LOGO_MAX_BYTES || !PORTAL_LOGO_TYPES.includes(type)) fail('portal_logo_invalid', 422);
  const bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const webp = bytes.length >= 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP';
  if (type === 'image/png' ? !png : !webp) fail('portal_logo_invalid', 422);
  return Buffer.from(bytes);
}

/**
 * deps come from createOperatorStore: query (scope as $1/$2), withOperatorLock, lockOperator,
 * auditWrite, clock and the store's own input readers, so validation and journal match the rest.
 */
export function createOperatorPortalStorage({ scope, query, withOperatorLock, lockOperator, auditWrite, clock, ownValue, optionalOwn, idText, integer, actorOf, actorIdOf }) {
  let ready = false; // Only a positive answer is kept: 028 applied later is seen without a restart.
  async function readyWith(run) {
    if (ready) return true;
    const rows = await run(`/* operator-store:portal-ready */ SELECT
        (SELECT count(*)::integer FROM croupier_studio.storage_migrations WHERE version=$3) AS ledgered,
        (to_regclass('croupier_studio.operator_table_addresses') IS NOT NULL
          AND to_regclass('croupier_studio.operator_portal_settings') IS NOT NULL) AS present
      WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL`, [OPERATOR_PORTAL_STORAGE_VERSION]);
    ready = rows.length === 1 && Number(rows[0].ledgered) === 1 && rows[0].present === true;
    return ready;
  }
  const tableAddressesAvailable = () => readyWith(query);

  function addressRow(row, operatorId) {
    if (!row || row.environment_id !== scope.environment || row.workspace_id !== scope.workspaceId || row.operator_id !== operatorId
      || !isStoredTableAddress(row.address) || !['current', 'previous'].includes(row.state)) fail('studio_corrupt_operator');
    return Object.freeze({ roomId: roomText(row.room_id), address: row.address, state: row.state,
      revision: integer(row.revision, 1, 'studio_corrupt_operator', 503), updatedAtMs: integer(row.occurred_at_ms, 0, 'studio_corrupt_operator', 503) });
  }
  const addressColumns = 'environment_id,workspace_id,operator_id,address,room_id,state,revision,occurred_at_ms';

  /** Every address of the company, current first per table; null before 028. */
  async function listTableAddresses(operatorId) {
    operatorId = idText(operatorId);
    if (!await readyWith(query)) return null;
    const rows = await query(`/* operator-store:list-table-addresses */ SELECT ${addressColumns}
      FROM croupier_studio.operator_table_addresses WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3
      ORDER BY room_id, state, address LIMIT 2000`, [operatorId]);
    return Object.freeze(rows.map(row => addressRow(row, operatorId)));
  }

  /** {roomId, state, current} for a name of this company, else null (also before 028). */
  async function resolveTableAddress(operatorId, address) {
    operatorId = idText(operatorId);
    if (!isStoredTableAddress(address) || !await readyWith(query)) return null;
    const rows = await query(`/* operator-store:resolve-table-address */ SELECT a.room_id, a.state, c.address AS current
      FROM croupier_studio.operator_table_addresses a
      LEFT JOIN croupier_studio.operator_table_addresses c ON c.environment_id=a.environment_id AND c.workspace_id=a.workspace_id
        AND c.operator_id=a.operator_id AND c.room_id=a.room_id AND c.state='current'
      WHERE a.environment_id=$1 AND a.workspace_id=$2 AND a.operator_id=$3 AND a.address=$4 LIMIT 2`, [operatorId, address]);
    if (rows.length > 1) fail('studio_corrupt_operator');
    if (!rows.length) return null;
    const [row] = rows;
    if (!['current', 'previous'].includes(row.state) || row.current !== null && !isStoredTableAddress(row.current)
      || row.state === 'current' && row.current !== address) fail('studio_corrupt_operator');
    return Object.freeze({ roomId: roomText(row.room_id), state: row.state, current: row.current });
  }

  async function packageTables(txQuery, operatorId) {
    const rows = await txQuery(`/* operator-store:table-address-package */ SELECT tables FROM croupier_studio.operator_packages p
      WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 ORDER BY package_revision DESC LIMIT 1`, [operatorId]);
    if (!rows.length) return [];
    let tables;
    try { tables = JSON.parse(rows[0].tables); } catch { fail('studio_corrupt_operator'); }
    if (!Array.isArray(tables)) fail('studio_corrupt_operator');
    return tables;
  }

  /**
   * Gives a table a new address in one transaction under the company lock. expectedRevision is the
   * revision of the table's current address (0 when it has none). The same name again is a no-op.
   */
  async function setTableAddress(input = {}) {
    actorOf(input);
    const operatorId = idText(ownValue(input, 'operatorId')), roomId = roomText(ownValue(input, 'roomId'));
    const address = ownValue(input, 'address');
    if (!isStoredTableAddress(address)) fail('table_address_invalid', 422);
    const expected = integer(ownValue(input, 'expectedRevision'), 0, 'studio_invalid_data', 422);
    return withOperatorLock(async txQuery => {
      if (!await readyWith(txQuery)) fail(TABLE_ADDRESSES_UNAVAILABLE, 503);
      if (!await lockOperator(txQuery, operatorId)) fail('studio_operator_not_found', 404);
      if (!(await packageTables(txQuery, operatorId)).includes(roomId)) fail('table_not_found', 404);
      // The table's own rows and the requested name, locked: the company lock already serializes
      // writers, the row lock keeps the read and the write on one row version.
      const rows = (await txQuery(`/* operator-store:table-address-rows */ SELECT ${addressColumns}
        FROM croupier_studio.operator_table_addresses WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3
          AND (room_id=$4 OR address=$5) ORDER BY address FOR UPDATE`, [operatorId, roomId, address])).map(row => addressRow(row, operatorId));
      const own = rows.filter(row => row.roomId === roomId), current = own.filter(row => row.state === 'current');
      if (current.length > 1) fail('studio_corrupt_operator');
      const before = current[0] ?? null;
      if ((before?.revision ?? 0) !== expected) fail('studio_conflict', 409);
      const holder = rows.find(row => row.address === address);
      if (holder && holder.roomId !== roomId) fail('table_address_taken', 409);
      if (before?.address === address) return Object.freeze({ operatorId, roomId, address, revision: before.revision, previous: Object.freeze(own.filter(row => row.state === 'previous').map(row => row.address)), changed: false });
      const previousAfter = own.filter(row => row.state === 'previous' && row.address !== address).length + (before ? 1 : 0);
      if (previousAfter > TABLE_ADDRESS_HISTORY_LIMIT) fail('table_address_history_full', 422);
      const revision = expected + 1, at = clock(), actorId = actorIdOf(input);
      if (before) {
        const demoted = await txQuery(`/* operator-store:table-address-demote */ UPDATE croupier_studio.operator_table_addresses
          SET state='previous' WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND address=$4 AND room_id=$5 AND state='current'
          RETURNING address`, [operatorId, before.address, roomId]);
        if (demoted.length !== 1) fail('studio_conflict', 409);
      }
      const written = holder
        ? await txQuery(`/* operator-store:table-address-reclaim */ UPDATE croupier_studio.operator_table_addresses
            SET state='current', revision=$6, actor_id=$7, occurred_at_ms=$8
            WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND address=$4 AND room_id=$5 AND state='previous'
            RETURNING ${addressColumns}`, [operatorId, address, roomId, revision, actorId, at])
        : await txQuery(`/* operator-store:table-address-insert */ INSERT INTO croupier_studio.operator_table_addresses
            (environment_id,workspace_id,operator_id,address,room_id,state,revision,actor_id,occurred_at_ms)
            VALUES ($1,$2,$3,$4,$5,'current',$6,$7,$8) RETURNING ${addressColumns}`, [operatorId, address, roomId, revision, actorId, at]);
      if (written.length !== 1) fail('studio_conflict', 409);
      const saved = addressRow(written[0], operatorId);
      await auditWrite(txQuery, input, { operatorId, action: TABLE_ADDRESS_ACTION, resourceType: 'package', resourceId: roomId,
        beforeRevision: before?.revision ?? null, afterRevision: saved.revision,
        before: before ? { address: before.address } : null, after: { address: saved.address } });
      const previous = [...own.filter(row => row.state === 'previous' && row.address !== address).map(row => row.address), ...(before ? [before.address] : [])].sort();
      return Object.freeze({ operatorId, roomId, address: saved.address, revision: saved.revision, previous: Object.freeze(previous), changed: true });
    });
  }

  const settingsColumns = `environment_id,workspace_id,operator_id,accent,logo_type,embed_origins,revision,occurred_at_ms,
    octet_length(logo) AS logo_size,encode(sha256(logo),'hex') AS logo_sha256`;
  function settingsRow(row, operatorId) {
    if (!row) return Object.freeze({ operatorId, revision: 0, accent: null, logoType: null, logoSize: null, logoSha256: null, embedOrigins: Object.freeze([]), updatedAtMs: null });
    if (row.environment_id !== scope.environment || row.workspace_id !== scope.workspaceId || row.operator_id !== operatorId
      || row.accent !== null && !accentPattern.test(row.accent) || row.logo_type !== null && !PORTAL_LOGO_TYPES.includes(row.logo_type)
      || (row.logo_type === null) !== (row.logo_size === null)) fail('studio_corrupt_operator');
    let origins;
    try { origins = JSON.parse(row.embed_origins); if (canonicalEmbedOrigins(origins) !== row.embed_origins) throw Error(); } catch { fail('studio_corrupt_operator'); }
    return Object.freeze({ operatorId, revision: integer(row.revision, 1, 'studio_corrupt_operator', 503), accent: row.accent, logoType: row.logo_type,
      logoSize: row.logo_size === null ? null : integer(row.logo_size, 1, 'studio_corrupt_operator', 503), logoSha256: row.logo_sha256,
      embedOrigins: Object.freeze(origins), updatedAtMs: integer(row.occurred_at_ms, 0, 'studio_corrupt_operator', 503) });
  }
  const settingsAudit = settings => settings.revision === 0 ? null
    : { accent: settings.accent, logoType: settings.logoType, logoSize: settings.logoSize, logoSha256: settings.logoSha256, embedOrigins: [...settings.embedOrigins] };

  /** The company's portal settings without the logo bytes (revision 0 when unset); null before 028. */
  async function getPortalSettings(operatorId) {
    operatorId = idText(operatorId);
    if (!await readyWith(query)) return null;
    const rows = await query(`/* operator-store:portal-settings */ SELECT ${settingsColumns}
      FROM croupier_studio.operator_portal_settings WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 LIMIT 2`, [operatorId]);
    if (rows.length > 1) fail('studio_corrupt_operator');
    return settingsRow(rows[0] ?? null, operatorId);
  }

  /** {type, bytes, sha256, revision} for a saved logo; null without one and before 028. */
  async function getPortalLogo(operatorId) {
    operatorId = idText(operatorId);
    if (!await readyWith(query)) return null;
    const rows = await query(`/* operator-store:portal-logo */ SELECT logo_type, encode(logo,'base64') AS logo, revision
      FROM croupier_studio.operator_portal_settings WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND logo IS NOT NULL LIMIT 2`, [operatorId]);
    if (rows.length > 1) fail('studio_corrupt_operator');
    if (!rows.length) return null;
    const bytes = Buffer.from(String(rows[0].logo).replace(/\s+/g, ''), 'base64');
    if (!PORTAL_LOGO_TYPES.includes(rows[0].logo_type) || !bytes.length || bytes.length > PORTAL_LOGO_MAX_BYTES) fail('studio_corrupt_operator');
    return Object.freeze({ type: rows[0].logo_type, bytes, sha256: sha256(bytes), revision: integer(rows[0].revision, 1, 'studio_corrupt_operator', 503) });
  }

  /**
   * Replaces accent and embedOrigins, and the logo when the input names `logo` (null removes it,
   * bytes with logoType replace it; without the key the saved logo stays). expectedRevision is the
   * saved revision, 0 before the first save.
   */
  async function setPortalSettings(input = {}) {
    actorOf(input);
    const operatorId = idText(ownValue(input, 'operatorId'));
    const expected = integer(ownValue(input, 'expectedRevision'), 0, 'studio_invalid_data', 422);
    const accent = ownValue(input, 'accent');
    if (accent !== null && (typeof accent !== 'string' || !accentPattern.test(accent))) fail('portal_settings_invalid', 422);
    const origins = canonicalEmbedOrigins(ownValue(input, 'embedOrigins'));
    const replaceLogo = Object.hasOwn(input, 'logo');
    const logo = replaceLogo ? ownValue(input, 'logo') : undefined;
    const logoType = replaceLogo && logo !== null ? ownValue(input, 'logoType') : null;
    const bytes = replaceLogo && logo !== null ? logoBytes(logo, logoType) : null;
    if (replaceLogo && logo === null && optionalOwn(input, 'logoType') != null) fail('portal_logo_invalid', 422);
    return withOperatorLock(async txQuery => {
      if (!await readyWith(txQuery)) fail(PORTAL_SETTINGS_UNAVAILABLE, 503);
      if (!await lockOperator(txQuery, operatorId)) fail('studio_operator_not_found', 404);
      const found = await txQuery(`/* operator-store:portal-settings-lock */ SELECT ${settingsColumns}
        FROM croupier_studio.operator_portal_settings WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 FOR UPDATE`, [operatorId]);
      if (found.length > 1) fail('studio_corrupt_operator');
      const before = settingsRow(found[0] ?? null, operatorId);
      if (before.revision !== expected) fail('studio_conflict', 409);
      const revision = expected + 1, at = clock(), actorId = actorIdOf(input);
      const encoded = bytes === null ? null : bytes.toString('base64');
      const written = before.revision === 0
        ? await txQuery(`/* operator-store:portal-settings-insert */ INSERT INTO croupier_studio.operator_portal_settings
            (environment_id,workspace_id,operator_id,accent,logo,logo_type,embed_origins,revision,actor_id,occurred_at_ms)
            VALUES ($1,$2,$3,$4,decode($5,'base64'),$6,$7,$8,$9,$10) RETURNING ${settingsColumns}`,
          [operatorId, accent, encoded, logoType, origins, revision, actorId, at])
        : await txQuery(`/* operator-store:portal-settings-update */ UPDATE croupier_studio.operator_portal_settings
            SET accent=$4, logo=CASE WHEN $5::boolean THEN decode($6,'base64') ELSE logo END,
              logo_type=CASE WHEN $5::boolean THEN $7 ELSE logo_type END, embed_origins=$8, revision=$9, actor_id=$10, occurred_at_ms=$11
            WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND revision=$12 RETURNING ${settingsColumns}`,
          [operatorId, accent, replaceLogo, encoded, logoType, origins, revision, actorId, at, expected]);
      if (written.length !== 1) fail('studio_conflict', 409);
      const saved = settingsRow(written[0], operatorId);
      await auditWrite(txQuery, input, { operatorId, action: PORTAL_SETTINGS_ACTION, resourceType: 'operator', resourceId: operatorId,
        beforeRevision: before.revision || null, afterRevision: saved.revision, before: settingsAudit(before), after: settingsAudit(saved) });
      return saved;
    });
  }

  return Object.freeze({ tableAddressesAvailable, listTableAddresses, resolveTableAddress, setTableAddress, getPortalSettings, getPortalLogo, setPortalSettings });
}
