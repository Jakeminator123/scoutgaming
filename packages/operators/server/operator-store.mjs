// Operator tenant storage. Ownership is environment_id + workspace_id + operator_id.
// A request slug is only a lookup key inside this scope. It is never an owner.
// Membership user_id stores croupier_auth.users.id rendered as text. It is not
// the username and not a digest of the username: usernames can change, the
// numeric identity does not. The text must match the partner-policy id pattern
// so it can be compared with account.userId.
// Every configuration write and its operator_audit_events row commit together.
// A missing/unwritable journal rejects the mutation; server logging is not durability.
// Branding is package data. It is not a permission boundary.
import { createHash, randomUUID } from 'node:crypto';
import {lockLayerAssetScope} from '../../studio-registry/server/layer-asset-lifecycle.mjs';
import {assertPresentationAvailable} from '../../studio-registry/server/presentation-availability.mjs';
import { validatePresentationBranding, isExtendedPresentationEnvelope, PRESENTATION_STORAGE_KEY, assertExtendedPresentationStorage } from '../../presentation/server/presentation-storage.mjs';
import { publicEditableBranding } from '../contracts/branding.mjs';
import { PACKAGE_ROOMS_MAX_TEXT, checkPackageRooms, validatePackageRooms } from '../../presentation/contracts/package-rooms.mjs';
import { readPackagePresentation,decodePresentationPackage } from '../../presentation/server/presentation-package.mjs';
import { OPERATOR_LIFECYCLE_KEY, readOperatorLifecycle, isDeletedOperatorLifecycle } from './operator-lifecycle.mjs';
// Samma nyckel som PARTNER_ASSIGNMENT_KEY (packages/presentation/server/presentation-package.mjs).
const ASSIGNMENT_KEY = 'assignment';
import { OPERATOR_AUDIT_ACTIONS, PARTNER_REQUEST_ACTIONS, PARTNER_TABLE_ACTIONS, PARTNER_JOURNAL_STORAGE_VERSION } from './operator-audit-actions.mjs';
import { createOperatorPortalStorage } from './operator-portal-store.mjs';
import { isAdministratorRole } from '../../studio-access/account-role.mjs';
import { PARTNER_PERMISSIONS, isPartnerPermission, isOperatorAdmin } from '../../studio-access/server/partner-access-policy.mjs';
import {
  StudioStorageError, canonicalStudioJson, cloneStudioJson, studioStorageFailure, validateActor, validateStudioScope,
} from '../../studio-registry/server/storage-contract.mjs';

const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/;
const slugPattern = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const tokenPattern = /^[a-z][a-z0-9-]{0,63}$/;
const reservedTokens = new Set(['original', 'constructor', 'prototype']);
const operatorStatuses = new Set(['active', 'suspended']);
const membershipStatuses = new Set(['active', 'suspended', 'invited']);
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const auditClasses = new Set(['internal-admin', 'partner', 'activation', 'system']);
// `rooms` (Studio 023) through the row's JSON: NULL both before the column exists and when unset,
// so one SELECT serves every deployment during the migration. Callers alias the table as p.
const packageColumns = "environment_id,workspace_id,operator_id,package_revision,lanes,games,tables,branding,published_at_ms,to_jsonb(p)->>'rooms' AS rooms";
// Speglar journalens CHECK (006, utökad av 022 med partnerns egna åtgärder och begäran).
const auditActions = new Set(OPERATOR_AUDIT_ACTIONS);
const tableActions = new Set(PARTNER_TABLE_ACTIONS);
const requestActions = new Set(PARTNER_REQUEST_ACTIONS);
// Begäranden per bolag och glidande timme (recordPartnerRequest).
export const PARTNER_REQUEST_LIMIT = 20;
export const PARTNER_REQUEST_WINDOW_MS = 60 * 60 * 1000;
// The draft chain's own rows, read into the journal from operator_branding_drafts.
const draftActions = new Set(['draft.save', 'draft.restore', 'draft.publish']);
const fail = (code, status = 503) => { throw new StudioStorageError(code, status); };

function plain(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function ownValue(value, key) {
  if (!plain(value)) fail('studio_invalid_data', 422);
  const property = Object.getOwnPropertyDescriptor(value, key);
  if (!property || !Object.hasOwn(property, 'value')) fail('studio_invalid_data', 422);
  return property.value;
}

function optionalOwn(value, key) {
  if (!plain(value) || !Object.hasOwn(value, key)) return undefined;
  return ownValue(value, key);
}

function actorOf(input) {
  if (!plain(input) || !Object.hasOwn(input, 'actor')) fail('studio_invalid_actor', 422);
  const property = Object.getOwnPropertyDescriptor(input, 'actor');
  if (!property || !Object.hasOwn(property, 'value')) fail('studio_invalid_actor', 422);
  return validateActor(property.value);
}

function idText(value, code = 'studio_invalid_data', status = 422) {
  if (typeof value !== 'string' || !idPattern.test(value)) fail(code, status);
  return value;
}

function slugText(value, code = 'studio_invalid_data', status = 422) {
  if (typeof value !== 'string' || value.length > 63 || !slugPattern.test(value)) fail(code, status);
  return value;
}

function labelText(value, max, code = 'studio_invalid_data', status = 422) {
  if (typeof value !== 'string' || value.length < 1 || value.length > max || value.trim() !== value
    || /[\u0000-\u001f\u007f-\u009f]/.test(value)) fail(code, status);
  return value;
}

function integer(value, min, code, status) {
  if (typeof value === 'string') {
    if (!/^(?:0|[1-9]\d*)$/.test(value)) fail(code, status);
    value = Number(value);
  }
  if (!Number.isSafeInteger(value) || value < min) fail(code, status);
  return value;
}

function statusText(value, allowed, code, status) {
  if (typeof value !== 'string' || !allowed.has(value)) fail(code, status);
  return value;
}

function canonicalPermissions(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype
    || value.length > PARTNER_PERMISSIONS.length || new Set(value).size !== value.length
    || value.some(item => !isPartnerPermission(item))) fail('studio_invalid_data', 422);
  const ordered = PARTNER_PERMISSIONS.filter(item => value.includes(item));
  const text = canonicalStudioJson(ordered);
  if (text.length > 4000) fail('studio_invalid_data', 422);
  return text;
}

function canonicalIdList(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > 32) fail('studio_invalid_data', 422);
  const ids = value.map(item => {
    if (typeof item !== 'string' || !tokenPattern.test(item) || reservedTokens.has(item)) fail('studio_invalid_data', 422);
    return item;
  });
  if (new Set(ids).size !== ids.length) fail('studio_invalid_data', 422);
  const text = canonicalStudioJson([...ids].sort());
  if (text.length > 8000) fail('studio_invalid_data', 422);
  return text;
}

function canonicalPackageRooms(value, operatorId, tables) {
  const rooms = validatePackageRooms(value, { operatorId, tables });
  if (!rooms) fail('studio_invalid_data', 422);
  const text = canonicalStudioJson(rooms);
  if (text.length > PACKAGE_ROOMS_MAX_TEXT) fail('studio_invalid_data', 422);
  return text;
}

function canonicalBranding(value) {
  return canonicalStudioJson(validatePresentationBranding(value));
}

function storedJson(text, canonicalize, code = 'studio_corrupt_operator') {
  if (typeof text !== 'string') fail(code);
  let parsed;
  try { parsed = JSON.parse(text); } catch { fail(code); }
  let canonical;
  try { canonical = canonicalize(parsed); } catch { fail(code); }
  if (canonical !== text) fail(code);
  return JSON.parse(canonical);
}

function queryRunner(sql) {
  if (typeof sql?.query === 'function') return (text, values) => sql.query(text, values);
  if (typeof sql === 'function') return sql;
  fail('studio_invalid_configuration', 503);
}

// sql is async (text, values) => rows, or a client with sql.query(text, values).
// The same bound-parameter shape as the other Postgres stores. Not a template tag.
// decodeImage (optional): async (bytes, type) => {format, width, height}, e.g. sharpImageDecoder
// (packages/shared/image-signature.mjs). Without it a new portal logo is refused.
export async function createOperatorStore({ sql, scope, now = Date.now, transaction = null, decodeImage = null } = {}) {
  scope = validateStudioScope(scope);
  const run = queryRunner(sql);
  if (typeof now !== 'function' || transaction !== null && typeof transaction !== 'function'
    || decodeImage !== null && typeof decodeImage !== 'function') fail('studio_invalid_configuration', 503);
  const parameters = [scope.environment, scope.workspaceId];
  async function query(text, values = []) {
    let result;
    try { result = await run(text, [...parameters, ...values]); }
    catch (error) { throw studioStorageFailure(error); }
    if (Array.isArray(result)) return result;
    if (result && Array.isArray(result.rows)) return result.rows;
    fail('studio_storage_unavailable');
  }
  async function assertExtendedPresentationReady() { return assertExtendedPresentationStorage(query); }
  function clock() {
    const at = now();
    if (!Number.isSafeInteger(at) || at < 0) fail('studio_invalid_data', 422);
    return at;
  }
  function operator(row) {
    if (!row || row.environment_id !== scope.environment || row.workspace_id !== scope.workspaceId) fail('studio_corrupt_operator');
    return Object.freeze({
      id: idText(row.operator_id, 'studio_corrupt_operator', 503),
      slug: slugText(row.slug, 'studio_corrupt_operator', 503),
      name: labelText(row.name, 120, 'studio_corrupt_operator', 503),
      status: statusText(row.status, operatorStatuses, 'studio_corrupt_operator'),
      createdAtMs: integer(row.created_at_ms, 0, 'studio_corrupt_operator', 503),
      scope,
    });
  }
  function role(row) {
    if (!row || row.environment_id !== scope.environment || row.workspace_id !== scope.workspaceId) fail('studio_corrupt_operator');
    return Object.freeze({
      id: idText(row.role_id, 'studio_corrupt_operator', 503),
      operatorId: idText(row.operator_id, 'studio_corrupt_operator', 503),
      label: labelText(row.label, 80, 'studio_corrupt_operator', 503),
      permissions: Object.freeze(storedJson(row.permissions, canonicalPermissions)),
      delegable: row.delegable === true || row.delegable === false ? row.delegable : fail('studio_corrupt_operator'),
      scope,
    });
  }
  function membership(row) {
    if (!row || row.environment_id !== scope.environment || row.workspace_id !== scope.workspaceId) fail('studio_corrupt_operator');
    return Object.freeze({
      userId: idText(row.user_id, 'studio_corrupt_operator', 503),
      operatorId: idText(row.operator_id, 'studio_corrupt_operator', 503),
      roleId: idText(row.role_id, 'studio_corrupt_operator', 503),
      status: statusText(row.status, membershipStatuses, 'studio_corrupt_operator'),
      revision: integer(row.revision, 1, 'studio_corrupt_operator', 503),
      createdAtMs: integer(row.created_at_ms, 0, 'studio_corrupt_operator', 503),
      scope,
    });
  }
  function packageRow(row) {
    if (!row || row.environment_id !== scope.environment || row.workspace_id !== scope.workspaceId) fail('studio_corrupt_operator');
    const operatorId = idText(row.operator_id, 'studio_corrupt_operator', 503), tables = storedJson(row.tables, canonicalIdList);
    return Object.freeze({
      operatorId,
      revision: integer(row.package_revision, 1, 'studio_corrupt_operator', 503),
      lanes: Object.freeze(storedJson(row.lanes, canonicalIdList)),
      games: Object.freeze(storedJson(row.games, canonicalIdList)),
      tables: Object.freeze(tables),
      // Studio 023 (plan L3): null without the column or before a package is written with rooms.
      rooms: row.rooms === null || row.rooms === undefined ? null
        : Object.freeze(storedJson(row.rooms, value => canonicalPackageRooms(value, operatorId, tables)).map(Object.freeze)),
      branding: Object.freeze(storedJson(row.branding, canonicalBranding)),
      publishedAtMs: integer(row.published_at_ms, 0, 'studio_corrupt_operator', 503),
      scope,
    });
  }
  async function one(text, values) {
    const rows = await query(text, values);
    if (rows.length > 1) fail('studio_corrupt_operator');
    return rows[0] ? operator(rows[0]) : null;
  }
  async function listOperators() {
    const rows = await query(`/* operator-store:list-operators */
      SELECT environment_id, workspace_id, operator_id, slug, name, status, created_at_ms
      FROM croupier_studio.operators WHERE environment_id=$1 AND workspace_id=$2 ORDER BY slug`);
    return Object.freeze(rows.map(operator));
  }
  async function getOperatorBySlug(slug) {
    return one(`/* operator-store:operator-by-slug */
      SELECT environment_id, workspace_id, operator_id, slug, name, status, created_at_ms
      FROM croupier_studio.operators WHERE environment_id=$1 AND workspace_id=$2 AND slug=$3 LIMIT 2`,
    [slugText(slug)]);
  }
  // One statement gives a current, internally consistent publication snapshot
  // even inside a caller's READ COMMITTED wallet transaction.
  async function getCurrentPresentationContext(slug) {
    const rows = await query(`/* operator-store:presentation-context */
      SELECT row_to_json(o) AS operator,
        (SELECT row_to_json(p) FROM croupier_studio.operator_packages p
          WHERE p.environment_id=o.environment_id AND p.workspace_id=o.workspace_id AND p.operator_id=o.operator_id
          ORDER BY p.package_revision DESC LIMIT 1) AS package,
        (SELECT d.value FROM croupier_studio.documents d
          WHERE d.environment_id=o.environment_id AND d.workspace_id=o.workspace_id AND d.kind='administration') AS administration
      FROM croupier_studio.operators o WHERE o.environment_id=$1 AND o.workspace_id=$2 AND o.slug=$3 LIMIT 2`, [slugText(slug)]);
    if (rows.length > 1) fail('studio_corrupt_operator');
    if (!rows.length) return { operator: null, package: null };
    const row = rows[0], owner = operator(row.operator), pack = row.package ? packageRow(row.package) : null;
    if (pack && pack.operatorId !== owner.id) fail('studio_corrupt_operator');
    return { operator: owner, package: pack, administration: row.administration == null ? null : { ...row.administration, rooms: structuredClone(pack?.rooms ?? []) } };
  }
  async function getOperatorById(id) {
    return one(`/* operator-store:operator-by-id */
      SELECT environment_id, workspace_id, operator_id, slug, name, status, created_at_ms
      FROM croupier_studio.operators WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 LIMIT 2`,
    [idText(id)]);
  }
  async function listRoles(operatorId) {
    const rows = await query(`/* operator-store:list-roles */
      SELECT environment_id, workspace_id, operator_id, role_id, label, permissions, delegable
      FROM croupier_studio.operator_roles WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3
      ORDER BY role_id`, [idText(operatorId)]);
    return Object.freeze(rows.map(role));
  }
  async function getRole(operatorId, roleId) {
    const rows = await query(`/* operator-store:get-role */
      SELECT environment_id, workspace_id, operator_id, role_id, label, permissions, delegable
      FROM croupier_studio.operator_roles
      WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND role_id=$4 LIMIT 2`,
    [idText(operatorId), idText(roleId)]);
    if (rows.length > 1) fail('studio_corrupt_operator');
    return rows[0] ? role(rows[0]) : null;
  }
  async function getMembership(operatorId, userId) {
    const rows = await query(`/* operator-store:get-membership */
      SELECT environment_id, workspace_id, operator_id, user_id, role_id, status, revision, created_at_ms
      FROM croupier_studio.operator_memberships
      WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND user_id=$4 LIMIT 2`,
    [idText(operatorId), idText(userId)]);
    if (rows.length > 1) fail('studio_corrupt_operator');
    return rows[0] ? membership(rows[0]) : null;
  }
  async function listMemberships(operatorId) {
    const rows = await query(`/* operator-store:list-memberships */
      SELECT environment_id, workspace_id, operator_id, user_id, role_id, status, revision, created_at_ms
      FROM croupier_studio.operator_memberships
      WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 ORDER BY user_id`, [idText(operatorId)]);
    return Object.freeze(rows.map(membership));
  }
  async function getCurrentPackage(operatorId) { return currentPackageWith(query, operatorId); }
  // The same read inside a transaction (txQuery), for the stores built on this one.
  async function currentPackageWith(run, operatorId) {
    const rows = await run(`/* operator-store:current-package */
      SELECT ${packageColumns} FROM croupier_studio.operator_packages p
      WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3
      ORDER BY package_revision DESC LIMIT 1`, [idText(operatorId)]);
    if (rows.length > 1) fail('studio_corrupt_operator');
    return rows[0] ? packageRow(rows[0]) : null;
  }
  // Each room's bet profile (limitPreset) in the published game settings: the exact version the package
  // binds (branding.roomGameConfigVersions), never a draft or the latest head. Display only; the game
  // revalidates the whole config at entry. Rooms without a binding, or with a body that does not match it, are left out.
  async function getPublishedRoomLimitPresets(pack) {
    const bound = Object.entries(pack?.branding?.roomGameConfigVersions ?? {})
      .filter(([roomId, version]) => typeof roomId === 'string' && typeof version === 'string');
    if (!bound.length) return new Map();
    if (bound.length > 256) fail('studio_corrupt_operator');
    // query() always sends the store's scope as $1 (environment) and $2 (workspace). The game's config
    // tables have no scope columns (room IDs are global; the package binding and body.operatorId scope the
    // rows). The WHERE only types and references $1/$2, which filters nothing: PostgreSQL rejects a sent
    // parameter whose type it cannot determine. The other shared_table_configs reads do the same.
    const rows = await query(`/* operator-store:room-limit-presets */
      SELECT c.room_id, c.version, c.body FROM croupier_game.shared_table_configs c
      JOIN unnest($3::text[], $4::text[]) AS b(room_id, version) ON b.room_id=c.room_id AND b.version=c.version
      WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL`, [bound.map(([roomId]) => roomId), bound.map(([, version]) => version)]);
    const presets = new Map();
    for (const row of rows) {
      let body;
      try { body = typeof row.body === 'string' ? JSON.parse(row.body) : row.body; } catch { continue; }
      if (body?.configVersion !== row.version || body.roomId !== row.room_id || body.operatorId !== pack.operatorId
        || pack.branding.roomGameConfigVersions[row.room_id] !== row.version || typeof body.limitPreset !== 'string') continue;
      presets.set(row.room_id, body.limitPreset);
    }
    return presets;
  }
  // The bound tables whose game settings have a published head: the row the shared table reads at entry
  // (services/game/shared-room/shared-room-access.mjs refuses a binding without a head with room_config_missing). The
  // lobby and Admin read it so they say the same as the table. Same unscoped $1/$2 typing as above.
  async function getPublishedRoomConfigHeads(pack) {
    const bound = Object.keys(pack?.branding?.roomGameConfigVersions ?? {});
    if (!bound.length) return new Set();
    if (bound.length > 256) fail('studio_corrupt_operator');
    const rows = await query(`/* operator-store:room-config-heads */
      SELECT h.room_id FROM croupier_game.shared_table_config_heads h
      WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND h.room_id = ANY($3::text[])`, [bound]);
    return new Set(rows.map(row => row.room_id));
  }
  async function resolvePartnerContext({ account, operatorSlug } = {}) {
    const userId = idText(ownValue(account, 'userId'));
    const accountRole = ownValue(account, 'role');
    const accountStatus = ownValue(account, 'status');
    if (typeof accountRole !== 'string' || typeof accountStatus !== 'string') fail('studio_invalid_data', 422);
    if (isAdministratorRole(accountRole)) return accountStatus === 'active' ? Object.freeze({ internalPreview: true }) : null;
    if (accountRole !== 'partner' || accountStatus !== 'active') return null;
    const found = await getOperatorBySlug(operatorSlug);
    if (!found) return null;
    const member = await getMembership(found.id, userId);
    if (!member || member.status !== 'active') return null;
    const assigned = await getRole(found.id, member.roleId);
    if (!assigned || assigned.operatorId !== found.id) fail('studio_corrupt_operator');
    return {
      account: Object.freeze({ userId, role: 'partner', status: 'active' }),
      scope,
      operator: Object.freeze({ id: found.id, status: found.status, scope }),
      membership: Object.freeze({
        userId: member.userId, roleId: member.roleId, status: member.status, revision: member.revision,
        operatorId: found.id, scope,
      }),
      role: Object.freeze({
        id: assigned.id, permissions: assigned.permissions, delegable: assigned.delegable,
        operatorId: found.id, scope,
      }),
    };
  }
  // READ COMMITTED gives every statement a fresh snapshot, but a single
  // statement's subqueries do not. Two demotions can both count the other
  // admin and both commit (write skew) unless the check and the write share
  // one connection: lock the operator, then read, then write.
  async function withOperatorLock(work) {
    if (transaction) return transaction(async client => {
      const run = queryRunner(client);
      const txQuery=async (text, values = []) => {
        let result;
        try { result = await run(text, [...parameters, ...values]); } catch (error) { throw studioStorageFailure(error); }
        if (Array.isArray(result)) return result;
        if (Array.isArray(result?.rows)) return result.rows;
        fail('studio_storage_unavailable');
      };
      await lockLayerAssetScope((text,values)=>txQuery(text,values.slice(2)),scope);
      return work(txQuery);
    });
    if (typeof sql?.connect !== 'function') fail('studio_invalid_configuration', 503);
    let client, begun = false;
    try {
      client = await sql.connect();
      if (!client || typeof client.query !== 'function' || typeof client.release !== 'function') fail('studio_invalid_configuration', 503);
      await client.query('BEGIN');
      begun = true;
      await client.query("SET LOCAL statement_timeout = '5000ms'; SET LOCAL lock_timeout = '3000ms'; SET LOCAL idle_in_transaction_session_timeout = '10000ms'");
      async function txQuery(text, values = []) {
        let result;
        try { result = await client.query(text, [...parameters, ...values]); }
        catch (error) { throw studioStorageFailure(error); }
        if (Array.isArray(result)) return result;
        if (result && Array.isArray(result.rows)) return result.rows;
        fail('studio_storage_unavailable');
      }
      await lockLayerAssetScope((text,values)=>txQuery(text,values.slice(2)),scope);
      const result = await work(txQuery);
      const committed = await client.query('COMMIT');
      begun = false;
      if (committed?.command === 'ROLLBACK') fail('studio_transaction_rolled_back', 503);
      return result;
    } catch (error) {
      if (begun) try { await client.query('ROLLBACK'); } catch { /* Never expose the secondary database error. */ }
      throw studioStorageFailure(error);
    } finally {
      try { client?.release?.(); } catch { /* Caller owns pool health. */ }
    }
  }
  async function lockOperator(txQuery, operatorId) {
    const rows = await txQuery(`/* operator-store:lock-operator */
      SELECT environment_id, workspace_id, operator_id FROM croupier_studio.operators
      WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 FOR UPDATE`, [operatorId]);
    if (rows.length > 1) fail('studio_corrupt_operator');
    return rows[0] ?? null;
  }
  async function guardRoles(txQuery, operatorId) {
    return txQuery(`/* operator-store:guard-roles */
      SELECT environment_id, workspace_id, operator_id, role_id, label, permissions, delegable
      FROM croupier_studio.operator_roles
      WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3
      ORDER BY role_id`, [operatorId]);
  }
  async function guardMemberships(txQuery, operatorId) {
    return txQuery(`/* operator-store:guard-memberships */
      SELECT environment_id, workspace_id, operator_id, user_id, role_id, status, revision, created_at_ms
      FROM croupier_studio.operator_memberships
      WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3
      ORDER BY user_id`, [operatorId]);
  }
  function countActiveAdmins(membershipRows, roleRows) {
    const roles = new Map();
    for (const row of roleRows) {
      const parsed = role(row);
      if (roles.has(parsed.id)) fail('studio_corrupt_operator');
      roles.set(parsed.id, parsed);
    }
    const seen = new Set();
    let count = 0;
    for (const row of membershipRows) {
      const member = membership(row);
      if (seen.has(member.userId)) fail('studio_corrupt_operator');
      seen.add(member.userId);
      const assigned = roles.get(member.roleId);
      if (assigned && isOperatorAdmin(member, assigned)) count += 1;
    }
    return count;
  }
  function rejectIfRemovesLastAdmin(beforeMemberships, beforeRoles, afterMemberships, afterRoles) {
    const before = countActiveAdmins(beforeMemberships, beforeRoles);
    const after = countActiveAdmins(afterMemberships, afterRoles);
    if (before >= 1 && after === 0) fail('studio_last_operator_admin', 409);
  }
  // The journal's actor id for an input: the audit context's, else the hashed actor (system).
  // auditWrite and the stores that stamp a row with its actor (operator-portal-store.mjs) share it.
  function auditActorId(input) {
    const supplied = optionalOwn(input, 'audit');
    return supplied === undefined ? 'actor-' + createHash('sha256').update(actorOf(input)).digest('hex') : idText(ownValue(supplied, 'actorId'));
  }
  async function auditWrite(txQuery, input, { operatorId, action, resourceType, resourceId, beforeRevision = null, afterRevision = null, before = null, after = null }) {
    actorOf(input);
    const supplied = optionalOwn(input, 'audit');
    const actorId = auditActorId(input);
    const context = supplied === undefined ? { actorId, accessClass: 'system', requestId: randomUUID() } : supplied;
    const accessClass = ownValue(context, 'accessClass'), requestId = ownValue(context, 'requestId');
    if (!auditClasses.has(accessClass) || typeof requestId !== 'string' || !uuidPattern.test(requestId)) fail('studio_invalid_data', 422);
    const requestedAction = optionalOwn(context, 'action') ?? action;
    if (!auditActions.has(requestedAction)) fail('studio_invalid_data', 422);
    const id = randomUUID();
    const rows = await txQuery(`/* operator-store:audit-write */
      INSERT INTO croupier_studio.operator_audit_events
        (environment_id, workspace_id, operator_id,event_id,actor_id,access_class,action,resource_type,resource_id,before_revision,after_revision,occurred_at_ms,request_id,changes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING event_id`,
      [operatorId,id,actorId,accessClass,requestedAction,resourceType,resourceId,beforeRevision,afterRevision,clock(),requestId,canonicalStudioJson({before,after})]);
    if (rows.length !== 1 || rows[0].event_id !== id) fail('studio_storage_unavailable');
  }
  // actions: null reads the whole journal; a list narrows it in SQL to those
  // actions, so a page and its cursor count only matching rows.
  async function listAuditEvents(operatorId, { limit = 50, cursor = null, actions = null } = {}) {
    operatorId = idText(operatorId);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) fail('studio_invalid_data', 400);
    if (cursor !== null && (!plain(cursor) || !Number.isSafeInteger(cursor.atMs) || cursor.atMs < 0 || !uuidPattern.test(cursor.id))) fail('studio_invalid_data', 400);
    if (actions !== null && !Array.isArray(actions)) fail('studio_invalid_data', 400);
    const only = actions === null ? null : [...actions];
    if (only !== null && (!only.length || new Set(only).size !== only.length
      || only.some(action => !auditActions.has(action) && !draftActions.has(action)))) fail('studio_invalid_data', 400);
    const rows = await query(`/* operator-store:list-audit */
      SELECT environment_id,workspace_id,operator_id,event_id,actor_id,access_class,action,resource_type,resource_id,before_revision,after_revision,occurred_at_ms,request_id,changes
      FROM (
        SELECT environment_id,workspace_id,operator_id,event_id,actor_id,access_class,action,resource_type,resource_id,before_revision,after_revision,occurred_at_ms,request_id,changes
        FROM croupier_studio.operator_audit_events WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3
        UNION ALL
        SELECT environment_id,workspace_id,operator_id,event_id,actor_id,access_class,action,'draft' AS resource_type,operator_id AS resource_id,
          NULLIF(draft_revision-1,0) AS before_revision,draft_revision AS after_revision,occurred_at_ms,request_id,changes
        FROM croupier_studio.operator_branding_drafts WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3
      ) journal
      WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3
        AND ($4::bigint IS NULL OR (occurred_at_ms,event_id) < ($4::bigint,$5::text))
        AND ($7::text[] IS NULL OR action = ANY($7::text[]))
      ORDER BY occurred_at_ms DESC,event_id DESC LIMIT $6`, [operatorId,cursor?.atMs ?? null,cursor?.id ?? null,limit+1,only]);
    const entries = rows.slice(0,limit).map(row => {
      if (row.environment_id !== scope.environment || row.workspace_id !== scope.workspaceId || row.operator_id !== operatorId
        || !uuidPattern.test(row.event_id) || !uuidPattern.test(row.request_id) || !auditClasses.has(row.access_class)
        || !auditActions.has(row.action) && !draftActions.has(row.action) || only !== null && !only.includes(row.action)) fail('studio_corrupt_operator');
      return {id:row.event_id,atMs:integer(row.occurred_at_ms,0,'studio_corrupt_operator',503),actor:idText(row.actor_id,'studio_corrupt_operator',503),
        accessClass:row.access_class,action:row.action,resourceType:row.resource_type,resourceId:idText(row.resource_id,'studio_corrupt_operator',503),
        beforeRevision:row.before_revision === null ? null : integer(row.before_revision,1,'studio_corrupt_operator',503),
        afterRevision:row.after_revision === null ? null : integer(row.after_revision,1,'studio_corrupt_operator',503),
        requestId:row.request_id,changes:storedJson(row.changes,canonicalStudioJson)};
    });
    const last=entries.at(-1);
    return {operatorId,entries,nextCursor:rows.length > limit && last ? {atMs:last.atMs,id:last.id} : null};
  }
  const membershipAudit = row => row ? {roleId:row.role_id,status:row.status} : null;
  const roleAudit = row => row ? {permissions:storedJson(row.permissions,canonicalPermissions),delegable:row.delegable} : null;
  async function createOperator(input = {}) {
    actorOf(input);
    const operatorId = idText(ownValue(input, 'operatorId'));
    const slug = slugText(ownValue(input, 'slug'));
    const name = labelText(ownValue(input, 'name'), 120);
    const status = statusText(optionalOwn(input, 'status') ?? 'active', operatorStatuses, 'studio_invalid_data', 422);
    return withOperatorLock(async txQuery => {
    const row = (await txQuery(`/* operator-store:create-operator */
      INSERT INTO croupier_studio.operators
        (environment_id, workspace_id, operator_id, slug, name, status, created_at_ms)
      VALUES ($1,$2,$3,$4,$5,$6,$7)
      RETURNING environment_id, workspace_id, operator_id, slug, name, status, created_at_ms`,
    [operatorId, slug, name, status, clock()]))[0];
    if (!row) fail('studio_storage_unavailable');
    await auditWrite(txQuery,input,{operatorId,action:'operator.create',resourceType:'operator',resourceId:operatorId,after:{status}});
    return operator(row);
    });
  }
  async function upsertRole(input = {}) {
    actorOf(input);
    const operatorId = idText(ownValue(input, 'operatorId'));
    const roleId = idText(ownValue(input, 'roleId'));
    const label = labelText(ownValue(input, 'label'), 80);
    const permissions = canonicalPermissions(ownValue(input, 'permissions'));
    const delegable = ownValue(input, 'delegable');
    if (delegable !== true && delegable !== false) fail('studio_invalid_data', 422);
    return withOperatorLock(async txQuery => {
      await lockOperator(txQuery, operatorId);
      const roles = await guardRoles(txQuery, operatorId);
      const existing = roles.find(row => row.role_id === roleId);
      if (existing) {
        const memberships = await guardMemberships(txQuery, operatorId);
        const nextRoles = roles.map(row => row === existing
          ? { ...row, label, permissions, delegable } : row);
        rejectIfRemovesLastAdmin(memberships, roles, memberships, nextRoles);
      }
      const row = (await txQuery(`/* operator-store:upsert-role */
        INSERT INTO croupier_studio.operator_roles
          (environment_id, workspace_id, operator_id, role_id, label, permissions, delegable)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (environment_id, workspace_id, operator_id, role_id)
        DO UPDATE SET label=EXCLUDED.label, permissions=EXCLUDED.permissions, delegable=EXCLUDED.delegable
        RETURNING environment_id, workspace_id, operator_id, role_id, label, permissions, delegable`,
      [operatorId, roleId, label, permissions, delegable]))[0];
      if (!row) fail('studio_storage_unavailable');
      await auditWrite(txQuery,input,{operatorId,action:'role.save',resourceType:'role',resourceId:roleId,before:roleAudit(existing),after:roleAudit(row)});
      return role(row);
    });
  }
  async function upsertMembership(input = {}) {
    actorOf(input);
    const operatorId = idText(ownValue(input, 'operatorId'));
    const userId = idText(ownValue(input, 'userId'));
    const roleId = idText(ownValue(input, 'roleId'));
    const status = statusText(ownValue(input, 'status'), membershipStatuses, 'studio_invalid_data', 422);
    const expected = optionalOwn(input, 'expectedRevision');
    if (expected === undefined) {
      return withOperatorLock(async txQuery => {
      if (!await lockOperator(txQuery,operatorId)) fail('studio_operator_not_found',404);
      const row = (await txQuery(`/* operator-store:create-membership */
        INSERT INTO croupier_studio.operator_memberships
          (environment_id, workspace_id, operator_id, user_id, role_id, status, revision, created_at_ms)
        VALUES ($1,$2,$3,$4,$5,$6,1,$7)
        RETURNING environment_id, workspace_id, operator_id, user_id, role_id, status, revision, created_at_ms`,
      [operatorId, userId, roleId, status, clock()]))[0];
      if (!row) fail('studio_storage_unavailable');
      const saved = membership(row);
      if (saved.revision !== 1) fail('studio_corrupt_operator');
      await auditWrite(txQuery,input,{operatorId,action:'membership.create',resourceType:'membership',resourceId:userId,afterRevision:1,after:membershipAudit(row)});
      return saved;
      });
    }
    const revision = integer(expected, 1, 'studio_invalid_data', 422);
    return withOperatorLock(async txQuery => {
      await lockOperator(txQuery, operatorId);
      const memberships = await guardMemberships(txQuery, operatorId);
      const roles = await guardRoles(txQuery, operatorId);
      const current = memberships.find(row => row.user_id === userId
        && integer(row.revision, 1, 'studio_corrupt_operator', 503) === revision);
      const nextRole = roles.find(row => row.role_id === roleId);
      if (current && nextRole) {
        const nextMemberships = memberships.map(row => row === current
          ? { ...row, role_id: roleId, status } : row);
        rejectIfRemovesLastAdmin(memberships, roles, nextMemberships, roles);
      }
      const row = (await txQuery(`/* operator-store:cas-membership */
        UPDATE croupier_studio.operator_memberships
        SET role_id=$6, status=$7, revision=revision+1
        WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND user_id=$4 AND revision=$5
        RETURNING environment_id, workspace_id, operator_id, user_id, role_id, status, revision, created_at_ms`,
      [operatorId, userId, revision, roleId, status]))[0];
      if (!row) fail('studio_conflict', 409);
      const saved = membership(row);
      if (saved.revision !== revision + 1) fail('studio_corrupt_operator');
      await auditWrite(txQuery,input,{operatorId,action:'membership.update',resourceType:'membership',resourceId:userId,beforeRevision:revision,afterRevision:saved.revision,before:membershipAudit(current),after:membershipAudit(row)});
      return saved;
    });
  }
  // Every new revision owns its rooms. Ordinary appearance/material writers
  // retain current rooms; adding/changing a room requires an explicit list.
  function packageRoomsWithin(current, input, next) {
    const proposed = optionalOwn(input, 'rooms');
    const rooms = proposed === undefined
      ? (current?.rooms ?? []).filter(room => next.tables.includes(room.id)) : proposed;
    const checked = checkPackageRooms({ ...next, rooms }, readPackagePresentation(next));
    if (!checked) fail('studio_corrupt_operator');
    return canonicalPackageRooms(checked, next.operatorId, next.tables);
  }
  // Plan L3 PR 3: every package revision (a pause too) carries the company's open appearance draft
  // over to itself in the same transaction, so that no other publication makes it stale
  // (assertPublishableDraft requires base = latest). The rule: a draft is never thrown away. The
  // same choices become a new draft revision on the new base. A published or discarded draft, or
  // one that was already based on an older package, is left as it is. Callers that publish the
  // draft themselves pass rebaseDraft=false. A latest draft row that is not canonical is not this
  // publication's to refuse: it is left as it is, with a warning, and the package is published.
  async function rebaseOpenDraft(txQuery,input,brandingDraft,current,saved) {
    if(!brandingDraft||!current)return;
    let before;
    // Only the row's decoding fails with this code; a failed statement keeps its own code and is rethrown.
    try{before=await latestDraft(txQuery,saved.operatorId);}
    catch(error){if(error?.code!=='studio_corrupt_operator')throw error;console.warn('operator_branding_draft_unreadable',{operatorId:saved.operatorId});return;}
    if(!before||before.action==='draft.publish'||before.basePackageRevision!==current.revision)return;
    const editable=value=>canonicalStudioJson(publicEditableBranding(value));
    // The same test as cleanBrandingDraft (apps/admin/lib/partner-branding-api.mjs): a discard restores the base.
    if(before.action==='draft.restore'&&before.sourcePackageRevision===current.revision&&editable(before.branding)===editable(current.branding))return;
    const audit=optionalOwn(input,'audit');
    await draftWrite(txQuery,{actor:actorOf(input),operatorId:saved.operatorId,expectedPackageRevision:saved.revision,
      ...(['partner','internal-admin','system'].includes(audit?.accessClass)?{audit}:{}),
      ...(before.action==='draft.restore'?{sourcePackageRevision:before.sourcePackageRevision}:{})},{before,branding:before.branding});
  }
  async function publishWithin(txQuery,input,replacement=null,{rebaseDraft=true,retiringDealer=null}={}) {
      // Validation is part of the transaction callback, so a caught local error
      // poisons a shared repository mutation just like an SQL/CAS failure.
      actorOf(input);
      const operatorId = idText(ownValue(input, 'operatorId'));
      const lanes = canonicalIdList(ownValue(input, 'lanes'));
      const games = canonicalIdList(ownValue(input, 'games'));
      const tables = canonicalIdList(ownValue(input, 'tables'));
      let branding = canonicalBranding(ownValue(input, 'branding'));
      const expectedRevision = optionalOwn(input, 'expectedRevision');
      if (expectedRevision !== undefined && expectedRevision !== null) integer(expectedRevision, 1, 'studio_invalid_data', 422);
      // `roomState` marks a pause or an opening (setRoomState, resource-lifecycle-api.mjs): the journal's
      // package.publish entry then records which of the package's tables changed and to which state.
      const roomState = optionalOwn(input, 'roomState');
      if (roomState !== undefined && (!plain(roomState) || Object.keys(roomState).sort().join(',') !== 'roomId,state'
        || !['live', 'pending'].includes(roomState.state) || !JSON.parse(tables).includes(roomState.roomId)
        || optionalOwn(input, 'lifecycle') !== undefined)) fail('studio_invalid_data', 422);
      const locked = await lockOperator(txQuery, operatorId);
      if (!locked) fail('studio_operator_not_found', 404);
      let current=null,brandingDraft=false;
      {
        // Whether the company has a draft (rebaseOpenDraft) is read here, in the first statement after
        // the lock: a statement's subqueries share its snapshot, and the lock statement's is older than
        // a first draft committed while it waited for the lock.
        const rows = await txQuery(`/* operator-store:current-package */
          SELECT environment_id, workspace_id, operator_id, package_revision, lanes, games, tables, branding, published_at_ms, rooms,
            EXISTS(SELECT 1 FROM croupier_studio.operator_branding_drafts b
              WHERE b.environment_id=$1 AND b.workspace_id=$2 AND b.operator_id=$3) AS branding_draft
          FROM croupier_studio.operator_packages
          WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3
          ORDER BY package_revision DESC LIMIT 1`, [operatorId]);
        current = rows[0] ? packageRow(rows[0]) : null;
        brandingDraft = rows[0]?.branding_draft === true;
        if (expectedRevision !== undefined && (current?.revision ?? null) !== expectedRevision) fail('studio_conflict', 409);
        const lifecycle = optionalOwn(input, 'lifecycle');
        // `deleted: true` marks Ta bort of a room or a company (permanent-deletion-api.mjs): the journal's
        // package.publish entry then records which room or company left. Nothing here deletes a row.
        if (lifecycle !== undefined && (!plain(lifecycle) || !['archived,resourceId,resourceType','archived,deleted,resourceId,resourceType'].includes(Object.keys(lifecycle).sort().join(','))
          || !['operator','room'].includes(lifecycle.resourceType) || typeof lifecycle.archived !== 'boolean'
          || Object.hasOwn(lifecycle,'deleted') && (lifecycle.deleted !== true || lifecycle.archived !== true))) fail('studio_invalid_data',422);
        if (lifecycle !== undefined) idText(lifecycle.resourceId);
        const nextBranding = JSON.parse(branding);
        // Ordinary publication, including restoration of design drafts, may not
        // discard archives or bring an archived room back through old table IDs.
        if (lifecycle === undefined) {
          delete nextBranding[OPERATOR_LIFECYCLE_KEY];
          if (Object.hasOwn(current?.branding ?? {}, OPERATOR_LIFECYCLE_KEY)) nextBranding[OPERATOR_LIFECYCLE_KEY] = structuredClone(current.branding[OPERATOR_LIFECYCLE_KEY]);
        }
        const archived = readOperatorLifecycle(nextBranding);
        if (archived.rooms.some(entry => JSON.parse(tables).includes(entry.room.id) || entry.room.operatorId !== operatorId)) fail('studio_conflict',409);
        // A removed company stays removed: no later publication, status change or restore drops the marker,
        // and only the company's own Ta bort can set it.
        const before = readOperatorLifecycle(current?.branding);
        if (isDeletedOperatorLifecycle(before) && canonicalStudioJson(before.operator) !== canonicalStudioJson(archived.operator)) fail('studio_conflict',409);
        if (isDeletedOperatorLifecycle(archived) && !isDeletedOperatorLifecycle(before)
          && !(lifecycle?.resourceType === 'operator' && lifecycle.resourceId === operatorId && lifecycle.deleted === true)) fail('studio_invalid_data',422);
        branding = canonicalBranding(nextBranding);
      }
      const nextBranding=JSON.parse(branding);
      const rooms = packageRoomsWithin(current, input, { operatorId, lanes: JSON.parse(lanes), tables: JSON.parse(tables), branding: nextBranding });
      const roomWriter=replacement||Object.hasOwn(current?.branding??{},'roomGameConfigVersions')||Object.hasOwn(nextBranding,'roomGameConfigVersions')
        ?await import('../../presentation/server/room-game-publication.mjs'):null;
      const roomPublication=roomWriter?await roomWriter.prepareRoomGamePublication({query:txQuery,decodePackage:packageRow,current,
        next:{operatorId,revision:(current?.revision??0)+1,lanes:JSON.parse(lanes),games:JSON.parse(games),tables:JSON.parse(tables),rooms:JSON.parse(rooms),branding:nextBranding},replacement,retiringDealer}):null;
      if(roomPublication)branding=canonicalBranding(roomPublication.branding);
      // The storage proof also refuses a branding over its own bound (020: 32 768, 026: 131 072) with 413.
      if (isExtendedPresentationEnvelope(JSON.parse(branding)[PRESENTATION_STORAGE_KEY])) await assertExtendedPresentationStorage(txQuery, JSON.parse(branding));
      await assertPresentationAvailable((text,values)=>txQuery(text,values.slice(2)),scope,
        {branding:JSON.parse(branding),presentation:readPackagePresentation({lanes:JSON.parse(lanes),branding:JSON.parse(branding)}),
          lifecycle:readOperatorLifecycle(JSON.parse(branding)),rooms:JSON.parse(rooms),configs:roomPublication?.configs??[]},
        {retainedPresentation:readPackagePresentation(current),retainedBranding:current?.branding??{}});
      const row = (await txQuery(`/* operator-store:publish-package */
      INSERT INTO croupier_studio.operator_packages
        (environment_id, workspace_id, operator_id, package_revision, lanes, games, tables, branding, published_at_ms, rooms)
      SELECT $1,$2,$3,COALESCE((SELECT MAX(package_revision) FROM croupier_studio.operator_packages
        WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3),0)+1,$4,$5,$6,$7,$8,$9
      RETURNING environment_id, workspace_id, operator_id, package_revision, lanes, games, tables, branding, published_at_ms, rooms`,
    [operatorId, lanes, games, tables, branding, clock(), rooms]))[0];
    if (!row) fail('studio_storage_unavailable');
      const saved=packageRow(row);
      if(roomPublication)await roomWriter.writeRoomGamePublication(txQuery,roomPublication,saved.revision);
      // Admins tilldelning (Bolag › Tilldelat, branding.assignment) journalförs före och efter när den ändras.
      const assignmentBefore=current?.branding?.[ASSIGNMENT_KEY]??null,assignmentAfter=saved.branding?.[ASSIGNMENT_KEY]??null;
      const assignmentChanged=canonicalStudioJson(assignmentBefore)!==canonicalStudioJson(assignmentAfter);
      await auditWrite(txQuery,input,{operatorId,action:'package.publish',resourceType:'package',resourceId:operatorId,beforeRevision:saved.revision > 1 ? saved.revision-1 : null,afterRevision:saved.revision,
        ...(assignmentChanged ? {before:{assignment:structuredClone(assignmentBefore)}} : {}),
        after:{lanes:saved.lanes,games:saved.games,tables:saved.tables,...(optionalOwn(input,'lifecycle') ? {lifecycle:optionalOwn(input,'lifecycle')} : {}),
          ...(roomState ? {roomId:roomState.roomId,state:roomState.state} : {}),
          ...(assignmentChanged ? {assignment:structuredClone(assignmentAfter)} : {})}});
      if(rebaseDraft)await rebaseOpenDraft(txQuery,input,brandingDraft,current,saved);
      return replacement?{package:saved,config:structuredClone(roomPublication.configs.find(row=>row.roomId===replacement.roomId).body)}:saved;
  }
  // Partnerns begäran (material, nyckelrotation) är en journalpost och inget annat:
  // ingen konfiguration ändras. Före 022 tillåter journalens CHECK inte åtgärden;
  // då skrivs ingenting och svaret är 503 studio_migration_required. Under bolagets
  // lås räknas bolagets begäranden den senaste timmen: högst PARTNER_REQUEST_LIMIT,
  // annars 429 partner_request_limit och inget skrivet.
  async function recordPartnerRequest(input = {}) {
    actorOf(input);
    const operatorId = idText(ownValue(input, 'operatorId'));
    const action = ownValue(input, 'action');
    if (!requestActions.has(action)) fail('studio_invalid_data', 422);
    const message = optionalOwn(input, 'message') ?? null;
    if (message !== null && (typeof message !== 'string' || message.length < 1 || message.length > 500 || message.trim() !== message
      || /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/.test(message))) fail('studio_invalid_data', 422);
    return withOperatorLock(async txQuery => {
      await partnerJournalReady(txQuery);
      if (!await lockOperator(txQuery, operatorId)) fail('studio_operator_not_found', 404);
      const recent = await txQuery(`/* operator-store:partner-request-window */
        SELECT count(*)::integer AS requests FROM croupier_studio.operator_audit_events
        WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND action = ANY($4::text[]) AND occurred_at_ms > $5`,
      [operatorId, [...PARTNER_REQUEST_ACTIONS], clock() - PARTNER_REQUEST_WINDOW_MS]);
      if (recent.length !== 1 || !(Number(recent[0].requests) < PARTNER_REQUEST_LIMIT)) fail('partner_request_limit', 429);
      await auditWrite(txQuery, input, { operatorId, action, resourceType: 'operator', resourceId: operatorId, after: { message } });
      return Object.freeze({ operatorId, action, message });
    });
  }
  // Partnerns egna åtgärder (022) får bara skrivas när 022 står i ledgern; före
  // det tillåter journalens CHECK dem inte. Anroparen prövar detta i sin
  // transaktion före sina egna skrivningar, så att ingenting ändras utan journalpost:
  // annars 503 studio_migration_required och inget skrivet.
  async function partnerJournalReady(txQuery) {
    const ledger = await txQuery(`/* operator-store:partner-journal-ready */
      SELECT count(*)::integer AS ledgered FROM croupier_studio.storage_migrations
      WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND version=$3`, [PARTNER_JOURNAL_STORAGE_VERSION]);
    if (ledger.length !== 1 || Number(ledger[0].ledgered) !== 1) fail('studio_migration_required', 503);
  }
  async function assertPartnerJournalReady() { return withOperatorLock(partnerJournalReady); }
  // Partnerns paus/öppning (room.state) och spelinställningsutkast (room.settings)
  // för ett eget spelbord. Resursen är paketets spelbord: resource_type package,
  // resource_id spelbordets id. Skrivs i anroparens transaktion efter ändringen,
  // med anroparens audit-kontext (konto och accessClass).
  async function recordPartnerTableEvent(input = {}) {
    actorOf(input);
    const operatorId = idText(ownValue(input, 'operatorId')), roomId = idText(ownValue(input, 'roomId'));
    const action = ownValue(input, 'action');
    if (!tableActions.has(action) || optionalOwn(input, 'audit') === undefined) fail('studio_invalid_data', 422);
    const before = optionalOwn(input, 'before') ?? null, after = ownValue(input, 'after');
    if (!plain(after) || before !== null && !plain(before)) fail('studio_invalid_data', 422);
    return withOperatorLock(async txQuery => {
      await partnerJournalReady(txQuery);
      if (!await lockOperator(txQuery, operatorId)) fail('studio_operator_not_found', 404);
      await auditWrite(txQuery, input, { operatorId, action, resourceType: 'package', resourceId: roomId, before, after });
      return Object.freeze({ operatorId, roomId, action });
    });
  }
  // The latest explicit state publication owns the pause. Immutable package
  // membership proves it was not archived/restored meanwhile; document history
  // contains no room state. Pre-023 rows may lack rooms, but never the current row.
  async function isRoomPausedByPartner(operatorId, roomId, currentRevision) {
    operatorId=idText(operatorId);roomId=idText(roomId);
    currentRevision=integer(currentRevision,1,'studio_invalid_data',422);
    const [latest]=await query(`/* operator-store:last-room-state */
      SELECT access_class,after_revision,changes FROM croupier_studio.operator_audit_events
      WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND action='package.publish'
        AND resource_type='package' AND resource_id=$3 AND changes::jsonb->'after'->>'roomId'=$4
      ORDER BY after_revision DESC NULLS LAST,occurred_at_ms DESC,event_id DESC LIMIT 1`,[operatorId,roomId]);
    if(!latest||latest.access_class!=='partner')return false;
    const after=storedJson(latest.changes,canonicalStudioJson)?.after;
    const start=Number(latest.after_revision);
    if(after?.state!=='pending'||!Number.isSafeInteger(start)||start<1||start>currentRevision||currentRevision-start>=500)return false;
    const rows=await query(`/* operator-store:room-pause-packages */ SELECT ${packageColumns}
      FROM croupier_studio.operator_packages p WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3
        AND package_revision >= $4 AND package_revision <= $5 ORDER BY package_revision LIMIT 500`,[operatorId,start,currentRevision]);
    if(rows.length!==currentRevision-start+1)return false;
    return rows.every((row,index)=>{
      const pack=packageRow(row);
      if(pack.revision!==start+index||!pack.tables.includes(roomId))return false;
      if(pack.rooms===null)return pack.revision<currentRevision;
      return pack.rooms.some(room=>room.id===roomId&&room.operatorId===operatorId&&room.state==='pending');
    });
  }
  async function publishPackage(input={}) { return withOperatorLock(txQuery=>publishWithin(txQuery,input)); }
  // Server-only retirement entry point. No ordinary package payload can opt
  // into rebuilding a paused room; its saved state remains pending.
  async function publishDealerRetirementPackage(input={},dealerId) {
    const retiringDealer=idText(dealerId),captured=cloneStudioJson(input);
    return withOperatorLock(txQuery=>publishWithin(txQuery,captured,null,{retiringDealer}));
  }
  // Only the trusted J08 writer supplies a complete validated replacement. A
  // branding payload cannot turn itself into this method or choose its ID.
  // brandingDraft: {expectedDraftRevision} tar bolagets öppna utseendeutkast med i samma
  // transaktion (rummets publicering, room-release.mjs). input.branding bär då redan
  // utkastets val; utkastet markeras publicerat precis som i publishBrandingDraft.
  async function publishRoomGameConfig(input={},replacement,brandingDraft=null) {
    if(!replacement)fail('studio_invalid_data',422);
    const captured=cloneStudioJson(replacement),capturedInput=cloneStudioJson(input);
    if(brandingDraft===null)return withOperatorLock(txQuery=>publishWithin(txQuery,capturedInput,captured));
    const expected=integer(ownValue(brandingDraft,'expectedDraftRevision'),1,'studio_invalid_data',422);
    const expectedPackage=integer(ownValue(capturedInput,'expectedRevision'),1,'studio_invalid_data',422);
    return withOperatorLock(async txQuery=>{
      const operatorId=idText(ownValue(capturedInput,'operatorId'));
      if(!await lockOperator(txQuery,operatorId))fail('studio_operator_not_found',404);
      const before=await latestDraft(txQuery,operatorId);
      // Ett ändrat, slängt eller redan publicerat utkast är en konflikt i steget room_choices.
      const draftConflict=()=>{throw Object.assign(new StudioStorageError('studio_conflict',409),{step:'room_choices'});};
      if((before?.revision??0)!==expected)draftConflict();
      try{assertPublishableDraft(before,expectedPackage);}catch(error){if(error?.code==='studio_conflict')draftConflict();throw error;}
      const result=await publishWithin(txQuery,capturedInput,captured,{rebaseDraft:false});
      const draft=await markDraftPublished(txQuery,{...capturedInput,expectedPackageRevision:expectedPackage},before,result.package.revision);
      return {...result,draft};
    });
  }
  async function changeOperatorStatus(input={}) {
    actorOf(input);
    const operatorId=idText(ownValue(input,'operatorId'));
    const status=statusText(ownValue(input,'status'),operatorStatuses,'studio_invalid_data',422);
    const expectedStatus=statusText(ownValue(input,'expectedStatus'),operatorStatuses,'studio_invalid_data',422);
    if (!Object.hasOwn(input,'expectedRevision') || !input.lifecycle || input.lifecycle.resourceType!=='operator'
      || input.lifecycle.resourceId!==operatorId || input.lifecycle.archived!==(status==='suspended')) fail('studio_invalid_data',422);
    const lifecycle=readOperatorLifecycle(ownValue(input,'branding'));
    if (Boolean(lifecycle.operator)!==(status==='suspended')) fail('studio_invalid_data',422);
    return withOperatorLock(async txQuery=>{
      if (!await lockOperator(txQuery,operatorId)) fail('studio_operator_not_found',404);
      const rows=await txQuery(`/* operator-store:operator-status */ UPDATE croupier_studio.operators SET status=$4
        WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND status=$5
        RETURNING environment_id,workspace_id,operator_id,slug,name,status,created_at_ms`,[operatorId,status,expectedStatus]);
      if(rows.length!==1)fail('studio_conflict',409);
      const pack=await publishWithin(txQuery,input);
      return {operator:operator(rows[0]),package:pack};
    });
  }

  const draftColumns='environment_id,workspace_id,operator_id,draft_revision,base_package_revision,branding,source_package_revision,published_package_revision,action,occurred_at_ms';
  async function getPackage(operatorId, revision) {
    const rows=await query(`/* operator-store:package-by-revision */ SELECT ${packageColumns} FROM croupier_studio.operator_packages p
      WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND package_revision=$4`,
      [idText(operatorId),integer(revision,1,'studio_invalid_data',400)]);
    if(rows.length>1)fail('studio_corrupt_operator');
    return rows[0]?packageRow(rows[0]):null;
  }
  async function listPackages(operatorId,{limit=20,beforeRevision=null}={}) {
    if(!Number.isSafeInteger(limit)||limit<1||limit>50)fail('studio_invalid_data',400);
    if(beforeRevision!==null)integer(beforeRevision,1,'studio_invalid_data',400);
    return (await query(`/* operator-store:list-packages */ SELECT ${packageColumns} FROM croupier_studio.operator_packages p
      WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND ($4::bigint IS NULL OR package_revision<$4)
      ORDER BY package_revision DESC LIMIT $5`,[idText(operatorId),beforeRevision,limit])).map(packageRow);
  }
  function draftRow(row) {
    if(!row||row.environment_id!==scope.environment||row.workspace_id!==scope.workspaceId)fail('studio_corrupt_operator');
    if(!['draft.save','draft.restore','draft.publish'].includes(row.action))fail('studio_corrupt_operator');
    return {operatorId:idText(row.operator_id,'studio_corrupt_operator',503),
      revision:integer(row.draft_revision,1,'studio_corrupt_operator',503),
      basePackageRevision:integer(row.base_package_revision,1,'studio_corrupt_operator',503),
      branding:storedJson(row.branding,canonicalBranding),action:row.action,
      sourcePackageRevision:row.source_package_revision===null?null:integer(row.source_package_revision,1,'studio_corrupt_operator',503),
      publishedPackageRevision:row.published_package_revision===null?null:integer(row.published_package_revision,1,'studio_corrupt_operator',503),
      updatedAt:integer(row.occurred_at_ms,0,'studio_corrupt_operator',503)};
  }
  async function latestDraft(run,operatorId) {
    const rows=await run(`/* operator-store:current-branding-draft */ SELECT ${draftColumns}
      FROM croupier_studio.operator_branding_drafts WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3
      ORDER BY draft_revision DESC LIMIT 1`,[idText(operatorId)]);
    if(rows.length>1)fail('studio_corrupt_operator');
    return rows[0]?draftRow(rows[0]):null;
  }
  async function getBrandingDraft(operatorId) { return latestDraft(query,operatorId); }
  // Admin's catalogue: every company with its current package and newest branding draft in one statement, so
  // the read costs the same however many companies there are and one snapshot decides all three. LATERAL reads
  // only the newest row of each history; a DISTINCT ON would load every published revision's large branding.
  async function listOperatorPublications() {
    const rows=await query(`/* operator-store:operator-publications */
      SELECT row_to_json(o) AS operator,row_to_json(p) AS package,row_to_json(d) AS draft
      FROM croupier_studio.operators o
      LEFT JOIN LATERAL (SELECT * FROM croupier_studio.operator_packages x
        WHERE x.environment_id=o.environment_id AND x.workspace_id=o.workspace_id AND x.operator_id=o.operator_id
        ORDER BY x.package_revision DESC LIMIT 1) p ON true
      LEFT JOIN LATERAL (SELECT ${draftColumns} FROM croupier_studio.operator_branding_drafts x
        WHERE x.environment_id=o.environment_id AND x.workspace_id=o.workspace_id AND x.operator_id=o.operator_id
        ORDER BY x.draft_revision DESC LIMIT 1) d ON true
      WHERE o.environment_id=$1 AND o.workspace_id=$2 ORDER BY o.slug`);
    return Object.freeze(rows.map(row=>{
      const company=operator(row.operator),pack=row.package?packageRow(row.package):null;
      return Object.freeze({operator:company,package:pack,draft:catalogueDraft(company,pack,row.draft)});
    }));
  }
  // The catalogue uses a draft only beside the company's package. One unreadable draft row must not fail every
  // company's catalogue (Admin's /admin/_data/catalog): it is left out with a log line, as no draft. Writers and
  // publication read the draft through latestDraft and still refuse it.
  function catalogueDraft(company,pack,row) {
    if(!pack||!row)return null;
    try{return draftRow(row);}
    catch(error){console.warn('operator_store_catalogue_draft_skipped',{operatorId:company.id,code:error?.code??'invalid'});return null;}
  }
  async function draftWrite(txQuery,input,{before,branding,publishedPackageRevision=null,retainedPresentation=null,retainedBranding}) {
    const operatorId=idText(ownValue(input,'operatorId')),actor=actorOf(input);
    const context=optionalOwn(input,'audit')??{actorId:'actor-'+createHash('sha256').update(actor).digest('hex'),accessClass:'system',requestId:randomUUID()};
    const actorId=idText(ownValue(context,'actorId')),accessClass=ownValue(context,'accessClass'),requestId=ownValue(context,'requestId');
    if(!['partner','internal-admin','system'].includes(accessClass)||!uuidPattern.test(requestId))fail('studio_invalid_data',422);
    const base=integer(ownValue(input,'expectedPackageRevision'),1,'studio_invalid_data',422);
    const source=publishedPackageRevision===null?(optionalOwn(input,'sourcePackageRevision')??null):null;
    if(source!==null)integer(source,1,'studio_invalid_data',422);
    const revision=(before?.revision??0)+1,action=publishedPackageRevision?'draft.publish':source?'draft.restore':'draft.save';
    let changes=canonicalStudioJson({before:before?{basePackageRevision:before.basePackageRevision,branding:publicEditableBranding(before.branding)}:null,
      after:{basePackageRevision:base,branding:publicEditableBranding(branding),sourcePackageRevision:source,publishedPackageRevision}});
    if(changes.length>10000){
      // Full snapshots remain in immutable draft revisions. Bound the journal without losing their identity.
      const brandingSha256=value=>createHash('sha256').update(canonicalStudioJson(publicEditableBranding(value))).digest('hex');
      changes=canonicalStudioJson({before:before?{draftRevision:before.revision,basePackageRevision:before.basePackageRevision,
        sourcePackageRevision:before.sourcePackageRevision,publishedPackageRevision:before.publishedPackageRevision,brandingSha256:brandingSha256(before.branding)}:null,
        after:{draftRevision:revision,basePackageRevision:base,sourcePackageRevision:source,publishedPackageRevision,brandingSha256:brandingSha256(branding)}});
    }
    if(changes.length>10000)fail('studio_invalid_data',422);
    if (isExtendedPresentationEnvelope(branding[PRESENTATION_STORAGE_KEY])) await assertExtendedPresentationStorage(txQuery, branding);
    await assertPresentationAvailable((text,values)=>txQuery(text,values.slice(2)),scope,
      {branding,presentation:branding[PRESENTATION_STORAGE_KEY]?decodePresentationPackage(branding[PRESENTATION_STORAGE_KEY]):null,lifecycle:readOperatorLifecycle(branding)},
      {retainedPresentation:retainedPresentation??(before?.branding?.[PRESENTATION_STORAGE_KEY]?decodePresentationPackage(before.branding[PRESENTATION_STORAGE_KEY]):null),retainedBranding:retainedBranding??before?.branding??{}});
    if(source!==null){
      const rows=await txQuery(`/* operator-store:package-by-revision */ SELECT ${packageColumns}
        FROM croupier_studio.operator_packages p WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND package_revision=$4`,[operatorId,source]);
      if(rows.length!==1)fail('studio_conflict',409);
      const restored=packageRow(rows[0]);
      await assertPresentationAvailable((text,values)=>txQuery(text,values.slice(2)),scope,
        {branding:restored.branding,presentation:readPackagePresentation(restored)});
    }
    const row=(await txQuery(`/* operator-store:write-branding-draft */ INSERT INTO croupier_studio.operator_branding_drafts
      (environment_id,workspace_id,operator_id,draft_revision,base_package_revision,branding,source_package_revision,published_package_revision,action,event_id,actor_id,access_class,occurred_at_ms,request_id,changes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING ${draftColumns}`,
      [operatorId,revision,base,canonicalBranding(branding),source,publishedPackageRevision,action,randomUUID(),actorId,accessClass,clock(),requestId,changes]))[0];
    if(!row)fail('studio_storage_unavailable');
    const saved=draftRow(row);
    if(saved.revision!==revision)fail('studio_corrupt_operator');
    return saved;
  }
  // Ett utkast går att publicera bara om det är öppet och bygger på paketet som publiceras om.
  function assertPublishableDraft(before,expectedPackage) {
    if(!before||before.action==='draft.publish'||before.basePackageRevision!==expectedPackage)fail('studio_conflict',409);
  }
  // Publiceringen journalförs som en ny utkastrevision med action draft.publish och det
  // publicerade paketets revision; samma rad för Utseendes publicering och rummets.
  const markDraftPublished=(txQuery,input,before,packageRevision)=>
    draftWrite(txQuery,input,{before,branding:before.branding,publishedPackageRevision:packageRevision});
  async function changeBrandingDraft(input,publish) {
    return withOperatorLock(async txQuery=>{
      const operatorId=idText(ownValue(input,'operatorId'));
      const expected=integer(ownValue(input,'expectedDraftRevision'),0,'studio_invalid_data',422);
      const expectedPackage=integer(ownValue(input,'expectedPackageRevision'),1,'studio_invalid_data',422);
      if(!await lockOperator(txQuery,operatorId))fail('studio_operator_not_found',404);
      const rows=await txQuery(`/* operator-store:current-package */ SELECT ${packageColumns} FROM croupier_studio.operator_packages p
        WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 ORDER BY package_revision DESC LIMIT 1`,[operatorId]);
      const pack=rows[0]?packageRow(rows[0]):null;
      const before=await latestDraft(txQuery,operatorId);
      if(pack?.revision!==expectedPackage||(before?.revision??0)!==expected)fail('studio_conflict',409);
      if(publish)assertPublishableDraft(before,expectedPackage);
      const branding=storedJson(canonicalBranding(ownValue(input,'branding')),canonicalBranding);
      if(!publish)return draftWrite(txQuery,input,{before,branding,retainedPresentation:readPackagePresentation(pack),retainedBranding:pack.branding});
      // One connection and transaction: any failure in either audit rolls back publication too.
      const saved=await publishWithin(txQuery,{...input,expectedRevision:expectedPackage,lanes:pack.lanes,games:pack.games,tables:pack.tables,branding},null,{rebaseDraft:false});
      const draft=await markDraftPublished(txQuery,input,before,saved.revision);
      return {package:saved,draft};
    });
  }
  async function saveBrandingDraft(input={}) { return changeBrandingDraft(input,false); }
  async function publishBrandingDraft(input={}) { return changeBrandingDraft(input,true); }
  // Studio 028 (operatörsvägen): spelbordets adress och bolagets portalinställningar, i bolagets
  // lås och med bolagets journal. Tolerant före 028 (operator-portal-store.mjs).
  const portal = createOperatorPortalStorage({ pool: sql, scope, query, withOperatorLock, lockOperator, auditWrite, clock,
    currentPackageWith, decodeImage, ownValue, optionalOwn, idText, integer, actorOf, auditActorId });

  return Object.freeze({
    ...portal,
    scope, assertExtendedPresentationReady, listAuditEvents, listOperators, listOperatorPublications, getOperatorBySlug, getOperatorById, listRoles, getRole, getMembership, listMemberships,
    getCurrentPackage, getPublishedRoomLimitPresets, getPublishedRoomConfigHeads, getCurrentPresentationContext, getPackage, listPackages, getBrandingDraft, saveBrandingDraft, publishBrandingDraft, resolvePartnerContext, createOperator, changeOperatorStatus, upsertRole, upsertMembership, publishPackage, publishDealerRetirementPackage, publishRoomGameConfig,
    assertPartnerJournalReady, recordPartnerTableEvent, isRoomPausedByPartner, recordPartnerRequest,
  });
}
