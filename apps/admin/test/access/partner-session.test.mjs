import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {cloudPresentationFixture} from '../fixtures/cloud-presentation.mjs';
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { createStudioNativeAuth } from '../../../../packages/studio-access/studio-native-auth.mjs';
import { handlePartnerAuth, authorizePartner, isPartnerAuthConfig, partnerSessionDigest } from '../../lib/partner-session.mjs';
import { partnerWorkspaceData, partnerWorkspaceInitialData } from '../../lib/partner-data.mjs';

const routeUrl = new URL('../../app/api/partner/[...action]/route.ts', import.meta.url);
const routeSource = stripTypeScriptTypes(await readFile(routeUrl, 'utf8'))
  .replace(/from (['"])(\.[^'"]+)\1/g, (_match, _quote, specifier) => `from '${new URL(specifier, routeUrl).href}'`);
const route = await import('data:text/javascript;base64,' + Buffer.from(routeSource).toString('base64'));

const publicOrigin = 'https://public.example.invalid';
const labOrigin = 'https://studio.example.invalid';
const scope = { environment: 'fixture', workspaceId: 'croupier' };
const now = 1_700_000_000_000;
const secret = 'correct-horse';
const wrong = 'incorrect-horse';

function credential(plain) {
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: scryptSync(plain, salt, 64).toString('hex') };
}
const partnerPassword = credential(secret);
const adminPassword = credential(secret);
const users = [
  { id: '42', username: 'north-partner', email: 'north@partner.invalid', role: 'partner', epoch: 0, ...partnerPassword },
  { id: '7', username: 'internal-admin', email: 'admin@studio.invalid', role: 'admin', epoch: 0, ...adminPassword },
];
const sessions = [];
let limits = [];
function findUsers(login) {
  const key = String(login || '').toLowerCase();
  return users.filter(user => user.username.toLowerCase() === key || user.email.toLowerCase() === key);
}
const boDb = {
  async transaction(work) { return work(); },
  prepare(sql) {
    return {
      async all(...args) {
        if (sql.includes('FROM users') && sql.includes('lower(username)')) return findUsers(args[0]).map(user => ({ ...user }));
        if (sql.includes('u.id=?')) return users.filter(user => String(user.id) === String(args[0])).map(user => ({ ...user }));
        if (sql.includes('username=?')) return users.filter(user => user.username === args[0]).map(user => ({ id: user.id, role: user.role }));
        if (sql.includes('FROM lab_sessions')) {
          return sessions.filter(session => session.token_digest === args[0] && session.expires > args[1]).map(session => ({ ...session }));
        }
        if (sql.includes('bo_auth_epochs')) {
          const user = users.find(item => String(item.id) === String(args[0]));
          return user ? [{ epoch: user.epoch }] : [];
        }
        return [];
      },
      async get(...args) { return (await this.all(...args))[0]; },
      async run(...args) {
        if (sql.startsWith('INSERT INTO lab_sessions')) {
          sessions.push({ token_digest: args[0], craig_user_id: args[1], role: args[2], source_stamp: args[3], auth_epoch: args[4], expires: args[5] });
        } else if (sql.includes('DELETE FROM lab_sessions')) {
          for (let index = sessions.length - 1; index >= 0; index -= 1) {
            if (sessions[index].craig_user_id === String(args[0]) && sessions[index].role === args[1]) sessions.splice(index, 1);
          }
        } else if (sql.includes('bo_auth_epochs')) {
          const user = users.find(item => String(item.id) === String(args[0]));
          if (user) user.epoch += 1;
        }
        return { changes: 1 };
      },
    };
  },
};
const gameDb = { prepare: () => ({ all: async () => [], get: async () => undefined, run: async () => ({ changes: 0 }) }) };
const config = {
  boDb, gameDb, scope, now: () => now,
  allowedOrigins: [publicOrigin, labOrigin],
  publicHosts: ['public.example.invalid', 'studio.example.invalid'],
  apiBase: '/admin-app/api/admin',
  authBase: '/admin-app/api/auth',
  rateLimit: async input => { limits.push(input); return true; },
  clientAddress: async () => '203.0.113.10',
};
const northId = 'operator-demo-north';
// A reader of the snapshot: the sections it carries follow these permissions (partner-data.mjs).
const role = {
  id: 'role-partner', permissions: ['overview.read', 'tables.read', 'presentations.read'], label: 'Partner',
  operatorId: northId, scope,
};
const activeMembership = { userId: '42', roleId: role.id, status: 'active', operatorId: northId, scope, name: 'North Partner', email: 'north@partner.invalid' };
function operator(id, slug, name) {
  return { id, slug, name, status: 'active', scope };
}
const north = operator(northId, 'demo-north', 'Demo North');
const south = operator('operator-demo-south', 'demo-south', 'Demo South');
function memoryStore() {
  let suspended = false;
  const calls = { packages: 0 };
  return {
    calls,
    suspend() { suspended = true; },
    async listOperators() { return [north, south]; },
    async getOperatorBySlug(slug) { return [north, south].find(item => item.slug === slug) ?? null; },
    async getMembership(operatorId, userId) {
      if (userId !== '42' || operatorId !== northId) return null;
      return suspended ? { ...activeMembership, status: 'suspended' } : { ...activeMembership };
    },
    async getRole(operatorId, roleId) {
      assert.equal(operatorId, northId);
      assert.equal(roleId, role.id);
      return { ...role };
    },
    async resolvePartnerContext({ account, operatorSlug }) {
      if (account?.userId !== '42' || account.role !== 'partner' || operatorSlug !== 'demo-north') return null;
      return {
        account: { userId: '42', role: 'partner', status: 'active' },
        scope, operator: north,
        membership: suspended ? { ...activeMembership, status: 'suspended' } : { ...activeMembership },
        role: { ...role },
      };
    },
    async getCurrentPackage(operatorId) {
      calls.packages += 1;
      assert.equal(operatorId, northId);
      return {
        package_revision: 3,
        lanes: [{ id: 'lane-1', name: 'Nordic', dealer: 'astrid' }],
        tables: [{ id: 'table-1', name: 'North 1', game: 'blackjack', presentationId: 'lane-1' }],
      };
    },
  };
}
function withStore(store = memoryStore()) {
  return { ...config, store };
}
function loginRequest(user, pass, headers = {}) {
  return new Request(`${publicOrigin}/admin-app/api/partner/login`, {
    method: 'POST',
    headers: {
      host: 'public.example.invalid', origin: publicOrigin, 'sec-fetch-site': 'same-origin',
      'content-type': 'application/json', ...headers,
    },
    body: JSON.stringify({ user, pass }),
  });
}
function cookieOf(response) {
  const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [response.headers.get('set-cookie')].filter(Boolean);
  return cookies.find(value => value.startsWith('partner_session=')) || '';
}
function tokenOf(response) {
  return /^partner_session=([a-f0-9]{64});/.exec(cookieOf(response))?.[1] || '';
}

describe('partner auth boundary', { concurrency: 1 }, () => {
test('partner and internal cookies do not authorize each other', async () => {
  let reads = 0;
  const counting = { prepare() { reads += 1; return { get: async () => null, all: async () => [] }; }, transaction: async work => work() };
  const partnerOnly = new Request('https://public.example.invalid/control', { headers: { cookie: `partner_session=${'ab'.repeat(32)}` } });
  await assert.rejects(() => createStudioNativeAuth({ boDb: counting, scope })(partnerOnly), error => error.statusCode === 401);
  assert.equal(reads, 0);
  const adminOnly = new Request('https://public.example.invalid/partner', { headers: { cookie: `lab_session=${'cd'.repeat(32)}` } });
  await assert.rejects(() => authorizePartner(adminOnly, config), error => error.statusCode === 401);
  const loggedIn = await handlePartnerAuth(loginRequest('north-partner', secret), config);
  assert.equal(loggedIn.status, 200);
  const token = tokenOf(loggedIn);
  assert.match(token, /^[a-f0-9]{64}$/);
  const asLab = new Request('https://public.example.invalid/admin-app', { headers: { cookie: `lab_session=${token}` } });
  await assert.rejects(() => createStudioNativeAuth({ boDb, scope, now: () => now })(asLab), error => error.statusCode === 401);
  const session = await authorizePartner(new Request('https://public.example.invalid/partner', { headers: { cookie: `partner_session=${token}` } }), config);
  assert.deepEqual(session, { user: 'north-partner', accountId: '42', role: 'partner', scope });
  assert.equal(sessions.some(item => item.token_digest === partnerSessionDigest(token) && item.role === 'partner'), true);
  assert.equal(sessions.some(item => item.token_digest === createHash('sha256').update(token).digest('hex')), false);
});

test('login POST rejects a wrong password and a non-partner without saying which field failed', async () => {
  limits = [];
  const bad = await handlePartnerAuth(loginRequest('north-partner', wrong), config);
  const missing = await handlePartnerAuth(loginRequest('nobody', wrong), config);
  const admin = await handlePartnerAuth(loginRequest('internal-admin', secret), config);
  const badBody = await bad.json();
  const missingBody = await missing.json();
  const adminBody = await admin.json();
  assert.equal(bad.status, 401);
  assert.deepEqual(badBody, missingBody);
  assert.deepEqual(adminBody, badBody);
  const text = JSON.stringify([badBody, missingBody, adminBody]);
  assert.equal(text.includes(wrong), false);
  assert.equal(text.includes(secret), false);
  assert.equal(text.includes('north-partner'), false);
  assert.equal(text.includes('password'), false);
  assert.equal(text.includes('username'), false);
  assert.equal(bad.headers.get('set-cookie'), null);
  assert.equal(admin.headers.get('set-cookie'), null);
  assert.equal(limits.every(item => item.action === 'login' && !JSON.stringify(item).includes(secret)), true);
  const malformed = await handlePartnerAuth(loginRequest('north-partner', secret, { 'content-type': 'text/plain' }), config);
  assert.equal(malformed.status, 415);
  assert.equal((await malformed.text()).includes(secret), false);
});

test('logout clears the partner cookie and the old token no longer authorizes', async () => {
  const loggedIn = await handlePartnerAuth(loginRequest('north-partner', secret), config);
  const token = tokenOf(loggedIn);
  const cookie = `partner_session=${token}`;
  const headers = {
    host: 'public.example.invalid', origin: publicOrigin, 'sec-fetch-site': 'same-origin',
    'content-type': 'application/json', cookie,
  };
  const response = await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/logout`, { method: 'POST', headers, body: '{}' }), config);
  assert.equal(response.status, 200);
  const cleared = cookieOf(response);
  assert.match(cleared, /partner_session=;/);
  assert.match(cleared, /Max-Age=0/);
  assert.match(cleared, /HttpOnly/);
  assert.match(cleared, /Secure/);
  assert.match(cleared, /SameSite=Lax/);
  assert.match(cleared, /Path=\//);
  assert.equal(cleared.includes('lab_session'), false);
  assert.equal(cleared.includes('bo_jwt'), false);
  await assert.rejects(() => authorizePartner(new Request('https://public.example.invalid/partner', { headers: { cookie } }), config), error => error.statusCode === 401);
});

test('a north membership cannot read demo-south, and a suspended membership is denied', async () => {
  const loggedIn = await handlePartnerAuth(loginRequest('north-partner', secret), config);
  const cookie = `partner_session=${tokenOf(loggedIn)}`;
  const store = memoryStore();
  const authed = { ...withStore(store) };
  const snapshot = await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/snapshot?operator=demo-north`, {
    headers: { host: 'public.example.invalid', cookie },
  }), authed);
  assert.equal(snapshot.status, 200);
  assert.equal(snapshot.headers.get('cache-control'), 'private, no-store');
  assert.equal(snapshot.headers.get('x-content-type-options'), 'nosniff');
  const body = await snapshot.json();
  assert.equal(body.preview, false);
  assert.equal(body.notConnected, undefined);
  assert.equal(body.operator.id, northId);
  assert.equal(body.players, undefined);
  assert.equal(body.transactions, undefined);
  assert.deepEqual(body.role, { id: 'role-partner', label: 'Partner' });
  assert.equal(JSON.stringify(body).includes('demo-south'), false);
  assert.deepEqual(body.team, []); // This role has overview.read, but not team.read.
  assert.ok(body.tables.length > 0);
  for (const item of body.tables) assert.equal(item.operatorId, northId);
  assert.equal(body.presentations, undefined);
  assert.equal(body.packageRevision, '3');
  const south = await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/snapshot?operator=demo-south`, {
    headers: { host: 'public.example.invalid', cookie },
  }), authed);
  assert.equal(south.status, 403);
  assert.deepEqual(await south.json(), { error: 'Access denied' });
  assert.equal(store.calls.packages, 1);
  store.suspend();
  const denied = await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/snapshot?operator=demo-north`, {
    headers: { host: 'public.example.invalid', cookie },
  }), authed);
  assert.equal(denied.status, 403);
  assert.equal(store.calls.packages, 1);
  await assert.rejects(() => partnerWorkspaceData(new Request('https://public.example.invalid/partner', { headers: { cookie } }), {
    operatorSlug: 'missing-operator', config: authed, store,
  }), error => error.statusCode === 404);
});

test('the partner index lists only member operators and the route rejects other methods', async () => {
  const loggedIn = await handlePartnerAuth(loginRequest('north-partner', secret), config);
  const cookie = `partner_session=${tokenOf(loggedIn)}`;
  const store = memoryStore();
  const page = await partnerWorkspaceInitialData(new Request('http://public.example.invalid/admin-app/partner', {
    headers: { host: 'public.example.invalid', cookie },
  }), { config: withStore(store), store });
  assert.equal(page.snapshot.preview, false);
  assert.deepEqual(page.snapshot.operators, [{ id: northId, slug: 'demo-north', name: 'Demo North' }]);
  assert.equal(page.session.user, 'north-partner');
  assert.equal(page.apiBase, '/admin-app/api/partner/snapshot');
  assert.equal(store.calls.packages, 0);
  await assert.rejects(() => partnerWorkspaceInitialData(new Request('http://public.example.invalid/admin-app/partner', {
    headers: { host: 'public.example.invalid', origin: 'https://evil.invalid', cookie },
  }), { config: withStore(store), store }), error => error.statusCode === 403);
  // Next calls GET/POST as (request, { params }). The route must not hand that
  // context to handlePartnerAuth as a configuration (production 503 on every
  // partner request until 8 Oct 2026), and the library must not accept it.
  assert.notEqual(route.POST, handlePartnerAuth);
  assert.notEqual(route.GET, handlePartnerAuth);
  assert.equal(route.GET.length, 1);
  assert.equal(route.POST.length, 1);
  const nextContext = { params: Promise.resolve({ action: ['login'] }) };
  const viaLibrary = await handlePartnerAuth(loginRequest('north-partner', secret), nextContext);
  assert.equal(viaLibrary.status, 503, 'route context is not a configuration; without native env the server config is unavailable');
  assert.equal(isPartnerAuthConfig(nextContext), false);
  assert.equal(isPartnerAuthConfig(config), true);
  for (const method of ['PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']) {
    const response = await route[method](new Request(`${publicOrigin}/admin-app/api/partner/login`, { method }));
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'GET, POST');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(await response.text(), '');
  }
});

test('branding requires partner_session, rejects a query-only pool, and keeps the login Origin gate', async () => {
  const loggedIn = await handlePartnerAuth(loginRequest('north-partner', secret), config);
  const cookie = `partner_session=${tokenOf(loggedIn)}`;
  const headers = { host: 'public.example.invalid', cookie };
  const missing = await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/branding?operator=demo-north`, {
    headers: { host: 'public.example.invalid' },
  }), config);
  assert.equal(missing.status, 401);
  assert.equal(missing.headers.get('cache-control'), 'private, no-store');
  const noOrigin = await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/branding?operator=demo-north`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    body: JSON.stringify({ expectedRevision: 1, branding: {} }),
  }), config);
  assert.equal(noOrigin.status, 403);
  const loginQuery = await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/login?operator=demo-north`, {
    method: 'POST',
    headers: {
      host: 'public.example.invalid', origin: publicOrigin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json',
    },
    body: JSON.stringify({ user: 'north-partner', pass: secret }),
  }), config);
  assert.equal(loginQuery.status, 400);
  let queries = 0;
  const unavailable = await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/branding?operator=demo-north`, { headers }), {
    ...config,
    pool: { async query() { queries += 1; return { rows: [] }; } },
  });
  assert.equal(unavailable.status, 503);
  assert.equal(queries, 0);
});

test('branding read follows the lane, requires configure, and refuses deprecated implicit publication', async () => {
  const loggedIn = await handlePartnerAuth(loginRequest('north-partner', secret), config);
  const cookie = `partner_session=${tokenOf(loggedIn)}`;
  const readProject = async () => ({ lanes: [{ id: 'mobile-phone', operatorAdjustable: ['table.color'] }] });
  function storeFor(permissions) {
    const published = [];
    const role = { id: 'partner-admin', permissions, operatorId: northId, scope };
    const membership = { userId: '42', roleId: role.id, status: 'active', operatorId: northId, scope };
    const pack = {
      operatorId: northId, revision: 4, lanes: ['mobile-phone'], games: ['blackjack'], tables: ['table-a'],
      branding: { color: '#112233', name: 'North' },
    };
    return {
      published,
      async getBrandingDraft(){return null;},
      async saveBrandingDraft(){throw Error('not used');},
      async publishBrandingDraft(){throw Error('not used');},
      async getPackage(){return pack;},
      async listPackages(){return [pack];},
      async getOperatorBySlug(slug) { return slug === 'demo-north' ? north : null; },
      async getMembership() { return { ...membership }; },
      async getRole() { return { ...role, permissions: [...permissions] }; },
      async resolvePartnerContext() {
        return {
          account: { userId: '42', role: 'partner', status: 'active' },
          scope,
          operator: { id: northId, status: 'active', scope },
          membership: { ...membership },
          role: { ...role, permissions: [...permissions] },
        };
      },
      async getCurrentPackage() { return { ...pack, lanes: [...pack.lanes], games: [...pack.games], tables: [...pack.tables], branding: { ...pack.branding } }; },
      async publishPackage(input) {
        published.push(input);
        return { ...pack, revision: 5, branding: { ...pack.branding, ...input.branding }, lanes: [...input.lanes], games: [...input.games], tables: [...input.tables] };
      },
    };
  }
  // Spelbordens utseende is the presentation: a role without presentations.read gets 403 even on GET,
  // and tables.read (the room list) does not stand in for it.
  for (const permissions of [['overview.read'], ['overview.read', 'tables.read']]) {
    const denied = await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/branding?operator=demo-north`, {
      headers: { host: 'public.example.invalid', cookie },
    }), { ...config, store: storeFor(permissions), readProject, readAdministration: async () => ({ rooms: [] }) });
    assert.equal(denied.status, 403, permissions.join());
    assert.deepEqual(await denied.json(), { error: 'Access denied' });
  }
  const reader = storeFor(['overview.read', 'presentations.read']);
  const authed = { ...config, store: reader, readProject,readAdministration:async()=>({rooms:[]}) };
  const read = await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/branding?operator=demo-north`, {
    headers: { host: 'public.example.invalid', cookie },
  }), authed);
  assert.equal(read.status, 200);
  assert.equal(read.headers.get('cache-control'), 'private, no-store');
  const body = await read.json();
  assert.deepEqual(body.adjustable, ['table.color']);
  assert.equal(body.canConfigure, false);
  assert.equal(body.packageRevision, 4);
  const denied = await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/branding?operator=demo-north`, {
    method: 'POST',
    headers: {
      host: 'public.example.invalid', origin: publicOrigin, 'sec-fetch-site': 'same-origin',
      'content-type': 'application/json', cookie,
    },
    body: JSON.stringify({ expectedRevision: 4, branding: { color: '#00ff00' } }),
  }), authed);
  assert.equal(denied.status, 403);
  assert.equal(reader.published.length, 0);
  // presentations.configure alone cannot write either: the entry needs presentations.read as well.
  const configureOnly = storeFor(['overview.read', 'presentations.configure']);
  const refused = await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/branding?operator=demo-north`, {
    method: 'POST',
    headers: {
      host: 'public.example.invalid', origin: publicOrigin, 'sec-fetch-site': 'same-origin',
      'content-type': 'application/json', cookie,
    },
    body: JSON.stringify({ expectedRevision: 4, branding: { color: '#00ff00' } }),
  }), { ...config, store: configureOnly, readProject });
  assert.equal(refused.status, 403);
  assert.equal(configureOnly.published.length, 0);
  const writer = storeFor(['overview.read', 'presentations.read', 'presentations.configure']);
  const saved = await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/branding?operator=demo-north`, {
    method: 'POST',
    headers: {
      host: 'public.example.invalid', origin: publicOrigin, 'sec-fetch-site': 'same-origin',
      'content-type': 'application/json', cookie,
    },
    body: JSON.stringify({ expectedRevision: 4, branding: { color: '#00ff00' } }),
  }), { ...config, store: writer, readProject });
  assert.equal(saved.status, 400);
  assert.equal(writer.published.length, 0);
});
});

import {withPackagePresentation} from '../../../../packages/presentation/server/presentation-package.mjs';
import {defaultPresentationLane} from '../../../../packages/presentation/contracts/studio-model.mjs';
test('scoped snapshot projects the frozen lane format and never substitutes the live project',async()=>{
  const loggedIn=await handlePartnerAuth(loginRequest('north-partner',secret),config);
  const cookie=`partner_session=${tokenOf(loggedIn)}`;
  const presentation={schemaVersion:1,projectRevision:'frozen-r1',lanes:[{...defaultPresentationLane('astrid'),label:'Publicerad North'}],assets:[]};
  const store={...memoryStore(),getCurrentPackage:async()=>({operatorId:northId,revision:7,lanes:['mobile-phone'],tables:['room-1'],branding:withPackagePresentation({name:'North'},presentation)})};
  const response=await handlePartnerAuth(new Request(`${publicOrigin}/admin-app/api/partner/snapshot?operator=demo-north`,{headers:{host:'public.example.invalid',cookie}}),{...withStore(store),readAdministration:async()=>({rooms:[]})});
  assert.equal(response.status,200);
  const body=await response.json();
  // Den frysta presentationen och tilldelningen bär miljön.
  assert.equal(body.presentation.lanes[0].label,'Publicerad North');
  assert.deepEqual(body.assignment.lanes,[{id:body.presentation.lanes[0].id,label:'Publicerad North'}]);
  assert.deepEqual(body.assignment.dealers.map(dealer=>dealer.id),['astrid']);
  assert.deepEqual(body.assignment.tables,[]);
  assert.equal(body.presentation.projectRevision,'frozen-r1');
  assert.equal(body.packageRevision,'7');
  assert.equal(JSON.stringify(body).includes('_scoutPresentation'),false);
  assert.deepEqual(body.tables,[]);
  for(const key of ['presentations','roomBindings','summary','mode'])assert.equal(body[key],undefined,key);
});

for (const schemaVersion of [1,2,3]) test('partner tables require cloud registration and actual room ownership with presentation v'+schemaVersion,async()=>{
  const loggedIn=await handlePartnerAuth(loginRequest('north-partner',secret),config);
  const cookie=`partner_session=${tokenOf(loggedIn)}`;
  const lane={...defaultPresentationLane('astrid'),id:'published-portrait',label:'Publicerad presentation'};
  const {playback,...captured}=cloudPresentationFixture({lanes:[lane]}).presentation;
  const presentation=schemaVersion===1?{schemaVersion:1,projectRevision:'historical',lanes:[lane],assets:[]}
    :{...captured,schemaVersion,...(schemaVersion===3?{playback}:{})};
  const room=(id,operatorId,state='live')=>({schemaVersion:2,id,name:id==='room-live'?'Johns blackjack':id,
    operatorId,presentationLaneId:'published-portrait',gameLaneId:'actual-portrait',state});
  const administration={gameLane:'actual-portrait',gameLanes:[{schemaVersion:1,id:'actual-portrait',label:'Runtime',
    renderer:'portrait-video',dealer:'astrid',mediaCollection:'astrid-presentation'}],
    rooms:[room('room-live',northId),room('room-preview',northId,'preview'),room('room-foreign','other-company'),
      room('room-not-in-package',northId)]};
  const pack={operatorId:northId,revision:9,lanes:['published-portrait'],
    tables:['room-live','room-preview'],rooms:structuredClone(administration.rooms.slice(0,2)),branding:withPackagePresentation({},presentation)};
  const store={...memoryStore(),getCurrentPackage:async()=>pack};
  const request=new Request(`${publicOrigin}/admin-app/api/partner/snapshot?operator=demo-north`,{headers:{host:'public.example.invalid',cookie}});
  const body=await partnerWorkspaceData(request,{operatorSlug:'demo-north',store,config:{...config,readAdministration:async()=>administration}});
  if(schemaVersion===1){
    assert.deepEqual(body.tables,[],'historical names alone do not authorize cloud rooms');
    assert.equal(body.summary,undefined);
  }else{
    assert.deepEqual(body.tables.map(row=>row.id),['room-live','room-preview']);
    assert.equal(body.tables[0].name,'Johns blackjack');
    assert.equal(body.tables[0].operatorId,northId);
    assert.equal(body.tables[0].presentationId,'published-portrait');
    assert.deepEqual(body.tables.filter(row=>row.status==='active').map(row=>row.id),['room-live']);
    pack.rooms[0].game='roulette';
    const roulette=await partnerWorkspaceData(request,{operatorSlug:'demo-north',store,config:{...config,readAdministration:async()=>administration}});
    assert.equal(roulette.tables[0].game,'roulette');
    assert.equal(roulette.tables[1].game,'blackjack');
    for(const broken of [{...pack,tables:[...pack.tables,'room-missing']},
      {...pack,rooms:pack.rooms.map((room,index)=>index===0?{...room,operatorId:'other-company'}:room)}])
      await assert.rejects(partnerWorkspaceData(request,{operatorSlug:'demo-north',store:{...store,getCurrentPackage:async()=>broken},
        config:{...config,readAdministration:async()=>administration}}),{code:'studio_corrupt_operator'});
  }
  const incompatible=structuredClone(administration);
  incompatible.gameLanes[0].renderer='indexed-video';
  incompatible.gameLanes[0].mediaCollection='legacy-dealers';
  const rejected=await partnerWorkspaceData(request,{operatorSlug:'demo-north',store,
    config:{...config,readAdministration:async()=>incompatible}});
  assert.deepEqual(rejected.tables,[]);
  assert.equal(rejected.summary,undefined);
  await assert.rejects(partnerWorkspaceData(request,{operatorSlug:'demo-north',store,
    config:{...config,readAdministration:async()=>{throw Object.assign(Error('unavailable'),{statusCode:503});}}}),
    error=>error.statusCode===503);
});


import {canonicalStudioJson} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {createStudioMemoryPool} from '../../../../test/fixtures/studio-memory-pool.mjs';
import {createStudioRepository} from '../../../../packages/studio-registry/server/document-repository.mjs';
import {createOperatorStore} from '../../../../packages/operators/server/operator-store.mjs';
import {defaultCompositionSettings} from '../../../../packages/presentation/contracts/composition-settings.mjs';
import {savedBlackjackTableGeometry} from '../../../../test/fixtures/saved-table-geometry.mjs';
import {layerAssetPath} from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import {presentationCapabilitiesForVersion} from '../../../../packages/presentation/capability-contract.mjs';
import {createGameEntrySelector} from '../../../../packages/presentation/server/game-entry-selector.mjs';
import {resolvePlayerSelection} from '../../../../packages/presentation/runtime/player-choices.mjs';

async function nativeBrandingFixture({anchors=false,tableGeometry=anchors,capabilityVersion=21,unrelatedAnchors=false,packageRooms=false,
  permissions=['overview.read','tables.read','presentations.read','presentations.configure']}={}) {
  const base=createStudioMemoryPool(),trace=[];
  const scoped=row=>({environment_id:scope.environment,workspace_id:scope.workspaceId,...row});
  const lane={...defaultPresentationLane('linnea'),id:'linnea-published',dealers:['linnea','nora'],operatorAdjustable:['dealer'],composition:defaultCompositionSettings()};
  lane.layers.dealer={enabled:true,default:'linnea',allowed:['linnea','nora']};
  const tableAsset={schemaVersion:1,id:'33333333-3333-4333-8333-333333333333',role:'table',label:'Board',
    contentType:'image/png',sha256:'a'.repeat(64),size:32,width:1920,height:1080};
  tableAsset.pathname=layerAssetPath(tableAsset);
  if(tableGeometry){
    lane.operatorAdjustable.push('table.color');
    lane.layers.table={...lane.layers.table,enabled:true,default:tableAsset.id,allowed:[tableAsset.id]};
    lane.composition.blackjackTables=[savedBlackjackTableGeometry(tableAsset.id)];
    if(anchors)lane.composition.blackjackTables[0].desktop.anchors={cards:{target:'scene',rect:{x:.1,y:.2,width:.6,height:.5}}};
  }
  // v2 intentionally keeps this room on its one published portrait adapter.
  const cloud=cloudPresentationFixture({lanes:[lane],assets:tableGeometry?[tableAsset]:[]});
  const {playback:_playback,...captured}=cloud.presentation;
  const presentation={...captured,schemaVersion:2};
  let state={drafts:[],operatorAudits:[],operators:[scoped({operator_id:northId,slug:'demo-north',name:'North',status:'active',created_at_ms:1})],
    roles:[scoped({operator_id:northId,role_id:role.id,label:'Configure',permissions:JSON.stringify(permissions),delegable:false})],
    memberships:[scoped({operator_id:northId,user_id:'42',role_id:role.id,status:'active',revision:1,created_at_ms:1})],
    packages:[scoped({operator_id:northId,package_revision:1,lanes:JSON.stringify([lane.id]),games:'["blackjack"]',tables:'["room-native"]',branding:canonicalStudioJson(withPackagePresentation({name:'North'},presentation)),published_at_ms:1})]};
  // Two tables written with the package's own rooms (Studio 023, L3).
  const nativeRooms=[{schemaVersion:2,id:'room-native',name:'Linneas rum',operatorId:northId,presentationLaneId:lane.id,gameLaneId:'portrait-linnea',state:'live'},
    ...(packageRooms?[{schemaVersion:2,id:'room-two',name:'Andra bordet',operatorId:northId,presentationLaneId:lane.id,gameLaneId:'portrait-linnea',state:'live'}]:[])];
  Object.assign(state.packages[0],{tables:canonicalStudioJson(nativeRooms.map(room=>room.id)),rooms:canonicalStudioJson(nativeRooms)});
  function anchoredPresentation(){
    const value=structuredClone(presentation),target=value.lanes[0];
    target.layers.table={...target.layers.table,enabled:true,default:tableAsset.id,allowed:[tableAsset.id]};
    value.assets=[tableAsset];target.composition.blackjackTables=[savedBlackjackTableGeometry(tableAsset.id)];
    target.composition.blackjackTables[0].desktop.anchors={cards:{target:'scene',rect:{x:.1,y:.2,width:.6,height:.5}}};
    return value;
  }
  if(unrelatedAnchors)state.packages.push(scoped({...state.packages[0],operator_id:'other-operator',
    tables:canonicalStudioJson(nativeRooms.map(room=>'other-'+room.id)),
    rooms:canonicalStudioJson(nativeRooms.map(room=>({...room,id:'other-'+room.id,operatorId:'other-operator'}))),
    branding:canonicalStudioJson(withPackagePresentation({name:'Other'},anchoredPresentation()))}));
  let beforeWrite=null,clientSequence=0,writeTransactions=0;
  const copy=value=>structuredClone(value);
  const result=(rows=[],command='SELECT')=>({rows:copy(rows),command});
  function operatorQuery(sql,values,source) {
    const tag=/operator-store:([a-z-]+)/.exec(sql)?.[1];
    const rows=key=>source[key].filter(row=>row.environment_id===values[0]&&row.workspace_id===values[1]);
    if(sql.includes('/* studio:current-package-rooms */')) {
      const latest=new Map();
      for(const row of rows('packages'))if(!latest.has(row.operator_id)||row.package_revision>latest.get(row.operator_id).package_revision)latest.set(row.operator_id,row);
      return result([...latest.values()].sort((a,b)=>a.operator_id.localeCompare(b.operator_id)));
    }
    if(tag==='operator-by-slug')return result(rows('operators').filter(row=>row.slug===values[2]));
    if(tag==='operator-by-id'||tag==='lock-operator')return result(rows('operators').filter(row=>row.operator_id===values[2]));
    if(tag==='get-role')return result(rows('roles').filter(row=>row.operator_id===values[2]&&row.role_id===values[3]));
    if(tag==='get-membership')return result(rows('memberships').filter(row=>row.operator_id===values[2]&&row.user_id===values[3]));
    if(tag==='current-package')return result(rows('packages').filter(row=>row.operator_id===values[2]).sort((a,b)=>b.package_revision-a.package_revision).slice(0,1));

    if(tag==='current-branding-draft')return result(rows('drafts').filter(row=>row.operator_id===values[2]).sort((a,b)=>b.draft_revision-a.draft_revision).slice(0,1));
    if(tag==='list-packages')return result(rows('packages').filter(row=>row.operator_id===values[2]&&(values[3]===null||row.package_revision<values[3])).sort((a,b)=>b.package_revision-a.package_revision).slice(0,values[4]));
    if(tag==='package-by-revision')return result(rows('packages').filter(row=>row.operator_id===values[2]&&row.package_revision===values[3]));
    if(tag==='write-branding-draft'){
      const row=scoped({operator_id:values[2],draft_revision:values[3],base_package_revision:values[4],branding:values[5],source_package_revision:values[6],
        published_package_revision:values[7],action:values[8],event_id:values[9],actor_id:values[10],access_class:values[11],occurred_at_ms:values[12],request_id:values[13],changes:values[14]});
      source.drafts.push(row);return result([row],'INSERT');
    }
    if(tag==='audit-write') {source.operatorAudits.push(copy(values));return result([{event_id:values[3]}]);}
    if(tag==='publish-package') {
      const revision=Math.max(0,...rows('packages').filter(row=>row.operator_id===values[2]).map(row=>row.package_revision))+1;
      const row=scoped({operator_id:values[2],package_revision:revision,lanes:values[3],games:values[4],tables:values[5],branding:values[6],published_at_ms:values[7],rooms:values[8]});
      source.packages.push(row);return result([row],'INSERT');
    }
    throw Error('unsupported native operator fixture query '+tag);
  }
  const pool={trace,base,snapshot:()=>copy(state),
    async query(sql,values=[]) {
      // This schema has no migration 021: company material is not installed.
      if(sql.includes('/* operator-materials:materials-ready */'))return result([{ledgered:0,present:false}]);
      trace.push({client:0,tag:/operator-store:([a-z-]+)/.exec(sql)?.[1],values:copy(values)});return operatorQuery(sql,values,state);},
    async connect() {
      const client=await base.connect(),id=++clientSequence;let working,readonly,mutating=false;
      return {release:()=>client.release(),async query(sql,values=[]) {
        const tag=/operator-store:([a-z-]+)/.exec(sql)?.[1]??/studio:([a-z-]+)/.exec(sql)?.[1]??sql.split(/\s/)[0];
        trace.push({client:id,tag,sql,values:copy(values)});
        if(sql.startsWith('BEGIN')) {readonly=sql.includes('READ ONLY');if(!readonly){writeTransactions++;mutating=true;if(beforeWrite){const change=beforeWrite;beforeWrite=null;change();}}working=copy(state);}
        if(sql.includes('operator-store:')||sql.includes('/* studio:current-package-rooms */'))return operatorQuery(sql,values,working);
        const response=await client.query(sql,values);
        if(sql==='COMMIT'&&!readonly&&response.command!=='ROLLBACK')state=working;
        if(sql==='COMMIT'||sql==='ROLLBACK'){if(mutating){writeTransactions--;mutating=false;}working=null;}
        return response;
      }};
    },
  };
  const repository=createStudioRepository({pool,scope});
  await repository.initializeDocument('project',{value:cloud.project,actor:'fixture'});
  for(const {revision,...record} of cloud.mediaRows)await repository.registerMedia(record,{actor:'fixture'});
  const administration={rooms:structuredClone(nativeRooms),
    gameLane:'portrait-linnea',gameLanes:[{schemaVersion:1,id:'portrait-linnea',label:'Linnea',renderer:'portrait-video',dealer:'linnea',mediaCollection:'linnea-presentation'}],
    tiers:{classic:'vera',high:'astrid',vip:'amira'},tournaments:[],pitboss:{payout10x:true,streak5:true,randomWalkMin:45}};
  await repository.initializeDocument('administration',{value:{...administration,rooms:state.packages.flatMap(pack=>JSON.parse(pack.rooms))},revision:'admin-native-1',actor:'fixture'});
  const nativeConfig={...config,pool,readProject:()=>assert.fail('frozen N2 never reads latest project'),
    env:{CROUPIER_BACKEND_ORIGIN:'https://render.example.invalid'},fetchImpl:async(_url,{headers})=>{
      assert.equal(writeTransactions,0,'no capability HTTP inside SQL mutation');
      const requested=Number(headers['X-Presentation-Capability-Version']??1);
      trace.push({client:0,tag:'capabilities',requested});
      return Response.json(presentationCapabilitiesForVersion(Math.min(requested,capabilityVersion)));
    }};
  const login=await handlePartnerAuth(loginRequest('north-partner',secret),nativeConfig),cookie='partner_session='+tokenOf(login);
  const get=(operator='demo-north')=>handlePartnerAuth(new Request(publicOrigin+'/admin-app/api/partner/branding?operator='+encodeURIComponent(operator),{headers:{host:'public.example.invalid',cookie}}),nativeConfig);
  const command=(body,operator='demo-north')=>handlePartnerAuth(new Request(publicOrigin+'/admin-app/api/partner/branding?operator='+encodeURIComponent(operator),{
    method:'POST',headers:{host:'public.example.invalid',cookie,origin:publicOrigin,'sec-fetch-site':'same-origin','content-type':'application/json'},
    body:JSON.stringify(body)}),nativeConfig);
  const save=(dealer='linnea')=>command({action:'save-draft',expectedDraftRevision:state.drafts.at(-1)?.draft_revision??0,expectedPackageRevision:1,branding:{lane:lane.id,dealer}});
  const saveRoomColor=()=>command({action:'save-draft',expectedDraftRevision:state.drafts.at(-1)?.draft_revision??0,expectedPackageRevision:1,
    branding:{lane:lane.id,color:'#112233',roomOverrides:{'room-native':{color:'#334455'}}}});
  const review=()=>command({action:'review',expectedDraftRevision:state.drafts.at(-1)?.draft_revision??0,expectedPackageRevision:1});
  const publish=reviewToken=>command({action:'publish',expectedDraftRevision:state.drafts.at(-1)?.draft_revision??0,expectedPackageRevision:1,reviewToken});
  const post=async(dealer='linnea')=>{
    const saved=await save(dealer);if(saved.status!==200)return saved;
    const reviewed=await review();if(reviewed.status!==200)return reviewed;
    return publish((await reviewed.json()).reviewToken);
  };
  trace.length=0;
  return {pool,repository,presentation,administration,get,post,command,save,saveRoomColor,review,publish,changeBeforeWrite:change=>{beforeWrite=change;},
    addLockedAnchors:()=>{state.packages[0].branding=canonicalStudioJson(withPackagePresentation({name:'North'},anchoredPresentation()));},
    changePackageRevision:()=>{state.packages[0].package_revision=2;},
    revoke:()=>{state.memberships[0].status='suspended';},
    setPermissions:list=>{state.roles[0].permissions=JSON.stringify(list);},
    removeMembership:()=>{state.memberships=[];},
    addCompany:()=>{state.operators.push(scoped({operator_id:'operator-demo-south',slug:'demo-south',name:'South',status:'active',created_at_ms:1}));
      state.packages.push(scoped({...state.packages[0],operator_id:'operator-demo-south',
        tables:canonicalStudioJson(nativeRooms.map(room=>'south-'+room.id)),
        rooms:canonicalStudioJson(nativeRooms.map(room=>({...room,id:'south-'+room.id,operatorId:'operator-demo-south'})))}));},
    changeAdmin:()=>base.corruptDocument(scope,'administration',row=>({...row,revision:'admin-native-2'}))};
}

test('room material publication rejects partner access and forged scope or authority fields at the HTTP boundary',async()=>{
  const f=await nativeBrandingFixture(),before=f.pool.snapshot();
  const intent={action:'publish-room-material',roomId:'room-native',expectedDraftRevision:0,expectedPackageRevision:1,reviewToken:'unused'};
  for(const extra of [{operatorId:'other'},{audit:{accessClass:'internal-admin'}},{branding:{}},{gameConfig:{language:'sv'}}])
    assert.equal((await f.command({...intent,...extra})).status,400);
  assert.equal((await f.command(intent)).status,403);
  assert.equal((await f.command(intent,'other')).status,404);
  assert.deepEqual(f.pool.snapshot(),before);
});

test('native discard accepts only scoped revision intent and preserves the published package',async()=>{
  const f=await nativeBrandingFixture();assert.equal((await f.save()).status,200);
  const before=f.pool.snapshot(),current=await(await f.get()).json();
  const intent={action:'discard-draft',expectedDraftRevision:1,expectedPackageRevision:1};
  for(const extra of [{operatorId:'other'},{branding:{}},{sourcePackageRevision:1}])
    assert.equal((await f.command({...intent,...extra})).status,400);
  assert.equal((await f.command(intent,'other')).status,404);
  assert.equal((await f.command({...intent,expectedDraftRevision:0})).status,409);
  assert.deepEqual(f.pool.snapshot(),before);
  const response=await f.command(intent);assert.equal(response.status,200);
  const saved=await response.json();assert.equal(saved.operatorId,current.operatorId);assert.equal(saved.draft,null);assert.equal(saved.draftRevision,2);
  assert.equal(saved.packageRevision,current.packageRevision);assert.deepEqual(saved.branding,current.branding);assert.deepEqual(saved.presentation,current.presentation);
  assert.deepEqual(f.pool.snapshot().packages,before.packages);assert.equal((await(await f.get()).json()).draft,null);
  assert.equal((await f.review()).status,409);
});

test('native discard rechecks access inside the transaction and keeps the draft when access changes',async()=>{
  const f=await nativeBrandingFixture();assert.equal((await f.save()).status,200);
  const before=f.pool.snapshot();f.changeBeforeWrite(f.revoke);
  const response=await f.command({action:'discard-draft',expectedDraftRevision:1,expectedPackageRevision:1});
  assert.equal(response.status,403);
  const after=f.pool.snapshot();assert.deepEqual(after.drafts,before.drafts);assert.deepEqual(after.packages,before.packages);assert.deepEqual(after.operatorAudits,before.operatorAudits);
});

test('native N2 saves on one scoped client and frozen dealer choice reaches the actual room',async()=>{
  const f=await nativeBrandingFixture(),read=await f.get();assert.equal(read.status,200,JSON.stringify(f.pool.trace.map(row=>row.tag)));
  assert.deepEqual((await read.json()).dealerChoices,{'linnea-published':['linnea']});
  f.pool.trace.length=0;
  const response=await f.post();assert.equal(response.status,200);const saved=await response.json();
  assert.equal(saved.packageRevision,2);assert.equal(saved.branding.dealer,'linnea');
  const write=f.pool.trace.find(row=>row.tag==='publish-package'),locked=f.pool.trace.filter(row=>row.client===write.client);
  assert.equal(locked.filter(row=>row.sql?.startsWith('BEGIN')).length,1,'no nested BEGIN');
  for(const tag of ['lock-operator','get-membership','get-role','read-document','current-package','publish-package'])assert.ok(locked.some(row=>row.tag===tag),tag+' on same client');
  assert.equal(locked.at(-1).tag,'COMMIT');
  const store=await createOperatorStore({sql:f.pool,scope,now:()=>now}),pack=await store.getCurrentPackage(northId);
  const select=createGameEntrySelector({policy:{readGameConfiguration(){},readSaved:async()=>({project:{lanes:[],dealers:[]},administration:f.administration})},
    packages:{resolve:async()=>({operator:{id:northId,status:'active'},package:pack})}});
  const {selection}=await select('operator=demo-north&table=room-native');
  const actual=resolvePlayerSelection({choices:selection.choices,branding:selection.branding,currentDealer:selection.dealer,composition:selection.composition});
  assert.equal(actual.dealer,'linnea');assert.equal(selection.roomId,'room-native');assert.equal(selection.packageRevision,2);
  assert.deepEqual(selection.composition.settings,f.presentation.lanes[0].composition);
});
test('native N2 never saves Nora while the published portrait room renders Linnea',async()=>{
  const f=await nativeBrandingFixture(),before=f.pool.snapshot();
  assert.equal((await f.post('nora')).status,409);assert.deepEqual(f.pool.snapshot(),before);
  assert.equal(f.pool.trace.some(row=>row.tag==='publish-package'),false);
});
test('native administration changed after review refuses publication and preserves the draft',async()=>{
  const f=await nativeBrandingFixture();assert.equal((await f.save()).status,200);
  const reviewed=await f.review(),token=(await reviewed.json()).reviewToken;f.changeBeforeWrite(f.changeAdmin);
  assert.equal((await f.publish(token)).status,409);assert.equal(f.pool.snapshot().drafts.length,1);assert.equal(f.pool.snapshot().packages.length,1);
  assert.ok(f.pool.trace.some(row=>row.tag==='ROLLBACK'));assert.equal(f.pool.trace.some(row=>row.tag==='publish-package'),false);
});
test('native membership revoked after preflight returns 403 and rolls back before publish',async()=>{
  const f=await nativeBrandingFixture();f.changeBeforeWrite(f.revoke);
  assert.equal((await f.post()).status,403);assert.equal(f.pool.snapshot().packages.length,1);
  assert.ok(f.pool.trace.some(row=>row.tag==='ROLLBACK'));assert.equal(f.pool.trace.some(row=>row.tag==='publish-package'),false);
});
test('native package publish failure rolls back and retry preserves the original frozen envelope',async()=>{
  const f=await nativeBrandingFixture();assert.equal((await f.save()).status,200);const token=(await(await f.review()).json()).reviewToken;
  const before=f.pool.snapshot();f.changeBeforeWrite(()=>{f.pool.base.commitRollback=true;});
  const failed=await f.publish(token);assert.equal(failed.status,503);assert.deepEqual(f.pool.snapshot(),before);assert.ok(f.pool.trace.some(row=>row.tag==='publish-package'),'failure follows actual publish, before commit');
  assert.equal((await f.publish(token)).status,200);assert.equal(f.pool.snapshot().packages.length,2);
  assert.deepEqual(JSON.parse(f.pool.snapshot().packages[1].branding)._scoutPresentation,JSON.parse(before.packages[0].branding)._scoutPresentation);
});
for(const version of [19,20])test(`native partner publication retains frozen anchors only with reader21, reader${version} makes no writes`,async()=>{
  const f=await nativeBrandingFixture({anchors:true,capabilityVersion:version});
  assert.equal((await f.get()).status,200);
  assert.equal((await f.saveRoomColor()).status,200,'room-scoped draft remains available without a runtime upgrade');
  const token=(await(await f.review()).json()).reviewToken;
  assert.equal(f.pool.trace.some(row=>row.tag==='capabilities'),false,'reads, save and review do not negotiate publication');
  const before=f.pool.snapshot();f.pool.trace.length=0;
  assert.equal((await f.publish(token)).status,503);
  assert.deepEqual(f.pool.snapshot(),before);
  assert.deepEqual(f.pool.trace.filter(row=>row.tag==='capabilities').map(row=>row.requested),[21]);
  assert.equal(f.pool.trace.some(row=>row.sql?.startsWith('BEGIN')&&!row.sql.includes('READ ONLY')),false,'preflight precedes SQL mutation');
  assert.equal(f.pool.trace.some(row=>['publish-package','write-branding-draft','audit-write'].includes(row.tag)),false);
});
test('native reader21 publishes frozen anchors atomically, rolls back on commit failure and can retry',async()=>{
  const f=await nativeBrandingFixture({anchors:true});
  assert.equal((await f.saveRoomColor()).status,200);const token=(await(await f.review()).json()).reviewToken;
  const before=f.pool.snapshot();f.changeBeforeWrite(()=>{f.pool.base.commitRollback=true;});
  assert.equal((await f.publish(token)).status,503);assert.deepEqual(f.pool.snapshot(),before);
  assert.ok(f.pool.trace.some(row=>row.tag==='publish-package'),'failure followed actual publication');
  assert.equal((await f.publish(token)).status,200);
  const after=f.pool.snapshot();assert.equal(after.packages.length,2);assert.equal(after.drafts.at(-1).action,'draft.publish');
  assert.deepEqual(JSON.parse(after.packages[1].branding)._scoutPresentation,JSON.parse(before.packages[0].branding)._scoutPresentation);
  assert.deepEqual(f.pool.trace.filter(row=>row.tag==='capabilities').map(row=>row.requested),[21,21]);
});
test('native locked package cannot acquire anchors beyond its preflight coverage',async()=>{
  const f=await nativeBrandingFixture({tableGeometry:true,capabilityVersion:19});
  assert.equal((await f.save()).status,200);const token=(await(await f.review()).json()).reviewToken;
  f.changeBeforeWrite(f.addLockedAnchors);f.pool.trace.length=0;
  assert.equal((await f.publish(token)).status,503);
  assert.equal(f.pool.snapshot().packages.length,1);assert.equal(f.pool.snapshot().drafts.length,1);
  assert.equal(f.pool.trace.filter(row=>row.tag==='capabilities').length,1,'no retry HTTP under lock');
  assert.equal(f.pool.trace.some(row=>['publish-package','write-branding-draft','audit-write'].includes(row.tag)),false);
  assert.ok(f.pool.trace.some(row=>row.tag==='ROLLBACK'));
});
test('native anchored publication preserves package CAS and ignores other operators frozen anchors',async()=>{
  const anchored=await nativeBrandingFixture({anchors:true});
  assert.equal((await anchored.save()).status,200);const token=(await(await anchored.review()).json()).reviewToken;
  anchored.changeBeforeWrite(anchored.changePackageRevision);anchored.pool.trace.length=0;
  assert.equal((await anchored.publish(token)).status,409);
  assert.equal(anchored.pool.trace.some(row=>['publish-package','write-branding-draft','audit-write'].includes(row.tag)),false);
  const plain=await nativeBrandingFixture({capabilityVersion:19,unrelatedAnchors:true});
  assert.equal((await plain.post()).status,200);
  assert.deepEqual(plain.pool.trace.filter(row=>row.tag==='capabilities').map(row=>row.requested),[3]);
  assert.equal(plain.pool.snapshot().packages.filter(row=>row.operator_id==='other-operator').length,1);
});

// Spelbordslistan styrs av tables.read, som i snapshoten (partner-data.mjs):
// utseendet (presentations.read) bär då bara bolagets val, inga spelbord.
import {STANDARD_OPERATOR_ROLES} from '../../lib/operator-admin-api.mjs';
const roomFree=(body,label)=>{
  assert.deepEqual(body.rooms,[],label);assert.deepEqual(body.roomDealerChoices,{},label);
  assert.doesNotMatch(JSON.stringify(body),/Linneas rum|room-native/,label);
};
const nativeRoom={id:'room-native',label:'Linneas rum',presentationLaneId:'linnea-published',game:'blackjack'};
test('branding without tables.read carries no tables, and the standard roles keep theirs',async()=>{
  const reader=await nativeBrandingFixture({permissions:['overview.read','presentations.read']});
  const read=await reader.get();assert.equal(read.status,200);
  const body=await read.json();roomFree(body,'presentations.read only');
  assert.equal(body.canConfigure,false);assert.equal(body.presentation.lanes[0].id,'linnea-published');
  assert.deepEqual(body.dealerChoices,{'linnea-published':['linnea']},'the company choices stay');
  for(const standard of STANDARD_OPERATOR_ROLES){
    const f=await nativeBrandingFixture({permissions:[...standard.permissions]});
    const response=await f.get();assert.equal(response.status,200,standard.id);
    const view=await response.json();
    assert.deepEqual(view.rooms,[nativeRoom],standard.id);assert.deepEqual(view.roomDealerChoices,{'room-native':['linnea']},standard.id);
    assert.equal(view.canConfigure,standard.permissions.includes('presentations.configure'),standard.id);
  }
});
test('a package with its own rooms and two tables reads and saves the partner appearance per table (no 503)',async()=>{
  const f=await nativeBrandingFixture({packageRooms:true,tableGeometry:true});
  const read=await f.get();assert.equal(read.status,200);
  const view=await read.json();
  assert.deepEqual(view.rooms.map(room=>room.id),['room-native','room-two']);
  assert.deepEqual(view.roomDealerChoices,{'room-native':['linnea'],'room-two':['linnea']});
  assert.equal((await f.saveRoomColor()).status,200);
});
test('branding writes without tables.read return no tables, also when tables.read is lost inside the transaction',async()=>{
  const writer=await nativeBrandingFixture({permissions:['overview.read','presentations.read','presentations.configure']});
  const saved=await writer.save();assert.equal(saved.status,200);roomFree(await saved.json(),'save-draft');
  const reviewed=await writer.review();assert.equal(reviewed.status,200);
  const review=await reviewed.json();
  assert.deepEqual(review.affectedRooms,[]);assert.ok(review.changes.length);assert.ok(review.changes.every(row=>row.roomId===null));
  assert.doesNotMatch(JSON.stringify(review),/room-native|Linneas rum/);
  const published=await writer.publish(review.reviewToken);assert.equal(published.status,200);
  const receipt=await published.json();roomFree(receipt,'publish');assert.equal(receipt.packageRevision,2);
  // Samma steg med tables.read (redaktören) visar spelbordet och dess påverkan.
  const editor=await nativeBrandingFixture();
  assert.deepEqual((await(await editor.save()).json()).rooms,[nativeRoom]);
  const full=await(await editor.review()).json();
  assert.deepEqual(full.affectedRooms,['room-native']);assert.ok(full.changes.some(row=>row.roomId==='room-native'));
  // tables.read tas bort mellan förkontrollen och transaktionen: svaret följer rollen i transaktionen.
  const narrowed=await nativeBrandingFixture();
  narrowed.changeBeforeWrite(()=>narrowed.setPermissions(['overview.read','presentations.read','presentations.configure']));
  const late=await narrowed.save();assert.equal(late.status,200);roomFree(await late.json(),'tables.read lost in the transaction');
});
test('branding still denies company B and a caller without membership',async()=>{
  const f=await nativeBrandingFixture({permissions:['overview.read','presentations.read']});
  f.addCompany();
  const other=await f.get('demo-south');assert.equal(other.status,403);assert.deepEqual(await other.json(),{error:'Access denied'});
  assert.equal((await f.get()).status,200);
  f.removeMembership();
  const none=await f.get();assert.equal(none.status,403);assert.deepEqual(await none.json(),{error:'Access denied'});
  for(const standard of STANDARD_OPERATOR_ROLES){
    const g=await nativeBrandingFixture({permissions:[...standard.permissions]});g.addCompany();
    assert.equal((await g.get('demo-south')).status,403,standard.id);
  }
});
// Ett utkast som bara ändrar spelbordsval: utan tables.read döljs raderna i
// granskningen men räknas (hiddenTableChanges), och tablesHidden säger att en
// tom affectedRooms betyder dolda spelbord. Spelbordens id i
// branding.roomOverrides hör till utseendet och syns avsiktligt utan tables.read.
test('review without tables.read counts hidden table changes, flags hidden tables and can publish them',async()=>{
  const roomOnly={roomOverrides:{'room-native':{color:'#334455'}}};
  const saveRoomOnly=f=>f.command({action:'save-draft',expectedDraftRevision:0,expectedPackageRevision:1,branding:roomOnly});
  const editor=await nativeBrandingFixture({anchors:true});
  assert.equal((await saveRoomOnly(editor)).status,200);
  const full=await(await editor.review()).json();
  assert.ok(full.changes.length);assert.ok(full.changes.every(row=>row.roomId==='room-native'));
  assert.deepEqual(full.affectedRooms,['room-native']);
  assert.equal(Object.hasOwn(full,'hiddenTableChanges'),false);assert.equal(Object.hasOwn(full,'tablesHidden'),false);
  const writer=await nativeBrandingFixture({anchors:true,permissions:['overview.read','presentations.read','presentations.configure']});
  assert.equal((await saveRoomOnly(writer)).status,200);
  const reviewed=await writer.review();assert.equal(reviewed.status,200);
  const review=await reviewed.json();
  assert.deepEqual(review.changes,[]);assert.equal(review.hiddenTableChanges,full.changes.length);
  assert.equal(review.tablesHidden,true);assert.deepEqual(review.affectedRooms,[]);
  assert.doesNotMatch(JSON.stringify({changes:review.changes,affectedRooms:review.affectedRooms}),/room-native/);
  const published=await writer.publish(review.reviewToken);assert.equal(published.status,200);
  assert.equal((await published.json()).packageRevision,2);
  // Fixturen HAR nu roomOverrides: spelbordslistan och dealervalen per spelbord
  // är tomma och namnet syns inte, men id:t i roomOverrides syns (avsiktligt).
  const read=await(await writer.get()).json();
  assert.deepEqual(read.rooms,[]);assert.deepEqual(read.roomDealerChoices,{});
  assert.deepEqual(read.branding.roomOverrides,roomOnly.roomOverrides);
  assert.doesNotMatch(JSON.stringify(read),/Linneas rum/);
});
