import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createHinder, createKeyLaunch, createNewKey, DEFAULT_RIGHTS, integrationKeys, integrationPermissions, launchReceipt, newKeyView } from '../../components/admin/integration-keys.mjs';

// Värdena byggs i provet: inga bokstavliga nycklar, hemligheter eller länkpolletter i källan.
const ORIGIN = 'https://spel.example.test', TOKEN = ['aa', 'bb', 'cc'].join('.');
const KEY = ['ck', 'live', 'k'.repeat(24)].join('_'), SECRET = ['cs', 's'.repeat(43)].join('_');
const ALL = ['POST apikeys/create', 'POST apikeys/revoke', 'POST apikeys/launch', 'POST apikeys/credit'];
const allowed = (actions = ALL) => integrationPermissions({ availableActions: actions, gameOrigin: ORIGIN });
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const companies = [{ id: 'bolag-1', name: 'Jakobsspel' }];

/** Servern i provet: svaren per action, och varje anrop sparat. */
function server({ create, revoke, launch, credit } = {}) {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = String(input), body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method: init.method ?? 'GET', body });
    const pick = (value, fallback) => typeof value === 'function' ? value(body) : value ?? fallback;
    if (url === '/admin-app/api/admin/apikeys/create') return pick(create, reply(200, { ok: true, key: { id: 'nyckel-1', name: body.name, key: KEY, secret: SECRET, scopes: body.scopes } }));
    if (url === '/admin-app/api/admin/apikeys/revoke') return pick(revoke, reply(200, { ok: true }));
    if (url === '/admin-app/api/admin/apikeys/launch') return pick(launch, reply(200, { ok: true, url: `${ORIGIN}/game?launch=${TOKEN}&operator=jakobsspel`, playerId: 'spelare-1', balance: 1000, currency: 'EUR' }));
    if (url === '/admin-app/api/admin/apikeys/credit') return pick(credit, reply(200, { ok: true, playerId: body.playerId, balance: 1000 + body.amount, currency: 'EUR' }));
    throw Error('oväntat anrop ' + url);
  };
  return { fetchImpl, calls, writes: () => calls.map(call => call.url.split('/admin/')[1]) };
}
const throwing = () => { throw new TypeError('nätet föll'); };

test('listan visar namn, bolag, rättigheter i klartext och status, aldrig nyckel eller hemlighet', () => {
  const list = integrationKeys({ operatorBinding: 'ready',
    operators: [{ id: 'bolag-1', name: 'Jakobsspel', status: 'active' }, { id: 'bolag-2', name: 'Avstängt', status: 'suspended' }, { id: 'bolag-0', name: 'Ankan', status: 'active' }],
    keys: [
      { id: 'k-1', name: 'Gammal', scopes: ['launch'], revoked_at: '2026-11-01T10:00:00Z', created_at: '2026-10-01T10:00:00Z', operatorId: 'bolag-1' },
      { id: 'k-2', name: 'Kassan', scopes: ['wallet', 'launch', 'okänd'], wallet_configured: false, created_at: '2026-11-05T10:00:00Z', operatorId: 'bolag-2', operatorName: 'Avstängt', key: KEY, secret: SECRET, wallet_url: 'https://x.example.test' },
      { id: 'k-3', name: 'Utan', scopes: [], operatorId: null },
      { name: 'Utan id' },
    ] });
  assert.deepEqual(list.companies, [{ id: 'bolag-0', name: 'Ankan' }, { id: 'bolag-1', name: 'Jakobsspel' }], 'bara aktiva bolag, efter namn');
  assert.deepEqual(list.keys.map(key => [key.name, key.company, key.rights, key.revoked, key.launch, key.credit]), [
    ['Kassan', 'Avstängt', 'Starta spelare, Saldo', false, true, true],
    ['Utan', 'Inget bolag', 'Inga', false, false, false],
    ['Gammal', 'Jakobsspel', 'Starta spelare', true, false, false],
  ], 'aktiva först, en återkallad nyckel har inga åtgärder');
  assert.equal(list.keys[2].revokedOn, '1 nov. 2026');
  assert.doesNotMatch(JSON.stringify(list), new RegExp(`${KEY}|${SECRET}|x\\.example`), 'nyckel, hemlighet och plånbokens adress följer aldrig med');
  assert.equal(integrationKeys({ keys: 'nej' }), null);
});

test('behörigheten styr knapparna och säger varför', () => {
  const none = allowed([]);
  assert.deepEqual([none.canCreate, none.canRevoke, none.canLaunch, none.canCredit], [false, false, false, false]);
  assert.equal(createHinder({ binding: 'ready', companies }, none), 'Din inloggning får inte skapa nycklar.');
  assert.equal(none.launchHinder, 'Din inloggning får inte skapa spellänkar.');
  assert.match(integrationPermissions({ availableActions: ALL, gameOrigin: 'http://spel.example.test' }).launchHinder, /adress saknas/, 'spelets adress måste vara https');
  assert.match(createHinder({ binding: 'pending', companies }, allowed()), /databasen saknar/);
  assert.match(createHinder({ binding: 'ready', companies: [] }, allowed()), /inget aktivt bolag/);
  assert.equal(createHinder({ binding: 'ready', companies }, allowed()), '');
});

test('ett enda bolag och alla rättigheter är förvalda: ett tryck skapar nyckeln, som visas en gång', async () => {
  const { fetchImpl, calls, writes } = server();
  const flow = createNewKey({ companies, permissions: allowed(), fetchImpl });
  flow.open();
  assert.deepEqual([newKeyView(flow.getState()).canStart, flow.getState().choice.name], [true, 'Jakobsspel']);
  await flow.start();
  assert.deepEqual(calls[0].body, { operatorId: 'bolag-1', name: 'Jakobsspel', scopes: [...DEFAULT_RIGHTS] });
  assert.deepEqual({ ...flow.getState().result }, { id: 'nyckel-1', name: 'Jakobsspel', key: KEY, secret: SECRET });
  await flow.start();
  assert.deepEqual(writes(), ['apikeys/create'], 'en skapad nyckel skapas inte en gång till');
  assert.deepEqual(flow.close(), { refresh: true }, 'listan läses om');
  assert.equal(flow.getState().result, null, 'nyckel och hemlighet töms när dialogen stängs');
  assert.doesNotMatch(JSON.stringify(flow.getState()), new RegExp(`${KEY}|${SECRET}`));
});

test('flera bolag kräver ett val; namnet följer bolaget tills det skrivs om, och utan rättigheter går inget att skapa', () => {
  const flow = createNewKey({ companies: [...companies, { id: 'bolag-2', name: 'Kasino' }], permissions: allowed(), fetchImpl: throwing });
  flow.open();
  assert.deepEqual([newKeyView(flow.getState()).canStart, newKeyView(flow.getState()).missing], [false, 'Välj ett bolag.']);
  flow.change({ operatorId: 'bolag-2' });
  assert.equal(flow.getState().choice.name, 'Kasino');
  flow.change({ name: 'Kassasystem' });
  flow.change({ operatorId: 'bolag-1' });
  assert.equal(flow.getState().choice.name, 'Kassasystem');
  flow.change({ operatorId: 'påhittat' });
  assert.equal(flow.getState().choice.operatorId, 'bolag-1', 'bara listans bolag går att välja');
  for (const id of DEFAULT_RIGHTS) flow.change({ right: id, on: false });
  assert.deepEqual([newKeyView(flow.getState()).canStart, newKeyView(flow.getState()).missing], [false, 'Välj minst en rättighet.']);
  flow.change({ right: 'play', on: true });
  flow.change({ right: 'launch', on: true });
  assert.deepEqual(flow.getState().choice.rights, ['launch', 'play'], 'serverns ordning');
});

test('dialogen stängs inte mitt i en skrivning, och ett osäkert svar säger det och stoppar ett nytt försök', async () => {
  let answer;
  const { fetchImpl, writes } = server({ create: () => new Promise((resolve, reject) => { answer = reject; }) });
  const flow = createNewKey({ companies, permissions: allowed(), fetchImpl });
  flow.open();
  const pending = flow.start();
  await Promise.resolve();
  assert.equal(flow.close(), false, 'mitt i skrivningen stängs inget');
  assert.equal(flow.getState().open, true);
  answer(new TypeError('nätet föll'));
  await pending;
  const { error } = flow.getState();
  assert.equal(error.unsure, true);
  assert.match(error.message, /kan ha skapats/);
  assert.equal(newKeyView(flow.getState()).canStart, false);
  await flow.start();
  flow.change({ name: 'Annat namn' });
  assert.equal(flow.getState().error, error, 'beskedet står kvar');
  assert.deepEqual(writes(), ['apikeys/create'], 'ingen andra nyckel av misstag');
  assert.deepEqual(flow.close(), { refresh: true });
  flow.open();
  assert.equal(flow.getState().checkList, true, 'nästa gång påminns om att se efter i listan');
});

test('ett svar utan läsbar hemlighet är halvfärdigt: nyckeln går att återkalla direkt', async () => {
  const { fetchImpl, calls, writes } = server({ create: reply(200, { ok: true, key: { id: 'nyckel-9', name: 'Jakobsspel', key: 'kort', secret: SECRET } }) });
  const flow = createNewKey({ companies, permissions: allowed(), fetchImpl });
  flow.open();
  await flow.start();
  const { error } = flow.getState();
  assert.deepEqual([error.unsure, error.keyId, newKeyView(flow.getState()).orphan], [true, 'nyckel-9', true]);
  assert.doesNotMatch(error.message, new RegExp(SECRET), 'hemligheten står aldrig i ett fel');
  await flow.revokeOrphan();
  assert.deepEqual(writes(), ['apikeys/create', 'apikeys/revoke']);
  assert.deepEqual(calls[1].body, { id: 'nyckel-9' });
  assert.equal(newKeyView(flow.getState()).orphan, false);
});

test('ett tydligt nej skapar ingen nyckel och säger varför med vanliga ord', async () => {
  for (const [response, pattern, unsure] of [
    [reply(422, { error: 'Invalid data', code: 'partner_key_operator_invalid' }), /bolaget finns inte längre/, false],
    [reply(503, { error: 'Action unavailable', code: 'partner_key_operator_schema_pending' }), /Ingen nyckel skapades/, false],
    [reply(403, { error: 'Access denied' }), /behörighet/, false],
    [reply(500, { error: `läckt ${SECRET}` }), /kan ha skapats/, true],
  ]) {
    const flow = createNewKey({ companies, permissions: allowed(), fetchImpl: server({ create: response }).fetchImpl });
    flow.open();
    await flow.start();
    assert.match(flow.getState().error.message, pattern);
    assert.equal(flow.getState().error.unsure, unsure);
    assert.doesNotMatch(flow.getState().error.message, /läckt|Invalid|Action/, 'serverns text visas aldrig');
  }
});

test('spellänken prövas mot spelets adress, visas med saldot och töms när dialogen stängs', async () => {
  const { fetchImpl, calls } = server();
  const key = { id: 'k-2', launch: true, credit: true };
  const flow = createKeyLaunch({ key, permissions: allowed(), fetchImpl });
  flow.open();
  await flow.start();
  assert.deepEqual(calls[0].body, { id: 'k-2', displayName: 'Testspelare', currency: 'EUR', language: 'en' });
  assert.equal(flow.getState().result.link, `${ORIGIN}/game?launch=${TOKEN}&operator=jakobsspel`);
  assert.match(flow.getState().result.balance, /^1\s000 EUR$/u);
  assert.equal(flow.close(), true);
  assert.equal(flow.getState().result, null);
  assert.equal(launchReceipt({ ok: true, url: `https://annan.example.test/game?launch=${TOKEN}` }, ORIGIN), null, 'en annan adress ger ingen länk');
  assert.equal(launchReceipt({ ok: true, url: `${ORIGIN}/game?launch=${TOKEN}&extra=1` }, ORIGIN), null);
});

test('spellänk utan behörighet eller rätt skickar inget', async () => {
  const { fetchImpl, writes } = server();
  for (const [key, permissions] of [[{ id: 'k', launch: true, credit: false }, allowed(['POST apikeys/revoke'])], [{ id: 'k', launch: false, credit: false }, allowed()]]) {
    const flow = createKeyLaunch({ key, permissions, fetchImpl });
    flow.open();
    await flow.start();
    assert.equal(flow.getState().result, null);
  }
  assert.deepEqual(writes(), []);
});

test('fyll på gäller testspelaren från länken, och ett osäkert svar stoppar en andra påfyllning', async () => {
  const { fetchImpl, calls, writes } = server();
  const flow = createKeyLaunch({ key: { id: 'k-2', launch: true, credit: true }, permissions: allowed(), fetchImpl });
  flow.open();
  await flow.start();
  flow.setAmount('0');
  await flow.credit();
  assert.match(flow.getState().creditError, /större än 0/);
  flow.setAmount('250,50');
  await flow.credit();
  assert.deepEqual(calls[1].body, { id: 'k-2', playerId: 'spelare-1', amount: 250.5 });
  assert.match(flow.getState().credited, /Nytt saldo: 1\s250,5 EUR/u);

  const shaky = server({ credit: throwing });
  const second = createKeyLaunch({ key: { id: 'k-2', launch: true, credit: true }, permissions: allowed(), fetchImpl: shaky.fetchImpl });
  second.open();
  await second.start();
  await second.credit();
  assert.match(second.getState().creditError, /kan ha gått igenom/);
  assert.equal(second.canCredit(), false);
  await second.credit();
  assert.deepEqual(shaky.writes(), ['apikeys/launch', 'apikeys/credit'], 'ingen andra påfyllning av misstag');
  assert.deepEqual(writes(), ['apikeys/launch', 'apikeys/credit']);
});

test('en nyckel med egen plånbok kan inte fyllas på härifrån', async () => {
  const flow = createKeyLaunch({ key: { id: 'k-2', launch: true, credit: false }, permissions: allowed(), fetchImpl: server().fetchImpl });
  flow.open();
  await flow.start();
  assert.equal(flow.canCredit(), false);
});

test('sidans och dialogernas text har inga förbjudna ord, och ingenting loggas', () => {
  const files = ['components/admin/integration-keys.mjs', 'components/admin/integration-tools.tsx', 'app/admin/system/integration/page.tsx']
    .map(path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
  for (const source of files) {
    const visible = source.split('\n').filter(line => !/^\s*(\/\/|\*|\/\*\*|import )/.test(line)).join('\n');
    assert.doesNotMatch(visible, /miljö|lane|\brum\b|operatör|tilldelning|paket|version|utkast/iu);
    assert.doesNotMatch(source, /console\.|localStorage|sessionStorage|searchParams\.set/);
  }
});
