import { createHash } from 'node:crypto';
import { validateStudioScope } from '../../../packages/studio-registry/server/document-contract.mjs';
import { keyOperator } from '../access/partner-operator.mjs';

const fingerprint = row => row?.salt && row?.hash
  ? createHash('sha256').update(`${row.salt}:${row.hash}`).digest('hex') : null;
const sessionFields = ['player_id', 'source_stamp', 'display_name', 'expires'];
const copySession = row => row && Object.fromEntries(sessionFields.map(key => [key, row[key]]));
const sameSession = (a, b) => b && sessionFields.every(key => Object.is(a[key], b[key]));
const abort = signal => {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Shared command aborted', 'AbortError');
};

/** Locked counterpart to the PostgreSQL player binding. Call only after R/P/A
 * in the same G -> S transaction. This helper opens no connection/transaction.
 * P precedes credential/session locks to match existing account writers. The
 * session is first read only for provenance, then locked last and compared in
 * full. G also fences an absent BO epoch row, whose existing meaning is zero.
 * The caller must retain this outer transaction through command and response.
 * With snapshot:true the same reads run in the caller's shared read snapshot
 * (REPEATABLE READ READ ONLY, no G/S): one committed state and no row locks.
 * A read, never a command, uses it; its caller captures twice and compares.
 */
export function createSharedCommandAuth({ db, boDb, scope, playerAccounts = false, now = Date.now } = {}) {
  if (![db, boDb].every(value => typeof value?.prepare === 'function'
    && typeof value?.assertSharedTransaction === 'function')
    || typeof playerAccounts !== 'boolean' || typeof now !== 'function') {
    throw new TypeError('Explicit shared command authentication adapters required');
  }
  const studioScope = Object.freeze(validateStudioScope(scope));
  const assertCurrent = (signal, snapshot = false) => {
    abort(signal);
    const mode = snapshot ? { studioScope, snapshot: true } : { studioScope, serialize: true };
    db.assertSharedTransaction(mode);
    boDb.assertSharedTransaction(mode);
  };
  const clock = () => {
    const value = now();
    if (!Number.isSafeInteger(value) || value < 0) throw new TypeError('Invalid shared command clock');
    return value;
  };
  async function bindingById(sessionId, { actorId, signal, snapshot = false } = {}) {
    if (typeof snapshot !== 'boolean') throw new TypeError('Invalid shared command read mode');
    // A snapshot has one committed state and takes no row lock: its row locks are left out there.
    const read = async (database, sql, parameters) => {
      assertCurrent(signal, snapshot);
      const row = await database.prepare(snapshot ? sql.replace(/ FOR\sSHARE$/, '') : sql).get(...parameters);
      assertCurrent(signal, snapshot);
      return row;
    };
    assertCurrent(signal, snapshot);
    const digest = typeof sessionId === 'string' && /^player-([a-f0-9]{64})$/.exec(sessionId)?.[1];
    if (!digest || typeof actorId !== 'string' || !actorId) return null;
    const first = copySession(await read(db,
      'SELECT player_id,source_stamp,display_name,expires FROM player_sessions WHERE digest=? AND expires>?',
      [digest, clock()]));
    if (!first || first.player_id !== actorId || !Number.isSafeInteger(first.expires)
      || first.expires <= clock() || typeof first.source_stamp !== 'string') return null;
    const local = /^local:([a-f0-9]{64})$/.exec(first.source_stamp);
    const credential = /^credential:([a-f0-9]{64})$/.exec(first.source_stamp);
    // Only stamped partner sessions: an older stampless one never becomes a command binding.
    const partner = /^partner:([^:]+):([a-f0-9]{64})$/.exec(first.source_stamp);
    if (!local && !credential && !partner || local && !playerAccounts) return null;

    const player = await read(db, 'SELECT id,status FROM players WHERE id=? FOR SHARE', [actorId]);
    if (!player || player.id !== actorId || player.status !== 'active') return null;
    let operatorId;
    if (partner) {
      // Nyckel→bolag (docs/games/partner-api.md#company-binding): the key row is locked between P and the session,
      // as rotation and revocation take it before deleting sessions. A rotated, revoked, external
      // wallet or company-less key binds nothing. Its company is read tolerantly until PR C.
      const key = await read(boDb, "SELECT id,secret,revoked_at,wallet_url,to_jsonb(k)->>'operator_id' AS operator_id FROM api_keys k WHERE id=? FOR SHARE",
        [partner[1]]);
      if (!key || key.id !== partner[1] || key.revoked_at || key.wallet_url || typeof key.secret !== 'string'
        || createHash('sha256').update(key.secret).digest('hex') !== partner[2]) return null;
      operatorId = keyOperator(key);
      if (operatorId === null) return null;
    } else if (local) {
      const account = await read(db, 'SELECT player_id,salt,hash FROM player_accounts WHERE player_id=? FOR SHARE', [actorId]);
      if (!account || account.player_id !== actorId || fingerprint(account) !== local[1]) return null;
    } else {
      const link = await read(db, 'SELECT craig_user_id FROM craig_player_links WHERE player_id=? FOR SHARE', [actorId]);
      if (!link || typeof link.craig_user_id !== 'string' || !link.craig_user_id) return null;
      const user = await read(boDb, 'SELECT id,salt,hash FROM users WHERE id=? FOR SHARE', [link.craig_user_id]);
      if (!user || String(user.id) !== link.craig_user_id
        || fingerprint(user) !== credential[1]) return null;
    }
    const locked = await read(db,
      'SELECT player_id,source_stamp,display_name,expires FROM player_sessions WHERE digest=? AND expires>? FOR SHARE',
      [digest, clock()]);
    if (!sameSession(first, locked) || locked.expires <= clock()) return null;
    return Object.freeze({ actorId, sessionId, expiresAt: locked.expires,
      ...(partner ? { partnerKeyId: partner[1], operatorId } : { partnerKeyId: null }) });
  }
  return Object.freeze({ bindingById });
}
