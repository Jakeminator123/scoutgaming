import assert from 'node:assert/strict';
import test from 'node:test';
import { createKeyCredit, createKeyRotation, createNewKey, creditProblem, integrationKeys, integrationPermissions, ipList, IPS_PROBLEM, newKeyView, rotateSecret,
  walletAddress, WALLET_PROBLEM } from '../../components/admin/integration-keys.mjs';

// Integration del 2: Rotera hemlighet, egen plånbok och IP-lista för en ny nyckel, Fyll på för ett valfritt spelar-id.
// Värdena byggs i provet: inga bokstavliga nycklar eller hemligheter i källan.
const ORIGIN = 'https://spel.example.test';
const KEY = ['ck', 'live', 'k'.repeat(24)].join('_'), SECRET = ['cs', 's'.repeat(43)].join('_'), NEW_SECRET = ['cs', 'n'.repeat(43)].join('_');
const ALL = ['POST apikeys/create', 'POST apikeys/revoke', 'POST apikeys/rotate', 'POST apikeys/launch', 'POST apikeys/credit'];
const allowed = (actions = ALL) => integrationPermissions({ availableActions: actions, gameOrigin: ORIGIN });
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const companies = [{ id: 'bolag-1', name: 'Jakobsspel' }];
const throwing = () => { throw new TypeError('nätet föll'); };

function server({ create, rotate, credit } = {}) {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = String(input), body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, body });
    const pick = (value, fallback) => typeof value === 'function' ? value(body) : value ?? fallback;
    if (url === '/admin-app/api/admin/apikeys/create') return pick(create, reply(200, { ok: true, key: { id: 'nyckel-1', name: body.name, key: KEY, secret: SECRET, scopes: body.scopes } }));
    if (url === '/admin-app/api/admin/apikeys/rotate') return pick(rotate, reply(200, { ok: true, id: body.id, secret: NEW_SECRET, note: 'x' }));
    if (url === '/admin-app/api/admin/apikeys/credit') return pick(credit, reply(200, { ok: true, playerId: body.playerId, balance: 40 + body.amount, currency: 'EUR' }));
    throw Error('oväntat anrop ' + url);
  };
  return { fetchImpl, calls, writes: () => calls.map(call => call.url.split('/admin/')[1]) };
}
const activeKey = { id: 'k-2', revoked: false, credit: true };

test('listan säger egen plånbok som ja eller nej, aldrig adressen, och nyckeln får varken spellänk eller påfyllning', () => {
  const list = integrationKeys({ operatorBinding: 'ready', operators: [], keys: [
    { id: 'k-1', name: 'Egen', scopes: ['launch', 'wallet'], wallet_configured: true, wallet_url: 'https://plan.example.test/w' },
    { id: 'k-2', name: 'Vår', scopes: ['launch', 'wallet'], wallet_configured: false },
  ] });
  assert.deepEqual(list.keys.map(key => [key.name, key.ownWallet, key.launch, key.credit]), [['Egen', true, false, false], ['Vår', false, true, true]]);
  assert.doesNotMatch(JSON.stringify(list), /plan\.example/);
  assert.equal(allowed().canRotate, true);
  assert.equal(allowed(ALL.filter(action => action !== 'POST apikeys/rotate')).canRotate, false);
});

test('plånbokens adress och IP-listan följer serverns regler', () => {
  assert.equal(walletAddress(''), null);
  assert.equal(walletAddress('  '), null);
  assert.equal(walletAddress(' https://plan.example.com/wallet '), 'https://plan.example.com/wallet');
  for (const bad of ['http://plan.example.com', 'https://plan.example.com:8443/w', 'https://a:b@plan.example.com', 'https://plan.example.com/#x', 'https://localhost/w',
    'https://plan.internal/w', 'https://10.0.0.1/w', 'https://192.168.1.1/w', 'https://[::1]/w', 'https://intranet/w', 'inte en adress', `https://${'a'.repeat(2050)}.com`]) {
    assert.equal(walletAddress(bad), undefined, bad);
  }
  assert.equal(walletAddress('https://8.8.8.8/w'), 'https://8.8.8.8/w', 'en allmän IP-adress går');
  assert.equal(ipList(''), null);
  assert.equal(ipList(' 1.2.3.4 , 2001:db8::1 '), '1.2.3.4,2001:db8::1');
  for (const bad of ['1.2.3.4,1.2.3.4', '1.2.3', '256.1.1.1', '01.2.3.4', 'a.b.c.d', '1.2.3.4,', Array.from({ length: 51 }, (_, i) => `10.0.0.${i}`).join(',')]) {
    assert.equal(ipList(bad), undefined, bad);
  }
});

test('Ny nyckel skickar plånbok och IP-lista bara när de är ifyllda, och spärrar Skapa när de inte godtas', async () => {
  const { fetchImpl, calls } = server();
  const flow = createNewKey({ companies, permissions: allowed(), fetchImpl });
  flow.open();
  flow.change({ wallet: 'http://plan.example.com' });
  assert.deepEqual([newKeyView(flow.getState()).canStart, newKeyView(flow.getState()).missing], [false, WALLET_PROBLEM]);
  flow.change({ wallet: 'https://plan.example.com/w', ips: '1.2.3.4,1.2.3.4' });
  assert.deepEqual([newKeyView(flow.getState()).canStart, newKeyView(flow.getState()).missing], [false, IPS_PROBLEM]);
  flow.change({ ips: '1.2.3.4, 5.6.7.8' });
  await flow.start();
  assert.deepEqual(calls[0].body.walletUrl, 'https://plan.example.com/w');
  assert.deepEqual(calls[0].body.ipAllow, '1.2.3.4,5.6.7.8');
  flow.close();
  assert.deepEqual([flow.getState().choice.wallet, flow.getState().choice.ips, flow.getState().result], ['', '', null], 'fälten töms när dialogen stängs');
  flow.open();
  await flow.start();
  assert.equal('walletUrl' in calls[1].body || 'ipAllow' in calls[1].body, false, 'tomma fält skickas inte');
});

test('Rotera hemlighet: ett tryck byter en gång, den nya visas en gång och töms när dialogen stängs', async () => {
  let release;
  const { fetchImpl, calls, writes } = server({ rotate: body => new Promise(resolve => { release = () => resolve(reply(200, { ok: true, id: body.id, secret: NEW_SECRET })); }) });
  const flow = createKeyRotation({ key: activeKey, permissions: allowed(), fetchImpl });
  await flow.start();
  assert.equal(calls.length, 0, 'inget skickas innan dialogen är öppen och bekräftad');
  flow.open();
  const first = flow.start(), second = flow.start();
  await Promise.resolve();
  assert.equal(flow.close(), false, 'dialogen stängs inte mitt i skrivningen');
  release(); await Promise.all([first, second]);
  assert.deepEqual(writes(), ['apikeys/rotate'], 'dubbeltrycket skickar en gång');
  assert.deepEqual(calls[0].body, { id: 'k-2' });
  assert.equal(flow.getState().secret, NEW_SECRET);
  assert.equal(flow.canStart(), false);
  await flow.start();
  assert.equal(calls.length, 1, 'en visad hemlighet roteras inte igen i samma dialog');
  assert.equal(flow.close(), true);
  assert.equal(flow.getState().secret, '');
});

test('Rotera hemlighet: ett osäkert svar säger att hemligheten kan ha bytts och spärrar ett nytt försök', async () => {
  for (const rotate of [throwing, reply(502, { error: 'x' }), reply(200, { ok: false }), reply(200, { ok: true, id: 'annan', secret: NEW_SECRET })]) {
    const { fetchImpl, calls } = server({ rotate: typeof rotate === 'function' ? rotate : () => rotate.clone() });
    const flow = createKeyRotation({ key: activeKey, permissions: allowed(), fetchImpl });
    flow.open(); await flow.start(); await flow.start();
    assert.equal(calls.length, 1);
    assert.equal(flow.getState().unsure, true);
    assert.match(flow.getState().error, /kan ha bytts.*roteras igen/);
    assert.equal(flow.getState().secret, '');
    flow.close(); flow.open();
    assert.equal(flow.canStart(), true, 'en ny dialog får rotera igen');
  }
  const hidden = await rotateSecret(server({ rotate: reply(200, { ok: true, id: 'k-2', secret: 'kort' }) }).fetchImpl, 'k-2');
  assert.deepEqual([hidden.ok, hidden.unsure], [false, true]);
  assert.match(hidden.message, /byttes, men den nya kunde inte visas.*rotera igen/);
  assert.doesNotMatch(hidden.message, /kort/, 'serverns värde står aldrig i beskedet');
  const refusedReply = await rotateSecret(server({ rotate: reply(404, { error: NEW_SECRET }) }).fetchImpl, 'k-2');
  assert.deepEqual(refusedReply, { ok: false, unsure: false, message: 'Nyckeln finns inte längre. Ladda om sidan.' });
});

test('Rotera hemlighet kräver rätten och en aktiv nyckel', async () => {
  const { fetchImpl, calls } = server();
  for (const [key, permissions] of [[activeKey, allowed(['POST apikeys/revoke'])], [{ ...activeKey, revoked: true }, allowed()]]) {
    const flow = createKeyRotation({ key, permissions, fetchImpl });
    flow.open(); await flow.start();
  }
  assert.equal(calls.length, 0);
});

test('Rotera hemlighet: sidan lämnas mitt i, och hemligheten visas aldrig', async () => {
  let release;
  const { fetchImpl } = server({ rotate: body => new Promise(resolve => { release = () => resolve(reply(200, { ok: true, id: body.id, secret: NEW_SECRET })); }) });
  const flow = createKeyRotation({ key: activeKey, permissions: allowed(), fetchImpl });
  flow.open();
  const running = flow.start();
  await Promise.resolve();
  flow.forget(); release(); await running;
  assert.deepEqual([flow.getState().open, flow.getState().secret, flow.getState().busy], [false, '', false]);
});

test('Fyll på för ett valfritt spelar-id: ett tryck, samma villkor som gamla Admin', async () => {
  let release;
  const { fetchImpl, calls, writes } = server({ credit: body => new Promise(resolve => { release = () => resolve(reply(200, { ok: true, playerId: body.playerId, balance: 75, currency: 'EUR' })); }) });
  const flow = createKeyCredit({ key: activeKey, permissions: allowed(), fetchImpl });
  flow.open();
  await flow.start();
  assert.match(flow.getState().error, /spelarens id/);
  assert.equal(calls.length, 0);
  flow.change({ playerId: '  bolagets-spelare-7 ', amount: '75,5' });
  assert.equal(creditProblem(flow.getState().form), '');
  const first = flow.start(), second = flow.start();
  await Promise.resolve();
  assert.equal(flow.close(), false, 'dialogen stängs inte mitt i skrivningen');
  release(); await Promise.all([first, second]);
  assert.deepEqual(writes(), ['apikeys/credit']);
  assert.deepEqual(calls[0].body, { id: 'k-2', playerId: 'bolagets-spelare-7', amount: 75.5 });
  assert.match(flow.getState().credited, /bolagets-spelare-7 är påfyllt\. Nytt saldo: 75 EUR/);
  await flow.start();
  assert.equal(calls.length, 1, 'en lyckad påfyllning skickas inte igen i samma dialog');
  flow.close(); flow.open();
  assert.deepEqual(flow.getState().form, { playerId: '', amount: '100' });
  for (const amount of ['0', '100001', '1.234', '']) assert.notEqual(creditProblem({ playerId: 'p', amount }), '', amount);
});

test('Fyll på: ett osäkert svar spärrar ett nytt försök, ett nej går att rätta', async () => {
  for (const credit of [throwing, reply(500, { error: 'x' }), reply(200, { ok: false })]) {
    const { fetchImpl, calls } = server({ credit: typeof credit === 'function' ? credit : () => credit.clone() });
    const flow = createKeyCredit({ key: activeKey, permissions: allowed(), fetchImpl });
    flow.open(); flow.change({ playerId: 'p-1' }); await flow.start();
    flow.change({ playerId: 'p-2' }); await flow.start();
    assert.equal(calls.length, 1);
    assert.equal(flow.getState().unsure, true);
    assert.match(flow.getState().error, /kan ha gått igenom/);
    assert.equal(flow.getState().form.playerId, 'p-1', 'fälten låses');
  }
  const { fetchImpl, calls } = server({ credit: reply(403, { error: 'x' }) });
  const flow = createKeyCredit({ key: activeKey, permissions: allowed(), fetchImpl });
  flow.open(); flow.change({ playerId: 'p-1' }); await flow.start();
  assert.equal(flow.getState().error, 'Du saknar behörighet för det här.');
  assert.equal(flow.canStart(), true);
  const blocked = server();
  for (const [key, permissions] of [[{ ...activeKey, credit: false }, allowed()], [activeKey, allowed(['POST apikeys/rotate'])]]) {
    const other = createKeyCredit({ key, permissions, fetchImpl: blocked.fetchImpl });
    other.open(); other.change({ playerId: 'p-1' }); await other.start();
  }
  assert.equal(blocked.calls.length, 0, 'egen plånbok, ingen Saldo-rätt eller ingen behörighet: inget skickas');
  assert.equal(calls.length, 1);
});
