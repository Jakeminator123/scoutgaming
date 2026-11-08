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
// - spelbordet måste stå i bolagets aktuella paket, både när ett namn sätts (404 table_not_found)
//   och när det slås upp (null), så inget bolag kan ge eller nå ett bord som det inte har. Paketet
//   läses med operator-store:s egen läsväg (currentPackageWith). Allt i bolagets eget scope.
// Tolerant före 028: läsningarna svarar null (koden table_addresses_unavailable, se
// tableAddressesAvailable) och skrivningarna nekas med 503 table_addresses_unavailable
// respektive portal_settings_unavailable. Kontrollen nämner aldrig en saknad tabell, så den
// kan inte avbryta anroparens transaktion. Ett ja hålls i en kort cache per pool och scope
// (modulnivå, READY_TTL_MS); ett fel om saknad tabell (undefined_table, till exempel efter en
// framåtmigrering som tar bort tabellerna) tömmer den och ger tolerant läge utan omstart.
import { createHash } from 'node:crypto';
import { StudioStorageError, canonicalStudioJson } from '../../studio-registry/server/storage-contract.mjs';
import { stillImageStructure } from '../../shared/image-signature.mjs';
import { OPERATOR_PORTAL_STORAGE_VERSION, PORTAL_SETTINGS_ACTION, TABLE_ADDRESS_ACTION } from './operator-audit-actions.mjs';
// Från packages/shared, inte packages/navigation: Studio-workerns image kopierar inte navigationen.
import { isTableAddress } from '../../shared/table-address-name.mjs';

export const TABLE_ADDRESSES_UNAVAILABLE = 'table_addresses_unavailable';
export const PORTAL_SETTINGS_UNAVAILABLE = 'portal_settings_unavailable';
export const PORTAL_LOGO_DECODER_UNAVAILABLE = 'portal_logo_decoder_unavailable';
export const TABLE_ADDRESS_HISTORY_LIMIT = 10;
export const PORTAL_LOGO_MAX_BYTES = 131072;
export const PORTAL_LOGO_MAX_SIDE = 2048;
export const PORTAL_EMBED_ORIGINS_MAX = 5;
export const PORTAL_LOGO_TYPES = Object.freeze(['image/png', 'image/webp']);
const READY_TTL_MS = 60000;
// Samma form som 028:s CHECK och rutten (packages/shared/table-address-name.mjs är enda källan).
export const isStoredTableAddress = isTableAddress;
const roomPattern = /^[a-z][a-z0-9-]{0,63}$/;
const reservedRooms = new Set(['original', 'constructor', 'prototype']);
const accentPattern = /^#[0-9a-f]{6}$/;
const sha256Pattern = /^[a-f0-9]{64}$/;
const hostPattern = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const fail = (code, status = 503) => { throw new StudioStorageError(code, status); };
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
// studioStorageFailure marks undefined_table (42P01) without changing the public code.
const missingTable = error => error?.undefinedTable === true;
// pool → Map(scope key → time until which 028 counts as ready). Only a yes is kept, so 028
// applied later is seen on the next call; stores made per request share the answer.
const readiness = new WeakMap();

// A table id from the caller is a client error (422); a stored one that fails is corrupt data (503).
function roomText(value, code = 'studio_invalid_data', status = 422) {
  if (typeof value !== 'string' || !roomPattern.test(value) || reservedRooms.has(value)) fail(code, status);
  return value;
}
const storedRoom = value => roomText(value, 'studio_corrupt_operator', 503);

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

// pg gives bytea as a Buffer, PGlite without pg's parsers as a Uint8Array: both are a Uint8Array.
const storedBytes = value => value instanceof Uint8Array ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : null;

/**
 * deps come from createOperatorStore: pool (the readiness cache's key), query (scope as $1/$2),
 * withOperatorLock, lockOperator, auditWrite, clock, currentPackageWith (the package read), the
 * optional image decoder and the store's own input readers, so validation and journal match the rest.
 */
export function createOperatorPortalStorage({ pool, scope, query, withOperatorLock, lockOperator, auditWrite, clock, currentPackageWith, decodeImage = null,
  ownValue, optionalOwn, idText, integer, actorOf, auditActorId }) {
  const key = `${scope.environment}\u0000${scope.workspaceId}`;
  const keyed = pool !== null && (typeof pool === 'object' || typeof pool === 'function');
  let cache = keyed ? readiness.get(pool) : new Map();
  if (!cache) readiness.set(pool, cache = new Map());
  const forget = () => { cache.delete(key); };
  async function readyWith(run) {
    if ((cache.get(key) ?? 0) > Date.now()) return true;
    const rows = await run(`/* operator-store:portal-ready */ SELECT
        (SELECT count(*)::integer FROM croupier_studio.storage_migrations WHERE version=$3) AS ledgered,
        (to_regclass('croupier_studio.operator_table_addresses') IS NOT NULL
          AND to_regclass('croupier_studio.operator_portal_settings') IS NOT NULL) AS present
      WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL`, [OPERATOR_PORTAL_STORAGE_VERSION]);
    const ready = rows.length === 1 && Number(rows[0].ledgered) === 1 && rows[0].present === true;
    if (ready) cache.set(key, Date.now() + READY_TTL_MS); else forget();
    return ready;
  }
  const tableAddressesAvailable = () => readyWith(query);
  // A read before 028, or after its tables are gone, is null; a write is refused with its own code.
  async function tolerantRead(read) {
    if (!await readyWith(query)) return null;
    try { return await read(); } catch (error) { if (missingTable(error)) { forget(); return null; } throw error; }
  }
  async function tolerantWrite(code, work) {
    try { return await withOperatorLock(async txQuery => { if (!await readyWith(txQuery)) fail(code, 503); return work(txQuery); }); }
    catch (error) { if (missingTable(error)) { forget(); fail(code, 503); } throw error; }
  }
  // The store's own action, whatever action the caller's audit context names.
  function auditInput(input, action) {
    const supplied = optionalOwn(input, 'audit');
    return supplied === undefined ? input : { ...input, audit: { ...supplied, action } };
  }
  // The tables of the company's current package, through operator-store's own read and checks.
  async function currentPackage(run, operatorId) {
    const pack = await currentPackageWith(run, operatorId);
    if (pack && pack.operatorId !== operatorId) fail('studio_corrupt_operator');
    return pack;
  }
  const packageTables = async (run, operatorId) => (await currentPackage(run, operatorId))?.tables ?? [];

  function addressRow(row, operatorId) {
    if (!row || row.environment_id !== scope.environment || row.workspace_id !== scope.workspaceId || row.operator_id !== operatorId
      || !isStoredTableAddress(row.address) || !['current', 'previous'].includes(row.state)) fail('studio_corrupt_operator');
    return Object.freeze({ roomId: storedRoom(row.room_id), address: row.address, state: row.state,
      revision: integer(row.revision, 1, 'studio_corrupt_operator', 503), updatedAtMs: integer(row.occurred_at_ms, 0, 'studio_corrupt_operator', 503) });
  }
  const addressColumns = 'environment_id,workspace_id,operator_id,address,room_id,state,revision,occurred_at_ms';

  /** Every address of the company, current first per table; null before 028. */
  async function listTableAddresses(operatorId) {
    operatorId = idText(operatorId);
    return tolerantRead(async () => {
      const rows = await query(`/* operator-store:list-table-addresses */ SELECT ${addressColumns}
        FROM croupier_studio.operator_table_addresses WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3
        ORDER BY room_id, state, address LIMIT 2000`, [operatorId]);
      return Object.freeze(rows.map(row => addressRow(row, operatorId)));
    });
  }

  /**
   * {roomId, state, current} for a name of this company whose table is in its current package,
   * else null (also before 028): an old name never leads to a table the company no longer has.
   * With {withPackage: true} the result also carries the package that check read (package), so a
   * caller that needs it (the engine's table address) does not read it a second time.
   */
  async function resolveTableAddress(operatorId, address, { withPackage = false } = {}) {
    operatorId = idText(operatorId);
    if (!isStoredTableAddress(address)) return null;
    return tolerantRead(async () => {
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
      const roomId = storedRoom(row.room_id);
      const pack = await currentPackage(query, operatorId);
      if (!pack?.tables.includes(roomId)) return null;
      return Object.freeze({ roomId, state: row.state, current: row.current, ...(withPackage === true ? { package: pack } : {}) });
    });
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
    return tolerantWrite(TABLE_ADDRESSES_UNAVAILABLE, async txQuery => {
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
      const revision = expected + 1, at = clock(), actorId = auditActorId(input);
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
      await auditWrite(txQuery, auditInput(input, TABLE_ADDRESS_ACTION), { operatorId, action: TABLE_ADDRESS_ACTION, resourceType: 'package', resourceId: roomId,
        beforeRevision: before?.revision ?? null, afterRevision: saved.revision,
        before: before ? { address: before.address } : null, after: { address: saved.address } });
      const previous = [...own.filter(row => row.state === 'previous' && row.address !== address).map(row => row.address), ...(before ? [before.address] : [])].sort();
      return Object.freeze({ operatorId, roomId, address: saved.address, revision: saved.revision, previous: Object.freeze(previous), changed: true });
    });
  }

  // A logo is stored only as a whole still PNG or WebP with nothing after the image's end
  // (stillImageStructure), with sides up to PORTAL_LOGO_MAX_SIDE, that the decoder decodes to the
  // same format and size. Without a decoder a logo is refused rather than accepted unchecked.
  async function logoBytes(value, type) {
    if (!(value instanceof Uint8Array) || value.byteLength < 1 || value.byteLength > PORTAL_LOGO_MAX_BYTES || !PORTAL_LOGO_TYPES.includes(type)) fail('portal_logo_invalid', 422);
    const bytes = Buffer.from(value); // a copy: the caller cannot change what was checked
    const size = stillImageStructure(type, bytes, { maxSide: PORTAL_LOGO_MAX_SIDE });
    if (!size) fail('portal_logo_invalid', 422);
    if (typeof decodeImage !== 'function') fail(PORTAL_LOGO_DECODER_UNAVAILABLE, 503);
    let decoded;
    try { decoded = await decodeImage(bytes, type); } catch { fail('portal_logo_invalid', 422); }
    if (decoded?.format !== type.slice('image/'.length) || decoded.width !== size.width || decoded.height !== size.height
      || (decoded.pages ?? 1) !== 1) fail('portal_logo_invalid', 422);
    return bytes;
  }

  const settingsColumns = `environment_id,workspace_id,operator_id,accent,logo_type,logo_sha256,embed_origins,revision,occurred_at_ms,
    octet_length(logo) AS logo_size`;
  function settingsRow(row, operatorId) {
    if (!row) return Object.freeze({ operatorId, revision: 0, accent: null, logoType: null, logoSize: null, logoSha256: null, embedOrigins: Object.freeze([]), updatedAtMs: null });
    if (row.environment_id !== scope.environment || row.workspace_id !== scope.workspaceId || row.operator_id !== operatorId
      || row.accent !== null && !accentPattern.test(row.accent) || row.logo_type !== null && !PORTAL_LOGO_TYPES.includes(row.logo_type)
      || row.logo_sha256 !== null && !sha256Pattern.test(row.logo_sha256)
      || (row.logo_type === null) !== (row.logo_size === null) || (row.logo_type === null) !== (row.logo_sha256 === null)) fail('studio_corrupt_operator');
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
    return tolerantRead(async () => {
      const rows = await query(`/* operator-store:portal-settings */ SELECT ${settingsColumns}
        FROM croupier_studio.operator_portal_settings WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 LIMIT 2`, [operatorId]);
      if (rows.length > 1) fail('studio_corrupt_operator');
      return settingsRow(rows[0] ?? null, operatorId);
    });
  }

  /** {type, bytes, sha256, revision} for a saved logo; null without one and before 028. */
  async function getPortalLogo(operatorId) {
    operatorId = idText(operatorId);
    return tolerantRead(async () => {
      const rows = await query(`/* operator-store:portal-logo */ SELECT logo_type, logo, logo_sha256, revision
        FROM croupier_studio.operator_portal_settings WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND logo IS NOT NULL LIMIT 2`, [operatorId]);
      if (rows.length > 1) fail('studio_corrupt_operator');
      if (!rows.length) return null;
      const [row] = rows, bytes = storedBytes(row.logo);
      if (!PORTAL_LOGO_TYPES.includes(row.logo_type) || !bytes?.length || bytes.length > PORTAL_LOGO_MAX_BYTES
        || typeof row.logo_sha256 !== 'string' || !sha256Pattern.test(row.logo_sha256)) fail('studio_corrupt_operator');
      return Object.freeze({ type: row.logo_type, bytes, sha256: row.logo_sha256, revision: integer(row.revision, 1, 'studio_corrupt_operator', 503) });
    });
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
    if (replaceLogo && logo === null && optionalOwn(input, 'logoType') != null) fail('portal_logo_invalid', 422);
    const logoType = replaceLogo && logo !== null ? ownValue(input, 'logoType') : null;
    const bytes = replaceLogo && logo !== null ? await logoBytes(logo, logoType) : null;
    const logoHash = bytes === null ? null : sha256(bytes);
    return tolerantWrite(PORTAL_SETTINGS_UNAVAILABLE, async txQuery => {
      if (!await lockOperator(txQuery, operatorId)) fail('studio_operator_not_found', 404);
      const found = await txQuery(`/* operator-store:portal-settings-lock */ SELECT ${settingsColumns}
        FROM croupier_studio.operator_portal_settings WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 FOR UPDATE`, [operatorId]);
      if (found.length > 1) fail('studio_corrupt_operator');
      const before = settingsRow(found[0] ?? null, operatorId);
      if (before.revision !== expected) fail('studio_conflict', 409);
      const revision = expected + 1, at = clock(), actorId = auditActorId(input);
      const written = before.revision === 0
        ? await txQuery(`/* operator-store:portal-settings-insert */ INSERT INTO croupier_studio.operator_portal_settings
            (environment_id,workspace_id,operator_id,accent,logo,logo_type,logo_sha256,embed_origins,revision,actor_id,occurred_at_ms)
            VALUES ($1,$2,$3,$4,$5::bytea,$6,$7,$8,$9,$10,$11) RETURNING ${settingsColumns}`,
          [operatorId, accent, bytes, logoType, logoHash, origins, revision, actorId, at])
        : await txQuery(`/* operator-store:portal-settings-update */ UPDATE croupier_studio.operator_portal_settings
            SET accent=$4, logo=CASE WHEN $5::boolean THEN $6::bytea ELSE logo END,
              logo_type=CASE WHEN $5::boolean THEN $7 ELSE logo_type END, logo_sha256=CASE WHEN $5::boolean THEN $8 ELSE logo_sha256 END,
              embed_origins=$9, revision=$10, actor_id=$11, occurred_at_ms=$12
            WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND revision=$13 RETURNING ${settingsColumns}`,
          [operatorId, accent, replaceLogo, bytes, logoType, logoHash, origins, revision, actorId, at, expected]);
      if (written.length !== 1) fail('studio_conflict', 409);
      const saved = settingsRow(written[0], operatorId);
      await auditWrite(txQuery, auditInput(input, PORTAL_SETTINGS_ACTION), { operatorId, action: PORTAL_SETTINGS_ACTION, resourceType: 'operator', resourceId: operatorId,
        beforeRevision: before.revision || null, afterRevision: saved.revision, before: settingsAudit(before), after: settingsAudit(saved) });
      return saved;
    });
  }

  return Object.freeze({ tableAddressesAvailable, listTableAddresses, resolveTableAddress, setTableAddress, getPortalSettings, getPortalLogo, setPortalSettings });
}
