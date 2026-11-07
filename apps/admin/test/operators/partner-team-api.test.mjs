import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import { handlePartnerAuth } from '../../lib/partner-session.mjs';
import { createOperatorJournal } from '../../lib/operator-journal.mjs';
import { STANDARD_OPERATOR_ROLES } from '../../lib/operator-admin-api.mjs';
import { PARTNER_PERMISSIONS } from '../../../../packages/studio-access/server/partner-access-policy.mjs';
import { createOperatorStore } from '../../../../packages/operators/server/operator-store.mjs';
import { operatorMemoryPool, usersDb } from '../fixtures/operator-memory-pool.mjs';

const origin = 'https://public.example.invalid';
const host = 'public.example.invalid';
const scope = { environment: 'fixture', workspaceId: 'croupier' };
const now = 1_700_000_000_000;
const secret = 'correct-horse';

function credential(plain) {
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: scryptSync(plain, salt, 64).toString('hex') };
}
const users = [
  { id: '42', username: 'north-admin', email: 'admin@north.invalid', role: 'partner' },
  { id: '43', username: 'north-viewer', email: 'viewer@north.invalid', role: 'partner' },
  { id: '44', username: 'north-editor', email: 'editor@north.invalid', role: 'partner' },
  { id: '45', username: 'outside-partner', email: 'outside@partner.invalid', role: 'partner' },
  { id: '46', username: 'north-second-admin', email: 'second@north.invalid', role: 'partner' },
  { id: '7', username: 'internal-admin', email: 'admin@studio.invalid', role: 'admin' },
].map(user => ({ ...user, ...credential(secret) }));

const accountQueries = new Set([
  'SELECT id,username,role FROM users WHERE id=?',
  'SELECT id,username,role FROM users WHERE lower(username)=?',
  'SELECT id,username,role FROM users WHERE lower(email)=?',
]);
// Login and session reads from partner-session.mjs, plus the account lookups
// from operator-accounts.mjs through the shared fixture.
function authDb() {
  const accounts = usersDb(users);
  const sessions = [];
  const byLogin = key => users.filter(user => user.username.toLowerCase() === key || user.email.toLowerCase() === key);
  return {
    accounts,
    async transaction(work) { return work(); },
    prepare(sql) {
      if (accountQueries.has(sql) || sql.startsWith('SELECT id,username FROM users WHERE id IN (')
        || sql.startsWith('INSERT INTO users') || sql.startsWith('DELETE FROM tokens') || sql.startsWith('INSERT INTO tokens')) return accounts.prepare(sql);
      const rows = args => {
        if (sql.includes('FROM lab_sessions')) return sessions.filter(session => session.token_digest === args[0] && session.expires > args[1]);
        if (sql.includes('lower(username)=? OR lower(email)=?')) return byLogin(String(args[0]).toLowerCase());
        if (sql.includes('u.id=?')) return users.filter(user => user.id === String(args[0])).map(user => ({ ...user, epoch: 0 }));
        if (sql.startsWith('SELECT epoch FROM bo_auth_epochs')) return [];
        throw new Error(`unexpected auth query: ${sql}`);
      };
      return {
        async all(...args) { return rows(args).map(row => ({ ...row })); },
        async get(...args) { return rows(args).map(row => ({ ...row }))[0]; },
        async run(...args) {
          if (!sql.startsWith('INSERT INTO lab_sessions')) throw new Error(`unexpected auth write: ${sql}`);
          sessions.push({ token_digest: args[0], craig_user_id: args[1], role: args[2], source_stamp: args[3], auth_epoch: args[4], expires: args[5] });
          return { changes: 1 };
        },
      };
    },
  };
}
const gameDb = { prepare: () => ({ all: async () => [], get: async () => undefined, run: async () => ({ changes: 0 }) }) };

async function fixture({ memberships = [['42', 'partner-admin'], ['43', 'partner-viewer'], ['44', 'partner-editor'], ['46', 'partner-admin']] } = {}) {
  const pool = operatorMemoryPool();
  const store = await createOperatorStore({ sql: pool, scope, now: () => now });
  await store.createOperator({ actor: 'fixture', operatorId: 'north', slug: 'north', name: 'North' });
  for (const role of STANDARD_OPERATOR_ROLES) {
    await store.upsertRole({ actor: 'fixture', operatorId: 'north', roleId: role.id, label: role.label, permissions: [...role.permissions], delegable: role.delegable });
  }
  for (const [userId, roleId] of memberships) await store.upsertMembership({ actor: 'fixture', operatorId: 'north', userId, roleId, status: 'active' });
  const logs = [];
  const boDb = authDb();
  const config = {
    boDb, gameDb, scope, now: () => now, pool,
    allowedOrigins: [origin, 'https://studio.example.invalid'],
    publicHosts: [host, 'studio.example.invalid'],
    apiBase: '/admin-app/api/admin',
    authBase: '/admin-app/api/auth',
    rateLimit: async () => true,
    clientAddress: async () => '203.0.113.10',
    journal: createOperatorJournal({ now: () => now, log: (...line) => logs.push(line) }),
  };
  pool.trace.length = 0;
  return { pool, store, boDb, config, logs };
}
async function cookieFor(config, user) {
  const response = await handlePartnerAuth(new Request(`${origin}/admin-app/api/partner/login`, {
    method: 'POST',
    headers: { host, origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
    body: JSON.stringify({ user, pass: secret }),
  }), config);
  assert.equal(response.status, 200);
  const token = /^partner_session=([a-f0-9]{64});/.exec(response.headers.getSetCookie().find(value => value.startsWith('partner_session=')) || '')?.[1];
  assert.ok(token);
  return `partner_session=${token}`;
}
const teamUrl = (slug = 'north') => `${origin}/admin-app/api/partner/team?operator=${slug}`;
function read(cookie, url = teamUrl()) {
  return new Request(url, { headers: { host, ...(cookie ? { cookie } : {}) } });
}
function write(cookie, body, { url = teamUrl(), headers = {} } = {}) {
  const all = { host, origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', cookie, ...headers };
  for (const [key, value] of Object.entries(all)) if (value === null) delete all[key];
  return new Request(url, { method: 'POST', headers: all, body: JSON.stringify(body) });
}
const writes = pool => pool.trace.filter(entry => ['create-membership', 'cas-membership'].includes(entry.step));
const memberRow = (pool, userId, operatorId = 'north') => pool.tables.operator_memberships.find(row => row.operator_id === operatorId && row.user_id === userId);
function journalEntries(logs) {
  return logs.map(([tag, line]) => { assert.equal(tag, '[operator-journal]'); return JSON.parse(line); });
}

describe('partner team API', { concurrency: 1 }, () => {
  test('team requires partner_session, keeps the Origin gate and refuses a query-only pool', async () => {
    const { config, pool, logs } = await fixture();
    const missing = await handlePartnerAuth(read(), config);
    assert.equal(missing.status, 401);
    assert.equal(missing.headers.get('cache-control'), 'private, no-store');
    const cookie = await cookieFor(config, 'north-admin');
    const invite = { action: 'invite', email: 'outside@partner.invalid', roleId: 'partner-viewer' };
    for (const headers of [{ origin: null }, { origin: 'https://evil.example.invalid' }, { 'sec-fetch-site': 'cross-site' }]) {
      const denied = await handlePartnerAuth(write(cookie, invite, { headers }), config);
      assert.equal(denied.status, 403);
    }
    assert.equal((await handlePartnerAuth(write(cookie, invite, { url: `${origin}/admin-app/api/partner/team` }), config)).status, 400);
    assert.equal((await handlePartnerAuth(read(cookie, `${teamUrl()}&extra=1`), config)).status, 400);
    assert.equal((await handlePartnerAuth(new Request(teamUrl(), { method: 'PUT', headers: { host, origin, cookie } }), config)).status, 405);
    assert.deepEqual(writes(pool), []);
    assert.equal(memberRow(pool, '45'), undefined);
    assert.deepEqual(logs, []);
    let queries = 0;
    const queryOnly = { async query() { queries += 1; return { rows: [] }; } };
    for (const request of [read(cookie), write(cookie, invite)]) {
      const unavailable = await handlePartnerAuth(request, { ...config, pool: queryOnly });
      assert.equal(unavailable.status, 503);
    }
    assert.equal(queries, 0);
  });

  test('a partner without team.roles.assign reads the team (200) but every write is 403', async () => {
    const { config, pool, logs } = await fixture();
    const cookie = await cookieFor(config, 'north-viewer');
    const listed = await handlePartnerAuth(read(cookie), config);
    assert.equal(listed.status, 200);
    assert.equal(listed.headers.get('cache-control'), 'private, no-store');
    assert.equal(listed.headers.get('vary'), 'Cookie');
    const body = await listed.json();
    assert.equal(body.operatorId, 'north');
    assert.deepEqual(body.viewer, { userId: '43' });
    assert.deepEqual(body.can, { journal: false, invite: false, role: false, suspend: false });
    assert.deepEqual(body.inviteRoles, []);
    assert.deepEqual(body.roles.map(role => role.id), ['partner-admin', 'partner-editor', 'partner-viewer']);
    assert.deepEqual(body.members.map(member => [member.userId, member.username, member.roleId, member.status, member.revision]), [
      ['42', 'north-admin', 'partner-admin', 'active', 1],
      ['43', 'north-viewer', 'partner-viewer', 'active', 1],
      ['44', 'north-editor', 'partner-editor', 'active', 1],
      ['46', 'north-second-admin', 'partner-admin', 'active', 1],
    ]);
    for (const member of body.members) assert.deepEqual(member.allowed, { role: [], suspend: false, reactivate: false });
    assert.equal(JSON.stringify(body).includes('@'), false);
    for (const attempt of [
      { action: 'invite', email: 'outside@partner.invalid', roleId: 'partner-viewer' },
      { action: 'role', userId: '44', roleId: 'partner-viewer', expectedRevision: 1 },
      { action: 'suspend', userId: '44', expectedRevision: 1 },
      { action: 'reactivate', userId: '44', expectedRevision: 1 },
    ]) {
      const denied = await handlePartnerAuth(write(cookie, attempt), config);
      assert.equal(denied.status, 403, attempt.action);
      assert.deepEqual(await denied.json(), { error: 'Access denied' });
    }
    assert.deepEqual(writes(pool), []);
    assert.deepEqual(logs, []);
    // partner-editor has no team.read: it cannot list the team either.
    const editor = await cookieFor(config, 'north-editor');
    assert.equal((await handlePartnerAuth(read(editor), config)).status, 403);
  });

  test('an administrator sees per-member actions; admins and the viewer themselves are protected', async () => {
    const { config } = await fixture();
    const cookie = await cookieFor(config, 'north-admin');
    const body = await (await handlePartnerAuth(read(cookie), config)).json();
    assert.deepEqual(body.can, { journal: true, invite: true, role: true, suspend: true });
    assert.deepEqual(body.inviteRoles, ['partner-editor', 'partner-viewer']);
    const allowed = Object.fromEntries(body.members.map(member => [member.userId, member.allowed]));
    assert.deepEqual(allowed, {
      42: { role: [], suspend: false, reactivate: false },
      43: { role: ['partner-editor'], suspend: true, reactivate: false },
      44: { role: ['partner-viewer'], suspend: true, reactivate: false },
      46: { role: [], suspend: false, reactivate: false },
    });
  });

  test('invite links an existing partner account by e-mail; a repeat is 409 member and unknown accounts are 422', async () => {
    const { config, pool, logs, boDb } = await fixture();
    const cookie = await cookieFor(config, 'north-admin');
    const invited = await handlePartnerAuth(write(cookie, { action: 'invite', email: 'Outside@Partner.invalid', roleId: 'partner-viewer' }), config);
    assert.equal(invited.status, 200);
    const body = await invited.json();
    assert.deepEqual(body, { invited: true });
    const listed = await (await handlePartnerAuth(read(cookie), config)).json();
    assert.deepEqual(listed.members.find(member => member.userId === '45'), {
      userId: '45', username: 'outside-partner', roleId: 'partner-viewer', roleLabel: 'Partner viewer', status: 'active', revision: 1,
      allowed: { role: ['partner-editor'], suspend: true, reactivate: false },
    });
    assert.ok(boDb.accounts.queries.includes('SELECT id,username,role FROM users WHERE lower(email)=?'));
    const repeat = await handlePartnerAuth(write(cookie, { action: 'invite', email: 'outside@partner.invalid', roleId: 'partner-editor' }), config);
    assert.equal(repeat.status, 409);
    assert.deepEqual(await repeat.json(), { error: 'Conflict', reason: 'member' });
    assert.equal(memberRow(pool, '45').role_id, 'partner-viewer');
    for (const email of ['admin@studio.invalid', 'not-an-email', 42]) {
      const rejected = await handlePartnerAuth(write(cookie, { action: 'invite', email, roleId: 'partner-viewer' }), config);
      assert.equal(rejected.status, 422, String(email));
    }
    assert.equal(memberRow(pool, '7'), undefined);
    const unknownRole = await handlePartnerAuth(write(cookie, { action: 'invite', email: 'outside@partner.invalid', roleId: 'partner-owner' }), config);
    assert.equal(unknownRole.status, 422);
    // partner-admin is not delegable, and nobody re-invites themselves.
    for (const attempt of [
      { action: 'invite', email: 'viewer@north.invalid', roleId: 'partner-admin' },
      { action: 'invite', email: 'admin@north.invalid', roleId: 'partner-viewer' },
    ]) assert.equal((await handlePartnerAuth(write(cookie, attempt), config)).status, 403);
    for (const attempt of [
      { action: 'invite', userId: '45', roleId: 'partner-viewer' },
      { action: 'invite', email: 'outside@partner.invalid', roleId: 'partner-viewer', status: 'active' },
      { action: 'promote', userId: '45' },
    ]) assert.equal((await handlePartnerAuth(write(cookie, attempt), config)).status, 400);
    const entries = journalEntries(logs);
    assert.deepEqual(entries, [{
      at: new Date(now).toISOString(), actor: 'north-admin', action: 'team.invite', operatorId: 'north',
      target: { email: 'o***@partner.invalid' },
    }]);
    assert.equal(logs.flat().join(' ').includes('outside@partner.invalid'), false);
  });

  test('role change, suspension and reactivation use the membership revision; a stale revision is 409', async () => {
    const { config, pool, logs } = await fixture();
    const cookie = await cookieFor(config, 'north-admin');
    const changed = await handlePartnerAuth(write(cookie, { action: 'role', userId: '43', roleId: 'partner-editor', expectedRevision: 1 }), config);
    assert.equal(changed.status, 200);
    assert.deepEqual((await changed.json()).changed, { userId: '43', roleId: 'partner-editor', status: 'active', revision: 2 });
    const stale = await handlePartnerAuth(write(cookie, { action: 'role', userId: '43', roleId: 'partner-viewer', expectedRevision: 1 }), config);
    assert.equal(stale.status, 409);
    assert.deepEqual(await stale.json(), { error: 'Conflict', reason: 'revision' });
    assert.deepEqual(pool.trace.slice(-2).map(entry => entry.step), ['cas-membership', 'ROLLBACK']);
    assert.equal(memberRow(pool, '43').role_id, 'partner-editor');
    const suspended = await handlePartnerAuth(write(cookie, { action: 'suspend', userId: '43', expectedRevision: 2 }), config);
    assert.equal(suspended.status, 200);
    const afterSuspend = await suspended.json();
    assert.deepEqual(afterSuspend.changed, { userId: '43', roleId: 'partner-editor', status: 'suspended', revision: 3 });
    assert.deepEqual(afterSuspend.members.find(member => member.userId === '43').allowed, { role: [], suspend: false, reactivate: true });
    // A suspended member is reactivated first; role and repeated suspension are refused.
    assert.equal((await handlePartnerAuth(write(cookie, { action: 'role', userId: '43', roleId: 'partner-viewer', expectedRevision: 3 }), config)).status, 403);
    assert.equal((await handlePartnerAuth(write(cookie, { action: 'suspend', userId: '43', expectedRevision: 3 }), config)).status, 403);
    const reactivated = await handlePartnerAuth(write(cookie, { action: 'reactivate', userId: '43', expectedRevision: 3 }), config);
    assert.equal(reactivated.status, 200);
    assert.deepEqual((await reactivated.json()).changed, { userId: '43', roleId: 'partner-editor', status: 'active', revision: 4 });
    for (const attempt of [
      { action: 'suspend', userId: '46', expectedRevision: 1 },
      { action: 'role', userId: '46', roleId: 'partner-viewer', expectedRevision: 1 },
      { action: 'role', userId: '43', roleId: 'partner-admin', expectedRevision: 4 },
      { action: 'suspend', userId: '42', expectedRevision: 1 },
    ]) assert.equal((await handlePartnerAuth(write(cookie, attempt), config)).status, 403, JSON.stringify(attempt));
    assert.equal((await handlePartnerAuth(write(cookie, { action: 'suspend', userId: '99', expectedRevision: 1 }), config)).status, 404);
    assert.equal((await handlePartnerAuth(write(cookie, { action: 'role', userId: '43', roleId: 'partner-owner', expectedRevision: 4 }), config)).status, 422);
    for (const expectedRevision of [0, '4', 1.5, null]) {
      assert.equal((await handlePartnerAuth(write(cookie, { action: 'suspend', userId: '43', expectedRevision }), config)).status, 400);
    }
    assert.equal(memberRow(pool, '46').status, 'active');
    assert.deepEqual(journalEntries(logs).map(entry => [entry.action, entry.actor, entry.operatorId, entry.target.status, entry.target.revision]), [
      ['team.role', 'north-admin', 'north', 'active', 2],
      ['team.suspend', 'north-admin', 'north', 'suspended', 3],
      ['team.reactivate', 'north-admin', 'north', 'active', 4],
    ]);
  });

  test('a concurrently suspended actor is rejected after the operator lock; the store still protects the last administrator', async () => {
    const { config, pool, store, logs } = await fixture({ memberships: [] });
    // Only a custom, delegable administrator role can reach the guard through this path.
    await store.upsertRole({ actor: 'fixture', operatorId: 'north', roleId: 'co-admin', label: 'Co-admin', permissions: [...PARTNER_PERMISSIONS], delegable: true });
    await store.upsertMembership({ actor: 'fixture', operatorId: 'north', userId: '42', roleId: 'co-admin', status: 'active' });
    await store.upsertMembership({ actor: 'fixture', operatorId: 'north', userId: '46', roleId: 'co-admin', status: 'active' });
    const cookie = await cookieFor(config, 'north-admin');
    pool.before('lock-operator', tables => {
      const actor = tables.operator_memberships.find(row => row.operator_id === 'north' && row.user_id === '42');
      actor.status = 'suspended';
      actor.revision += 1;
    });
    pool.trace.length = 0;
    const refused = await handlePartnerAuth(write(cookie, { action: 'suspend', userId: '46', expectedRevision: 1 }), config);
    assert.equal(refused.status, 403);
    assert.deepEqual(await refused.json(), { error: 'Access denied' });
    const steps = pool.trace.filter(entry => entry.client !== 0).map(entry => entry.step);
    assert.ok(steps.indexOf('scope-lock') < steps.indexOf('lock-operator'));
    assert.ok(steps.indexOf('lock-operator') < steps.indexOf('get-membership'));
    assert.equal(steps.includes('cas-membership'), false);
    assert.equal(steps.at(-1), 'ROLLBACK');
    assert.equal(memberRow(pool, '46').status, 'active');
    assert.deepEqual(logs, []);
    // The suspended actor's next request no longer gets past the membership check.
    assert.equal((await handlePartnerAuth(read(cookie), config)).status, 403);
    await assert.rejects(() => store.upsertMembership({ actor: 'fixture', operatorId: 'north', userId: '46',
      roleId: 'co-admin', status: 'suspended', expectedRevision: 1 }), error => error.code === 'studio_last_operator_admin');
    assert.equal(memberRow(pool, '46').status, 'active');
  });

  test('a new address is invited with one mail; an existing address is linked with the same response and no mail', async () => {
    const { config, pool, boDb } = await fixture();
    const sent = [];
    config.mail = { async send(message) { sent.push(message); return { sent: true }; } };
    config.publicOrigin = origin;
    const cookie = await cookieFor(config, 'north-admin');
    const before = users.length;
    const created = await handlePartnerAuth(write(cookie, { action: 'invite', email: 'New.Person@partner.invalid', roleId: 'partner-viewer' }), config);
    const linked = await handlePartnerAuth(write(cookie, { action: 'invite', email: 'outside@partner.invalid', roleId: 'partner-editor' }), config);
    assert.equal(created.status, 200);
    assert.equal(linked.status, 200);
    assert.deepEqual(await created.json(), { invited: true });
    assert.deepEqual(await linked.json(), { invited: true });
    assert.equal(users.length, before + 1);
    const account = users.find(user => user.email === 'new.person@partner.invalid');
    assert.equal(account.role, 'partner');
    assert.equal(account.username, 'new.person@partner.invalid');
    assert.equal(account.hash ?? null, null);
    assert.equal(memberRow(pool, account.id).status, 'invited');
    assert.equal(memberRow(pool, account.id).role_id, 'partner-viewer');
    assert.equal(memberRow(pool, '45').status, 'active');
    assert.equal(memberRow(pool, '45').role_id, 'partner-editor');
    assert.equal(sent.length, 1);
    const link = new URL(sent[0].link);
    assert.equal(link.origin, origin);
    assert.equal(link.pathname, '/partner/set-password');
    assert.match(link.searchParams.get('t'), /^[A-Za-z0-9_-]{32,128}$/);
    assert.equal(link.searchParams.has('password'), false);
    assert.equal(sent[0].password, undefined);
    assert.match(sent[0].text, /North/);
    assert.match(sent[0].text, /Partner viewer/);
    assert.equal(sent[0].to, 'new.person@partner.invalid');
    const token = link.searchParams.get('t');
    assert.equal(boDb.accounts.tokens[0].token, `studio-sha256:${createHash('sha256').update(token).digest('hex')}`);
    assert.equal(boDb.accounts.tokens[0].kind, 'invite');
    assert.equal(boDb.accounts.tokens[0].username, 'new.person@partner.invalid');
    const viewer = await cookieFor(config, 'north-viewer');
    assert.equal((await handlePartnerAuth(write(viewer, { action: 'invite', email: 'other@partner.invalid', roleId: 'partner-viewer' }), config)).status, 403);
    assert.equal(users.some(user => user.email === 'other@partner.invalid'), false);
    const taken = { ...config, gameDb: { prepare: () => ({ all: async () => [{ player_id: 'p1' }] }) } };
    assert.equal((await handlePartnerAuth(write(cookie, { action: 'invite', email: 'player@partner.invalid', roleId: 'partner-viewer' }), taken)).status, 422);
    assert.equal(users.some(user => user.email === 'player@partner.invalid'), false);
  });

  test('the sixth invitation from one actor within the hour is 429 and creates nothing', async () => {
    const { config, pool } = await fixture();
    const sent = [];
    config.mail = { async send(message) { sent.push(message); return { sent: true }; } };
    config.publicOrigin = origin;
    const cookie = await cookieFor(config, 'north-second-admin');
    for (let index = 1; index <= 5; index += 1) {
      const response = await handlePartnerAuth(write(cookie, { action: 'invite', email: `hour-${index}@partner.invalid`, roleId: 'partner-viewer' }), config);
      assert.equal(response.status, 200, String(index));
      assert.deepEqual(await response.json(), { invited: true });
    }
    const blocked = await handlePartnerAuth(write(cookie, { action: 'invite', email: 'hour-6@partner.invalid', roleId: 'partner-viewer' }), config);
    assert.equal(blocked.status, 429);
    assert.deepEqual(await blocked.json(), { error: 'Too many attempts' });
    assert.equal(sent.length, 5);
    assert.equal(users.some(user => user.email === 'hour-6@partner.invalid'), false);
    assert.equal(pool.tables.operator_memberships.filter(row => row.status === 'invited').length, 5);
  });
});

test('journal read is fresh, permission-gated and scoped; team change carries authenticated audit identity',async()=>{
 const f=await fixture(),admin=await cookieFor(f.config,'north-admin'),viewer=await cookieFor(f.config,'north-viewer');
 const url=origin+'/admin-app/api/partner/journal?operator=north';
 assert.equal((await handlePartnerAuth(read(null,url),f.config)).status,401);
 assert.equal((await handlePartnerAuth(read(viewer,url),f.config)).status,403);
 const before=f.pool.tables.operator_audit_events.length;
 const changed=await handlePartnerAuth(write(admin,{action:'suspend',userId:'44',expectedRevision:1}),f.config);
 assert.equal(changed.status,200);assert.equal(f.pool.tables.operator_audit_events.length,before+1);
 const response=await handlePartnerAuth(read(admin,url),f.config);assert.equal(response.status,200);
 assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(response.headers.get('vary'),'Cookie');
 const journal=await response.json(),entry=journal.entries.find(row=>row.action==='team.suspend');
 assert.equal(entry.actor,'42');assert.equal(entry.accessClass,'partner');assert.equal(entry.resourceId,'44');
 assert.deepEqual([entry.beforeRevision,entry.afterRevision],[1,2]);
 assert.doesNotMatch(JSON.stringify(journal),/admin@north|cookie|salt|hash/);
 assert.equal((await handlePartnerAuth(read(admin,origin+'/admin-app/api/partner/journal?operator=missing'),f.config)).status,404);
 memberRow(f.pool,'42').status='suspended';
 assert.equal((await handlePartnerAuth(read(admin,url),f.config)).status,403);
});
test('journal insertion failure returns503 and rolls team membership back with no new event',async()=>{
 const f=await fixture(),cookie=await cookieFor(f.config,'north-admin'),before=structuredClone(f.pool.tables);
 f.pool.before('audit-write',()=>{throw Object.assign(Error('fixture audit missing'),{code:'42P01'});});
 assert.equal((await handlePartnerAuth(write(cookie,{action:'suspend',userId:'44',expectedRevision:1}),f.config)).status,503);
 assert.deepEqual(f.pool.tables,before);assert.deepEqual(f.logs,[]);
});

test('journal validates bounded pagination and tenant scope even when a cursor comes from another company',async()=>{
 const f=await fixture(),cookie=await cookieFor(f.config,'north-admin');
 const url=origin+'/admin-app/api/partner/journal?operator=north';
 for(const suffix of ['&limit=0','&limit=101','&limit=01','&limit=bad','&limit=25&limit=25','&cursor=not-json','&extra=value']){
  assert.equal((await handlePartnerAuth(read(cookie,url+suffix),f.config)).status,400,suffix);
 }
 assert.equal((await handlePartnerAuth(read(cookie,url+'&limit=25'),f.config)).status,200);
 const first=await (await handlePartnerAuth(read(cookie,url+'&limit=1'),f.config)).json();
 assert.equal(first.entries.length,1);assert.ok(first.nextCursor);
 const second=await (await handlePartnerAuth(read(cookie,url+'&limit=1&cursor='+first.nextCursor),f.config)).json();
 assert.equal(second.entries.length,1);assert.notEqual(second.entries[0].id,first.entries[0].id);
 await f.store.createOperator({actor:'fixture',operatorId:'other-company',slug:'other-company',name:'Other'});
 const other=(await f.store.listAuditEvents('other-company')).entries[0];
 const cursor=Buffer.from(JSON.stringify({atMs:other.atMs,id:other.id})).toString('base64url');
 const rows=await (await handlePartnerAuth(read(cookie,url+'&cursor='+cursor),f.config)).json();
 assert.equal(rows.operatorId,'north');assert.ok(rows.entries.every(row=>row.resourceId!=='other-company'));
});

// Spelbordets Historik: publiceringshistoriken (kind=publications) läses med
// reports.read och bär bara package.publish, utan ändringsinnehåll; hela
// journalen, med teamets händelser, kräver fortfarande team.read och team.roles.assign.
test('publication history needs reports.read and carries only publications; the full journal keeps its team gate',async()=>{
 const f=await fixture({memberships:[['42','partner-admin'],['43','partner-viewer'],['44','partner-editor']]});
 await f.store.upsertRole({actor:'fixture',operatorId:'north',roleId:'reports-only',label:'Reports',permissions:['overview.read','reports.read'],delegable:true});
 await f.store.upsertRole({actor:'fixture',operatorId:'north',roleId:'team-only',label:'Team',permissions:['overview.read','team.read','team.roles.assign'],delegable:false});
 await f.store.upsertMembership({actor:'fixture',operatorId:'north',userId:'45',roleId:'reports-only',status:'active'});
 await f.store.upsertMembership({actor:'fixture',operatorId:'north',userId:'46',roleId:'team-only',status:'active'});
 for(const tables of [['room-a'],['room-a','room-b']])
  await f.store.publishPackage({actor:'fixture',operatorId:'north',lanes:['mobile-phone'],games:['blackjack'],tables,rooms:tables.map(id=>({schemaVersion:2,id,name:id,operatorId:'north',presentationLaneId:'mobile-phone',gameLaneId:'mobile-phone',state:'live'})),branding:{}});
 await f.store.createOperator({actor:'fixture',operatorId:'south',slug:'south',name:'South'});
 await f.store.publishPackage({actor:'fixture',operatorId:'south',lanes:['mobile-phone'],games:['blackjack'],tables:['south-room'],rooms:[{schemaVersion:2,id:'south-room',name:'South',operatorId:'south',presentationLaneId:'mobile-phone',gameLaneId:'mobile-phone',state:'live'}],branding:{}});
 const [admin,viewer,editor,reader,teamAdmin]=await Promise.all(['north-admin','north-viewer','north-editor','outside-partner','north-second-admin'].map(user=>cookieFor(f.config,user)));
 assert.equal((await handlePartnerAuth(write(admin,{action:'suspend',userId:'44',expectedRevision:1}),f.config)).status,200);
 const full=origin+'/admin-app/api/partner/journal?operator=north',publications=full+'&kind=publications';
 assert.equal((await handlePartnerAuth(read(null,publications),f.config)).status,401);
 // Läsaren (standardrollen) och en egen roll med bara reports.read får publiceringarna, aldrig hela journalen.
 for(const [name,cookie] of [['viewer',viewer],['reports-only',reader]]){
  assert.equal((await handlePartnerAuth(read(cookie,full),f.config)).status,403,name);
  const response=await handlePartnerAuth(read(cookie,publications),f.config);
  assert.equal(response.status,200,name);
  assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(response.headers.get('vary'),'Cookie');
  const body=await response.json();
  assert.equal(body.operatorId,'north');assert.equal(body.nextCursor,null);
  // Samma tidsstämpel i fixturen: raderna jämförs i revisionsordning.
  assert.deepEqual(body.entries.map(row=>[row.beforeRevision,row.afterRevision]).sort((a,b)=>a[1]-b[1]),[[null,1],[1,2]],name);
  // Bara id, tid och revisioner: inget konto-id, accessClass, requestId, resourceType/Id eller ändringsinnehåll.
  for(const row of body.entries){
   assert.deepEqual(Object.keys(row).sort(),['afterRevision','atMs','beforeRevision','id'],name);
   assert.match(row.id,/^[a-f0-9-]{36}$/,name);assert.ok(Number.isSafeInteger(row.atMs),name);
  }
  assert.doesNotMatch(JSON.stringify(body),/fixture|partner|internal-admin|"package"/,name);
  assert.doesNotMatch(JSON.stringify(body),/room-a|room-b|south|team\.|membership\.|role\.|operator\.create|admin@north/,name);
  // Sidor och markör räknar bara publiceringar.
  const first=await (await handlePartnerAuth(read(cookie,publications+'&limit=1'),f.config)).json();
  assert.equal(first.entries.length,1);assert.ok(first.nextCursor);
  const second=await (await handlePartnerAuth(read(cookie,publications+'&limit=1&cursor='+first.nextCursor),f.config)).json();
  assert.equal(second.entries.length,1);assert.equal(second.nextCursor,null);
  assert.deepEqual([...first.entries,...second.entries].map(row=>row.afterRevision).sort(),[1,2]);
 }
 // Utan reports.read: redaktören och en teamadministratör utan rapporter nekas publiceringarna.
 assert.equal((await handlePartnerAuth(read(editor,publications),f.config)).status,403);
 assert.equal((await handlePartnerAuth(read(teamAdmin,publications),f.config)).status,403);
 // Hela journalen är oförändrad för den som har team.read och team.roles.assign.
 for(const cookie of [admin,teamAdmin]){
  const body=await (await handlePartnerAuth(read(cookie,full),f.config)).json();
  assert.ok(body.entries.some(row=>row.action==='team.suspend'));
  assert.ok(body.entries.some(row=>row.action==='package.publish'&&row.changes?.after?.tables));
 }
 assert.equal((await handlePartnerAuth(read(admin,publications),f.config)).status,200);
 // Bolag B nekas, och en okänd eller dubblerad kind är 400.
 assert.equal((await handlePartnerAuth(read(reader,origin+'/admin-app/api/partner/journal?operator=south&kind=publications'),f.config)).status,403);
 for(const suffix of ['&kind=team','&kind=','&kind=publications&kind=publications','&kind=PUBLICATIONS'])
  assert.equal((await handlePartnerAuth(read(reader,full+suffix),f.config)).status,400,suffix);
 // En avstängd läsare nekas på nästa läsning.
 memberRow(f.pool,'45').status='suspended';
 assert.equal((await handlePartnerAuth(read(reader,publications),f.config)).status,403);
});
