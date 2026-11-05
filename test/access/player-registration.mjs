import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { playerAuth, registrationNetwork, REGISTRATION_LIMITS } from '../../services/game/storage/async-player-auth.mjs';
import { createPgliteStore } from '../fixtures/pglite-pool.mjs';
import { platformBackendHeaders } from '../../packages/navigation/server/platform-routing.mjs';
import { readVercelIngressConfig, vercelIngressRequest } from '../../ops/cloud/vercel-ingress.mjs';
import { proxyHeaders } from '../../ops/cloud/gateway.mjs';

// Self-registration on the player's sign-in page (Jakob 2026-11-05): the real auth module on
// PostgreSQL (PGlite with the product schema), the real entry module with a minimal DOM, and the
// signed transport that carries Vercel's client address to the registration budget.
const password = 'Synthetic-Player-Password';
const playerFactory = db => async ({ name }) => {
  // The product schema's own defaults give the demo wallet, as the engine's player does.
  const id = randomUUID();
  await db.prepare('INSERT INTO players (id,name,created_at) VALUES (?,?,?)').run(id, name, new Date(0).toISOString());
  return { id };
};

async function site(options = {}, createPlayer) {
  const store = await createPgliteStore(), db = store.db;
  const auth = playerAuth(db, createPlayer?.(db) ?? playerFactory(db), options.identity ?? null, { playerAccounts: true, ...options });
  const server = createServer(async (req, res) => {
    if (await auth.handle(req, res)) return;
    const session = await auth.session(req);
    res.writeHead(session ? 200 : 401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(session));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, headers = {}) => fetch(base + path, { method: 'POST',
    headers: { 'content-type': 'application/json', origin: base, ...headers }, body: JSON.stringify(body) });
  const register = (username, headers, secret = password) => post('/api/auth/player/register', { username, password: secret }, headers);
  const count = async table => Number((await db.prepare(`SELECT count(*) AS n FROM ${table}`).get()).n);
  return { db, base, post, register, count, close: async () => { await new Promise(resolve => server.close(resolve)); await store.close(); } };
}

test('registration gives a signed-in player with the demo wallet and refuses duplicates and weak details', async () => {
  const identity = { candidates: login => login === 'operator' ? [{ id: 1 }] : [], find: () => null, stamp: () => null,
    authenticate: () => { throw Error('Player registration must not authenticate staff'); } };
  const app = await site({ identity });
  try {
    const created = await app.register(' Ny.Spelare ');
    assert.equal(created.status, 200); assert.deepEqual(await created.json(), { ok: true });
    const cookie = created.headers.get('set-cookie');
    assert.match(cookie, /^player_session=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict/);
    const session = await (await fetch(app.base, { headers: { cookie: cookie.split(';')[0] } })).json();
    const player = await app.db.prepare('SELECT name,currency,balance,status FROM players WHERE id=?').get(session.playerId);
    assert.deepEqual({ ...player, balance: Number(player.balance) }, { name: 'ny.spelare', currency: 'USD', balance: 1000, status: 'active' });
    assert.equal((await app.db.prepare('SELECT email FROM player_accounts').get()).email, 'username:ny.spelare');

    // The same name in any case, and a staff login name, are unavailable; nothing new is stored.
    for (const username of ['NY.SPELARE', 'operator']) {
      const refused = await app.register(username);
      assert.equal(refused.status, 400, username);
      assert.deepEqual(await refused.json(), { error: 'Account unavailable. Try signing in.', code: 'account_unavailable' });
    }
    for (const [username, secret, field] of [['ny2', 'x'.repeat(11), 'password'], ['ny2', 'x'.repeat(129), 'password'], ['ny2', 12, 'password'],
      ['ab', password, 'username'], ['-ny', password, 'username'], ['åsa', password, 'username'], ['n'.repeat(33), password, 'username']]) {
      const refused = await app.register(username, {}, secret);
      assert.equal(refused.status, 400, username);
      const body = await refused.json();
      assert.equal(body.code, 'invalid_account_details'); assert.equal(body.field, field, `${username} ${secret}`);
    }
    assert.equal(await app.count('players'), 1); assert.equal(await app.count('player_accounts'), 1);
    // The new account signs in like any player account.
    assert.equal((await app.post('/api/auth/player/login', { username: 'ny.spelare', password })).status, 200);
  } finally { await app.close(); }
});

test('a registration that loses a concurrent race on the name is answered as unavailable, without database text', async () => {
  // The rival commits between the availability read and this insert; the primary key decides.
  const app = await site({}, db => async ({ name }) => {
    const rival = randomUUID(), id = randomUUID();
    for (const player of [rival, id]) await db.prepare('INSERT INTO players (id,name,created_at) VALUES (?,?,?)').run(player, name, new Date(0).toISOString());
    await db.prepare('INSERT INTO player_accounts VALUES (?,?,?,?)').run(`username:${name}`, rival, 'salt', 'a'.repeat(128));
    return { id };
  });
  try {
    const refused = await app.register('racer');
    assert.equal(refused.status, 400);
    assert.deepEqual(await refused.json(), { error: 'Account unavailable. Try signing in.', code: 'account_unavailable' });
    assert.equal(refused.headers.get('set-cookie'), null);
    assert.equal(await app.count('player_accounts'), 0, 'the losing transaction is rolled back');
  } finally { await app.close(); }
});

test('each client network has an hourly registration budget that never blocks sign-in or another network', async () => {
  let clock = Date.UTC(2026, 10, 5, 8);
  const app = await site({ clientAddress: req => req.headers['x-test-client'], now: () => clock });
  const from = address => address === undefined ? {} : { 'x-test-client': address };
  try {
    for (let index = 0; index < REGISTRATION_LIMITS.created; index++) {
      assert.equal((await app.register(`office-${index}`, from('203.0.113.10'))).status, 200, `office-${index}`);
    }
    clock += 60_000;
    const limited = await app.register('office-extra', from('203.0.113.10'));
    assert.equal(limited.status, 429);
    assert.deepEqual(await limited.json(), { error: 'Too many new accounts from this network. Try again later.', code: 'registration_limited' });
    assert.equal(limited.headers.get('retry-after'), String((REGISTRATION_LIMITS.windowMs - 60_000) / 1000));
    assert.equal(await app.count('player_accounts'), REGISTRATION_LIMITS.created);
    // Players on the limited network still sign in; another network still registers.
    assert.equal((await app.post('/api/auth/player/login', { username: 'office-3', password }, from('203.0.113.10'))).status, 200);
    assert.equal((await app.register('home-1', from('198.51.100.20'))).status, 200);

    // One IPv6 /64 is one network, whichever host addresses it uses.
    for (let index = 0; index < REGISTRATION_LIMITS.created; index++) {
      assert.equal((await app.register(`six-${index}`, from(`2001:db8:1:2::${(index % 3) + 1}`))).status, 200);
    }
    assert.equal((await app.register('six-extra', from('2001:db8:1:2:ffff::9'))).status, 429);
    assert.equal((await app.register('six-other', from('2001:db8:1:3::1'))).status, 200);

    // Refused requests count too, so one network cannot probe names without end.
    for (let index = 0; index < REGISTRATION_LIMITS.requests; index++) {
      assert.equal((await app.register('x', from('192.0.2.1'))).status, 400);
    }
    assert.equal((await app.register('probe-ok', from('192.0.2.1'))).status, 429);

    // An unknown address shares one larger budget instead of one network's.
    for (let index = 0; index <= REGISTRATION_LIMITS.created; index++) {
      assert.equal((await app.register(`unknown-${index}`, from(undefined))).status, 200, `unknown-${index}`);
    }
    // The budget is per window.
    clock += REGISTRATION_LIMITS.windowMs;
    assert.equal((await app.register('office-next-hour', from('203.0.113.10'))).status, 200);
  } finally { await app.close(); }
});

test('client networks: IPv4, IPv4-mapped IPv6 and IPv6 /64; anything else is unknown', () => {
  for (const [value, network] of [['203.0.113.7', '203.0.113.7'], ['::ffff:203.0.113.7', '203.0.113.7'], ['203.0.113.7, 10.0.0.1', '203.0.113.7'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'], ['2001:DB8:1:2::9', '2001:db8:1:2::/64'], ['2001:db8::1', '2001:db8:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'], ['64:ff9b::1.2.3.4', '64:ff9b:0:0::/64'],
    ['', null], ['1.2.3', null], ['not-an-address', null], [undefined, null], [['203.0.113.7'], null]]) {
    assert.equal(registrationNetwork(value), network, String(value));
  }
});

test('Vercel client address crosses the signed transport and gateway to the engine, and a browser cannot forge the transport', () => {
  const env = { CROUPIER_VERCEL_TRANSPORT_ORIGIN: 'https://isolated.onrender.com', CROUPIER_PUBLIC_ORIGIN: 'https://www.example.test',
    CROUPIER_VERCEL_INGRESS_SECRET: 'isolated-registration-fixture-'.repeat(3) };
  const ingress = readVercelIngressConfig(env);
  const browser = new Request(ingress.publicOrigin + '/api/auth/player/register', { method: 'POST', headers: {
    origin: ingress.publicOrigin, 'x-vercel-forwarded-for': '203.0.113.9', 'x-croupier-vercel-secret': 'browser-forged' } });
  const headers = platformBackendHeaders(browser.headers, ingress);
  headers.set('host', 'isolated.onrender.com');
  const accepted = vercelIngressRequest({ url: '/api/auth/player/register', method: 'POST', headers: Object.fromEntries(headers) }, ingress);
  assert.equal(accepted.accepted, true);
  const child = proxyHeaders(accepted.headers, accepted.headers.host);
  assert.equal(child['x-vercel-forwarded-for'], '203.0.113.9');
  assert.equal(registrationNetwork(child['x-vercel-forwarded-for']), '203.0.113.9');
  // Without the server-held secret nothing reaches the engine, whatever address it claims.
  assert.equal(vercelIngressRequest({ url: '/api/auth/player/register', method: 'POST',
    headers: { ...Object.fromEntries(headers), 'x-croupier-vercel-secret': 'browser-forged' } }, ingress).accepted, false);
});

// The real entry module with a minimal DOM: only the browser boundary is replaced.
const entryModule = new URL('../../services/game/public/blackjack-entry.mjs', import.meta.url);
const element = (props = {}) => ({ hidden: false, value: '', textContent: '', disabled: false, focused: 0, attributes: {},
  setAttribute(name, value) { this.attributes[name] = value; }, removeAttribute(name) { delete this.attributes[name]; },
  focus() { this.focused++; }, ...props });
let importCase = 0;
async function entry({ session = { authenticated: false, sharedCredentials: true, playerAccounts: true }, search = '', gamePath = '/blackjack', post }, run) {
  const original = new Map(['document', 'location', 'fetch'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const origin = 'https://www.example.test', current = new URL('/player-login' + search, origin);
  const nodes = { form: element({ hidden: true }), '#status': element(), '#submit': element(), '#password': element(), '#username': element(),
    '#login-help': element(), '#legacy-admin': element({ hidden: true }), '#register-form': element({ hidden: true }),
    '#register-entry': element({ hidden: true }), '#register-username': element(), '#register-password': element(),
    '#register-confirm': element(), '#register-error': element(), '#register-submit': element(), '#show-register': element(), '#show-login': element() };
  const requests = [], navigations = [];
  try {
    globalThis.document = { documentElement: { dataset: gamePath ? { gamePath } : {} }, querySelector: selector => nodes[selector] };
    globalThis.location = { href: current.href, origin, search: current.search, assign: value => navigations.push(value), replace: value => navigations.push(value) };
    globalThis.fetch = async (url, init) => {
      requests.push([url, init]);
      return url === '/api/auth/session' ? Response.json(session) : (post ? post(url, init) : Response.json({ ok: true }));
    };
    const source = (await readFile(entryModule, 'utf8')).replace(/\bfrom\s*(['"])(\.[^'"]+)\1/g,
      (_, quote, specifier) => 'from ' + JSON.stringify(new URL(specifier, entryModule).href));
    await import('data:text/javascript;base64,' + Buffer.from(source + '\n// registration case ' + (++importCase)).toString('base64'));
    await run({ nodes, requests, navigations, writes: () => requests.filter(([, init]) => init?.method === 'POST') });
  } finally {
    for (const [key, descriptor] of original) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  }
}
const fill = (nodes, username, secret, confirm = secret) => {
  nodes['#register-username'].value = username; nodes['#register-password'].value = secret; nodes['#register-confirm'].value = confirm;
};

test('sign-in page offers registration only where the engine accepts it and switches views with focus', async () => {
  await entry({ session: { authenticated: false, sharedCredentials: true } }, async ({ nodes }) => {
    assert.equal(nodes.form.hidden, false); assert.equal(nodes['#register-entry'].hidden, true);
  });
  await entry({}, async ({ nodes }) => {
    assert.equal(nodes['#register-entry'].hidden, false); assert.equal(nodes['#register-form'].hidden, true);
    nodes['#show-register'].onclick();
    assert.equal(nodes.form.hidden, true); assert.equal(nodes['#register-form'].hidden, false); assert.equal(nodes['#register-entry'].hidden, true);
    assert.equal(nodes['#register-username'].focused, 1);
    nodes['#show-login'].onclick();
    assert.equal(nodes.form.hidden, false); assert.equal(nodes['#register-form'].hidden, true); assert.equal(nodes['#username'].focused, 1);
  });
  await entry({ session: { authenticated: true, sharedCredentials: true, playerAccounts: true }, search: '?operator=north&table=room-one' }, async ({ nodes, navigations }) => {
    assert.deepEqual(navigations, ['/game?table=room-one&operator=north']); assert.equal(nodes['#register-entry'].hidden, true);
  });
});

test('registration checks the server rules before sending and explains each problem in Swedish', async () => {
  await entry({}, async ({ nodes, writes }) => {
    nodes['#show-register'].onclick();
    for (const [username, secret, confirm, field, text] of [
      ['ab', password, password, 'username', /3–32 tecken/], ['Anna!', password, password, 'username', /a–z, 0–9/],
      ['anna', 'kort', 'kort', 'password', /12–128 tecken/], ['anna', password, password + 'x', 'confirm', /inte likadana/]]) {
      fill(nodes, username, secret, confirm);
      await nodes['#register-form'].onsubmit({ preventDefault() {} });
      assert.match(nodes['#register-error'].textContent, text);
      const input = { username: '#register-username', password: '#register-password', confirm: '#register-confirm' }[field];
      assert.equal(nodes[input].attributes['aria-invalid'], 'true', field);
      assert.ok(nodes[input].focused > 0, field);
    }
    assert.equal(writes().length, 0, 'invalid details are never sent');
  });
});

test('a created account signs in and returns to the table the player came from; passwords leave the form first', async () => {
  let release; const waiting = new Promise(resolve => { release = resolve; });
  const search = '?operator=north&table=room-one&dealer=nora&launch=a.b.c&returnTo=https://evil.invalid/steal';
  await entry({ search, post: async () => { await waiting; return Response.json({ ok: true }); } }, async ({ nodes, writes, navigations }) => {
    nodes['#show-register'].onclick();
    fill(nodes, '  Ny.Spelare ', password);
    const first = nodes['#register-form'].onsubmit({ preventDefault() {} });
    await nodes['#register-form'].onsubmit({ preventDefault() {} });
    assert.equal(writes().length, 1, 'a pending registration is not repeated');
    assert.equal(nodes['#register-password'].value, ''); assert.equal(nodes['#register-confirm'].value, '');
    assert.equal(nodes['#register-submit'].disabled, true);
    const [url, init] = writes()[0];
    assert.equal(url, '/api/auth/player/register');
    assert.deepEqual(JSON.parse(init.body), { username: 'ny.spelare', password });
    assert.equal(init.credentials, 'same-origin'); assert.equal(init.cache, 'no-store'); assert.equal(init.redirect, 'error');
    release(); await first;
    assert.deepEqual(navigations, ['/game?dealer=nora&table=room-one&operator=north']);
    assert.match(nodes['#status'].textContent, /Kontot är skapat/);
  });
  const room = '/game?game=roulette&operator=north&table=room-one';
  await entry({ search: '?returnTo=' + encodeURIComponent(room) }, async ({ nodes, navigations }) => {
    nodes['#show-register'].onclick(); fill(nodes, 'rulett', password);
    await nodes['#register-form'].onsubmit({ preventDefault() {} });
    assert.deepEqual(navigations, [room]);
  });
});

test('refused registrations stay on the page with plain Swedish text and never show server text', async () => {
  for (const [response, text, field] of [
    [() => Response.json({ error: 'PRIVATE SERVER TEXT', code: 'account_unavailable' }, { status: 400 }), /upptaget/, '#register-username'],
    [() => Response.json({ error: 'PRIVATE SERVER TEXT', code: 'invalid_account_details', field: 'password' }, { status: 400 }), /12–128 tecken/, '#register-password'],
    [() => Response.json({ error: 'PRIVATE SERVER TEXT', code: 'registration_limited' }, { status: 429, headers: { 'Retry-After': '1750' } }), /om cirka 30 min/, null],
    [() => Response.json({ error: 'PRIVATE SERVER TEXT' }, { status: 429 }), /Försök igen senare/, null],
    [() => Response.json({ error: 'PRIVATE SERVER TEXT' }, { status: 403 }), /går inte att skapa spelarkonton/, null],
    [() => new Response('PRIVATE SERVER TEXT', { status: 503 }), /kunde inte skapas/, null],
    [() => { throw Error('PRIVATE NETWORK TEXT'); }, /kunde inte skapas/, null],
    [() => Response.json({ ok: 'PRIVATE' }), /kunde inte skapas/, null],
  ]) await entry({ post: response }, async ({ nodes, navigations, writes }) => {
    nodes['#show-register'].onclick(); fill(nodes, 'anna', password);
    await nodes['#register-form'].onsubmit({ preventDefault() {} });
    assert.equal(writes().length, 1); assert.deepEqual(navigations, []);
    assert.match(nodes['#register-error'].textContent, text);
    assert.doesNotMatch(nodes['#register-error'].textContent + nodes['#status'].textContent, /PRIVATE|Synthetic/);
    if (field) assert.equal(nodes[field].attributes['aria-invalid'], 'true');
    assert.equal(nodes['#register-submit'].disabled, false);
  });
});
