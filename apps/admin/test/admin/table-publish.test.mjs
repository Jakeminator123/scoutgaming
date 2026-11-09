import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { jsxRequire } from '../fixtures/jsx-require.mjs';
import { BLOCKER_CODES, MATERIAL_REASONS, RELEASE_REASONS } from '../../components/admin/lib/blocker-view.mjs';
import { roomReleaseBlocker, roomReleaseErrorMessage } from '../../components/admin/lib/room-release.mjs';
import { readFile } from 'node:fs/promises';
import { READ_TIMEOUT_MS, createReadTurns, createTablePublish, publishBlockers, publishChanges, publishView, publishWords } from '../../components/admin/table-publish.mjs';

process.env.NEXT_PUBLIC_LAB_BASE_PATH = '/admin-app';
const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { TablePublishStatus } = jsxRequire(import.meta.url)('../../components/admin/table-publish-card.tsx');

const READ = '/admin-app/api/admin/room-release?operatorId=north&roomId=vip';
const WRITE = '/admin-app/api/admin/operator-package';
const FORBIDDEN = /milj[öo]|\blane\b|\brum\b|rummet|operatör|tilldeln|paket|version|release|utkast/i;
const token = letter => letter.repeat(64);
const preview = (extra = {}) => ({ ok: true, operatorId: 'north', roomId: 'vip', revisions: { package: 4, project: 'p1', administration: 'a1', configVersion: null, roomGameConfigDraft: null, brandingDraft: null },
  gameConfig: { language: 'sv', limitPreset: 'casual' }, live: { dealerId: 'vera' }, candidate: { dealerId: 'vera' }, changes: [{ area: 'clips', added: 2, removed: 1 }], changed: true,
  affectedRooms: [], ready: true, blockers: [], previewToken: token('a'), ...extra });
const unchanged = (extra = {}) => preview({ changes: [], changed: false, ready: false, ...extra });
const blocked = (extra = {}) => preview({ ready: false, blockers: [{ area: 'settings', code: 'studio_room_game_config_missing' }], ...extra });
const receipt = { ok: true, operatorId: 'north', roomId: 'vip', previousPackageRevision: 4, packageRevision: 5, configVersion: 'c1', publishedAt: '2026-11-06T10:00:00.000Z', actor: 'jakob', changes: [] };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Fejkad server: svaren står i tur och ordning per metod; varje anrop sparas. */
function fakeServer({ reads = [], writes = [] }) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : null });
    const next = (init.method === 'POST' ? writes : reads).shift();
    if (next instanceof Error) throw next;
    assert.ok(next, `no reply left for ${init.method} ${url}`);
    return next();
  };
  return { calls, fetchImpl, posts: () => calls.filter(call => call.method === 'POST'), gets: () => calls.filter(call => call.method === 'GET') };
}
const flowFor = (server, extra = {}) => createTablePublish({ operatorId: 'north', roomId: 'vip', fetchImpl: server.fetchImpl, turns: work => work(), cards: new Set(), ...extra });
/** Faller i stället för att hänga: gammal kod utan timeout ska ge ett rött prov, inte ett stoppat. */
async function within(work, ms = 1000) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('still waiting')), ms); });
  try { return await Promise.race([work, late]); } finally { clearTimeout(timer); }
}
async function until(check, ms = 1000) {
  const end = Date.now() + ms;
  while (!check()) { assert.ok(Date.now() < end, 'still waiting'); await new Promise(resolve => setTimeout(resolve, 1)); }
}
const viewOf = flow => publishView(flow.getState());

test('changed: Publicera is offered, nothing is written until the click, and the exact server body goes out', async () => {
  const server = fakeServer({ reads: [() => json(preview()), () => json(preview({ previewToken: token('b'), revisions: { ...preview().revisions, project: 'p2' } })), () => json(unchanged())], writes: [() => json(receipt)] });
  const flow = flowFor(server);
  await flow.load();
  assert.deepEqual(viewOf(flow), { kind: 'changed', text: '1 ändring väntar på publicering', canPublish: true });
  assert.equal(server.calls[0].url, READ);
  assert.equal(server.posts().length, 0);
  await flow.open();
  assert.equal(flow.getState().open, true);
  assert.equal(server.posts().length, 0);
  await flow.publish();
  assert.equal(server.posts().length, 1);
  assert.equal(server.posts()[0].url, WRITE);
  assert.deepEqual(server.posts()[0].body, { action: 'publish-room', operatorId: 'north', roomId: 'vip', gameConfig: { language: 'sv', limitPreset: 'casual' }, expectedPackageRevision: 4,
    expectedProjectRevision: 'p2', expectedAdministrationRevision: 'a1', previewToken: token('b') });
  assert.equal(flow.getState().open, false);
  assert.equal(server.gets().length, 3);
  assert.equal(viewOf(flow).kind, 'published');
});

test('unchanged: the card says Publicerat and a click has nothing to send', async () => {
  const server = fakeServer({ reads: [() => json(unchanged())] });
  const flow = flowFor(server);
  await flow.load();
  assert.deepEqual(viewOf(flow), { kind: 'published', text: 'Publicerat', canPublish: false });
  await flow.publish();
  assert.equal(server.posts().length, 0);
});

test('blocker: the reason is plain text, with its way forward, and nothing can be sent', async () => {
  const server = fakeServer({ reads: [() => json(blocked())] });
  const flow = flowFor(server);
  await flow.load();
  assert.deepEqual(viewOf(flow), { kind: 'blocked', text: 'Ett hinder före publicering', canPublish: false });
  assert.deepEqual(publishBlockers(flow.getState().preview, { operatorId: 'north', roomId: 'vip' }), [{ code: 'studio_room_game_config_missing', text: 'Spelbordet saknar spelinställningar.', href: '/admin/rooms/vip?flik=spel' }]);
  await flow.publish();
  assert.equal(server.posts().length, 0);
});

test('a server that says changed but not ready gets no button', () => {
  assert.deepEqual(publishView({ status: 'ready', preview: preview({ ready: false }), readError: '' }), { kind: 'blocked', text: 'Kan inte publiceras just nu.', canPublish: false });
});

test('conflict: the reason stays on screen, the state is read again, and only a new click tries again', async () => {
  const server = fakeServer({ reads: [() => json(preview()), () => json(preview()), () => json(preview({ previewToken: token('c') }))],
    writes: [() => json({ error: 'studio_conflict', code: 'studio_conflict', step: 'project' }, 409), () => json(receipt)] });
  const flow = flowFor(server);
  await flow.load();
  await flow.open();
  await flow.publish();
  const state = flow.getState();
  assert.equal(state.error, 'Scenerna har sparats om sedan förhandsvisningen. Inget publicerades.');
  assert.equal(state.open, true);
  assert.equal(state.preview.previewToken, token('c'));
  assert.equal(server.posts().length, 1);
  assert.equal(server.gets().length, 3);
});

const UNKNOWN = /Läs in igen (för att se om publiceringen gick igenom|innan du fortsätter)\./;

for (const [name, write] of [['500', () => json({}, 500)], ['504', () => new Response('<html>timeout</html>', { status: 504 })], ['a lost answer', new Error('down')], ['a receipt that does not add up', () => json({ ok: true })]]) {
  test(`after ${name} the card keeps saying that the outcome is unknown`, async () => {
    const server = fakeServer({ reads: [() => json(preview()), () => json(preview({ previewToken: token('c') }))], writes: [write] });
    const flow = flowFor(server);
    await flow.load();
    await flow.publish();
    assert.match(flow.getState().error, UNKNOWN);
    assert.equal(viewOf(flow).kind, 'changed');
    assert.equal(server.posts().length, 1);
  });
}

test('the unknown outcome stays until a read has answered', async () => {
  const server = fakeServer({ reads: [() => json(preview()), () => json(preview()), () => json({}, 500), () => json(preview({ previewToken: token('c') }))], writes: [() => json({}, 500)] });
  const flow = flowFor(server);
  await flow.load();
  await flow.publish();
  await flow.read();
  assert.equal(viewOf(flow).kind, 'error');
  assert.match(flow.getState().error, UNKNOWN);
  await flow.read();
  assert.equal(viewOf(flow).kind, 'changed');
  assert.equal(flow.getState().error, '');
});

test('an answer that says Publicerat settles an unknown outcome: no error is left on the card', async () => {
  const server = fakeServer({ reads: [() => json(preview()), () => json(preview()), () => json(unchanged())], writes: [() => json({}, 500)] });
  const flow = flowFor(server);
  await flow.load();
  await flow.open();
  await flow.publish();
  assert.equal(flow.getState().error, '');
  assert.equal(flow.getState().notice, 'Publicerat.');
  assert.equal(viewOf(flow).kind, 'published');
});

test('a refusal is gone too when someone else has published in the meantime', async () => {
  const server = fakeServer({ reads: [() => json(preview()), () => json(unchanged())], writes: [() => json({ error: 'studio_conflict', code: 'studio_conflict', step: 'project' }, 409)] });
  const flow = flowFor(server);
  await flow.load();
  await flow.publish();
  assert.equal(flow.getState().error, '');
  assert.equal(viewOf(flow).kind, 'published');
});

const cardIn = (cards, roomId, reads, { operatorId = 'north', writes = [], turns = work => work() } = {}) => {
  const server = fakeServer({ reads, writes });
  return { server, flow: createTablePublish({ operatorId, roomId, fetchImpl: server.fetchImpl, turns, cards }) };
};
const other = (extra = {}) => preview({ roomId: 'bar', ...extra });

test('a publication reads the other cards of the company again, and only reads', async () => {
  const cards = new Set();
  const own = cardIn(cards, 'vip', [() => json(preview()), () => json(unchanged())], { writes: [() => json(receipt)] });
  const sibling = cardIn(cards, 'bar', [() => json(other()), () => json(other({ changes: [], changed: false, ready: false, previewToken: token('d') }))]);
  const foreign = cardIn(cards, 'bar', [() => json(preview({ operatorId: 'south', roomId: 'bar' }))], { operatorId: 'south' });
  await Promise.all([own.flow.load(), sibling.flow.load(), foreign.flow.load()]);
  await own.flow.publish();
  assert.equal(sibling.flow.getState().preview.previewToken, token('d'));
  assert.equal(viewOf(sibling.flow).kind, 'published');
  assert.equal(sibling.server.gets().length, 2);
  assert.equal(sibling.server.posts().length, 0);
  assert.equal(foreign.server.gets().length, 1);
});

for (const [name, refusal, status] of [['a conflict', { error: 'studio_conflict', code: 'studio_conflict', step: 'project' }, 409], ['nothing to publish', { error: 'studio_release_invalid', code: 'studio_release_invalid', reason: 'studio_release_unchanged' }, 422]]) {
  test(`a refusal over ${name} leaves the other cards alone, whatever the card reads next`, async () => {
    const cards = new Set();
    const own = cardIn(cards, 'vip', [() => json(preview()), () => json(unchanged())], { writes: [() => json(refusal, status)] });
    const sibling = cardIn(cards, 'bar', [() => json(other())]);
    await Promise.all([own.flow.load(), sibling.flow.load()]);
    await own.flow.publish();
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(sibling.server.gets().length, 1);
  });
}

test('an unknown outcome that turns out published reads the other cards too, also on a later read', async () => {
  const cards = new Set();
  const own = cardIn(cards, 'vip', [() => json(preview()), () => json(preview()), () => json(unchanged())], { writes: [() => json({}, 500)] });
  const sibling = cardIn(cards, 'bar', [() => json(other()), () => json(other({ previewToken: token('d') }))]);
  await Promise.all([own.flow.load(), sibling.flow.load()]);
  await own.flow.publish();
  assert.equal(sibling.server.gets().length, 1);
  await own.flow.read();
  await until(() => sibling.flow.getState().preview?.previewToken === token('d'));
});

test('cards that settle an unknown outcome together never lock the turns of the page', async () => {
  const turns = createReadTurns(2);
  const cards = new Set();
  const settled = room => [...Array(6)].map(() => () => json(unchanged({ roomId: room })));
  const unknown = room => cardIn(cards, room, [() => json(preview({ roomId: room })), () => json(preview({ roomId: room })), ...settled(room)], { turns, writes: [() => json({}, 500)] });
  const [first, second] = [unknown('a'), unknown('b')];
  const own = cardIn(cards, 'vip', [() => json(preview()), () => json(unchanged()), ...settled('vip')], { turns, writes: [() => json(receipt)] });
  await Promise.all([first.flow.load(), second.flow.load(), own.flow.load()]);
  await Promise.all([first.flow.publish(), second.flow.publish()]);
  await within(own.flow.publish());
  const next = cardIn(new Set(), 'next', [() => json(unchanged({ roomId: 'next' }))], { turns });
  await within(next.flow.load());
  assert.equal(viewOf(next.flow).kind, 'published');
});

test('a read asked for by someone still counts when another card takes over the reading', async () => {
  const cards = new Set();
  let release;
  const own = cardIn(cards, 'vip', [() => json(preview()), () => json(preview()), () => new Promise(resolve => { release = () => resolve(json(preview())); }), () => json(preview({ previewToken: token('c') }))], { writes: [() => json({}, 500)] });
  const sibling = cardIn(cards, 'bar', [() => json(other()), () => json(other({ changes: [], changed: false, ready: false }))], { writes: [() => json({ ...receipt, roomId: 'bar' })] });
  await Promise.all([own.flow.load(), sibling.flow.load()]);
  await own.flow.publish();
  assert.match(own.flow.getState().error, UNKNOWN);
  const asked = own.flow.read();
  await sibling.flow.publish();
  release();
  await asked;
  assert.equal(own.flow.getState().preview.previewToken, token('c'));
  assert.equal(own.flow.getState().error, '');
});

test('a card read again by another card drops its old notice', async () => {
  const cards = new Set();
  const own = cardIn(cards, 'vip', [() => json(preview()), () => json(unchanged()), () => json(preview())], { writes: [() => json(receipt)] });
  const sibling = cardIn(cards, 'bar', [() => json(other()), () => json(other()), () => json(other({ changes: [], changed: false, ready: false }))], { writes: [() => json({ ...receipt, roomId: 'bar' })] });
  await Promise.all([own.flow.load(), sibling.flow.load()]);
  await own.flow.publish();
  assert.equal(own.flow.getState().notice, 'Publicerat.');
  await sibling.flow.publish();
  assert.equal(viewOf(own.flow).kind, 'changed');
  assert.equal(own.flow.getState().notice, '');
});

test('a card that leaves the page while waiting for its turn reads nothing', async () => {
  const cards = new Set();
  const held = [];
  const own = cardIn(cards, 'vip', [() => json(preview()), () => json(unchanged())], { writes: [() => json(receipt)] });
  const sibling = cardIn(cards, 'bar', [() => json(other())], { turns: work => new Promise(resolve => held.push(() => resolve(work()))) });
  const loading = sibling.flow.load();
  held.shift()();
  await Promise.all([own.flow.load(), loading]);
  const sending = own.flow.publish();
  await until(() => held.length === 1);
  sibling.flow.stop();
  held.shift()();
  await sending;
  assert.equal(sibling.server.gets().length, 1);
});

test('a publication keeps the page at two comparisons at a time', async () => {
  const cards = new Set();
  const turns = createReadTurns(2);
  let running = 0, most = 0;
  const slow = reply => async () => { running += 1; most = Math.max(most, running); await new Promise(resolve => setTimeout(resolve, 2)); running -= 1; return reply(); };
  const own = cardIn(cards, 'vip', [slow(() => json(preview())), slow(() => json(unchanged()))], { turns, writes: [() => json(receipt)] });
  const others = ['a', 'b', 'c'].map(room => cardIn(cards, room, [slow(() => json(preview({ roomId: room }))), slow(() => json(unchanged({ roomId: room })))], { turns }));
  await Promise.all([own, ...others].map(card => card.flow.load()));
  await own.flow.publish();
  assert.equal(most, 2);
  assert.ok(others.every(card => card.server.gets().length === 2));
});

test('a card that left the page is not read again, and one that is publishing reads for itself afterwards', async () => {
  const cards = new Set();
  let release;
  const own = cardIn(cards, 'vip', [() => json(preview()), () => json(unchanged())], { writes: [() => json(receipt)] });
  const gone = cardIn(cards, 'bar', [() => json(other())]);
  const busy = cardIn(cards, 'bar', [() => json(other()), () => json(other({ previewToken: token('d') }))], { writes: [() => new Promise(resolve => { release = () => resolve(json({}, 500)); })] });
  await Promise.all([own.flow.load(), gone.flow.load(), busy.flow.load()]);
  gone.flow.stop();
  const sending = busy.flow.publish();
  await own.flow.publish();
  assert.equal(gone.server.gets().length, 1);
  assert.equal(busy.server.gets().length, 1);
  release();
  await sending;
  assert.equal(busy.server.gets().length, 2);
});

test('a network failure during publish is reported and the state is read again', async () => {
  const server = fakeServer({ reads: [() => json(preview()), () => json(preview())], writes: [new Error('down')] });
  const flow = flowFor(server);
  await flow.load();
  await flow.publish();
  assert.match(flow.getState().error, /Svaret kom inte fram/);
  assert.equal(flow.getState().publishing, false);
});

test('a double click sends one publication', async () => {
  const server = fakeServer({ reads: [() => json(preview()), () => json(unchanged())], writes: [() => json(receipt)] });
  const flow = flowFor(server);
  await flow.load();
  await Promise.all([flow.publish(), flow.publish()]);
  assert.equal(server.posts().length, 1);
});

test('the server saying nothing changed is a notice, not an error', async () => {
  const server = fakeServer({ reads: [() => json(preview()), () => json(unchanged())], writes: [() => json({ error: 'studio_release_invalid', code: 'studio_release_invalid', reason: 'studio_release_unchanged' }, 422)] });
  const flow = flowFor(server);
  await flow.load();
  await flow.publish();
  assert.equal(flow.getState().notice, 'Inget att publicera.');
  assert.equal(flow.getState().error, '');
});

test('a failed read is shown in plain words and can be read again', async () => {
  const server = fakeServer({ reads: [() => json({}, 500), () => json(unchanged())] });
  const flow = flowFor(server);
  await flow.load();
  assert.deepEqual(viewOf(flow), { kind: 'error', text: 'Jämförelsen med det publicerade kunde inte läsas. Läs in igen.', canPublish: false });
  await flow.read();
  assert.equal(viewOf(flow).kind, 'published');
});

test('a read that does not match the table offers nothing', async () => {
  const server = fakeServer({ reads: [() => json(preview({ roomId: 'annat' }))] });
  const flow = flowFor(server);
  await flow.load();
  assert.equal(viewOf(flow).kind, 'error');
  assert.doesNotMatch(viewOf(flow).text, FORBIDDEN);
});

test('an older read never overwrites a newer one', async () => {
  let release;
  const server = fakeServer({ reads: [() => new Promise(resolve => { release = () => resolve(json(unchanged())); }), () => json(preview())] });
  const flow = flowFor(server);
  const first = flow.load();
  await flow.read();
  release();
  await first;
  assert.equal(viewOf(flow).kind, 'changed');
});

test('a re-read keeps the offered button so it does not flicker, but it cannot be confirmed yet', () => {
  assert.deepEqual(publishView({ status: 'loading', preview: preview(), readError: '' }), { kind: 'changed', text: '1 ändring väntar på publicering', canPublish: false });
});

test('the dialog cannot be closed while publishing', async () => {
  let release;
  const server = fakeServer({ reads: [() => json(preview()), () => json(preview()), () => json(unchanged())], writes: [() => new Promise(resolve => { release = () => resolve(json(receipt)); })] });
  const flow = flowFor(server);
  await flow.load();
  await flow.open();
  const sending = flow.publish();
  flow.close();
  assert.equal(flow.getState().open, true);
  release();
  await sending;
  assert.equal(flow.getState().open, false);
});

test('the page reads at most two comparisons at a time', async () => {
  const turns = createReadTurns(2);
  let running = 0, most = 0;
  const work = () => turns(async () => { running += 1; most = Math.max(most, running); await new Promise(resolve => setTimeout(resolve, 1)); running -= 1; });
  await Promise.all([work(), work(), work(), work(), work()]);
  assert.equal(most, 2);
  await assert.rejects(turns(async () => { throw new Error('nej'); }), /nej/);
  await turns(async () => {});
});

test('two hanging comparisons give up with an honest error and let the next card read', async () => {
  const turns = createReadTurns(2);
  const signals = [];
  const hanging = () => createTablePublish({ operatorId: 'north', roomId: 'vip', turns, cards: new Set(), readTimeoutMs: 5, fetchImpl: (_, init) => { signals.push(init.signal); return new Promise(() => {}); } });
  const stuck = [hanging(), hanging()];
  const server = fakeServer({ reads: [() => json(unchanged())] });
  const waiting = flowFor(server, { turns, readTimeoutMs: 1000 });
  await within(Promise.all([...stuck.map(flow => flow.load()), waiting.load()]));
  for (const flow of stuck) {
    assert.equal(viewOf(flow).kind, 'error');
    assert.match(viewOf(flow).text, /tog för lång tid.*Läs in igen\.$/);
    assert.doesNotMatch(viewOf(flow).text, FORBIDDEN);
  }
  assert.ok(signals.every(signal => signal.aborted));
  assert.equal(viewOf(waiting).kind, 'published');
});

test('a comparison that timed out can be read again, and its late answer changes nothing', async () => {
  let release;
  const server = fakeServer({ reads: [() => new Promise(resolve => { release = () => resolve(json(preview())); }), () => json(unchanged())] });
  const flow = flowFor(server, { readTimeoutMs: 5 });
  await within(flow.load());
  assert.equal(viewOf(flow).kind, 'error');
  release();
  await new Promise(resolve => setTimeout(resolve, 1));
  assert.equal(viewOf(flow).kind, 'error');
  await flow.read();
  assert.equal(viewOf(flow).kind, 'published');
});

test('a body that hangs after the headers times out too', async () => {
  const stalled = new Response(new ReadableStream({ start() {} }), { status: 200 });
  const server = fakeServer({ reads: [() => stalled] });
  const flow = flowFor(server, { readTimeoutMs: 5 });
  await within(flow.load());
  assert.match(viewOf(flow).text, /tog för lång tid/);
});

test('the comparison waits as long as the server may work, and a publication waits for the server answer', async () => {
  // Routens gräns (maxDuration) och klientens: läsningen ger aldrig upp före servern.
  const route = await readFile(new URL('../../app/api/admin/[...action]/route.ts', import.meta.url), 'utf8');
  const seconds = Number(/export const maxDuration\s*=\s*(\d+)\s*;/.exec(route)?.[1]);
  assert.ok(Number.isSafeInteger(seconds) && seconds > 0, 'route.ts names its maxDuration');
  assert.ok(READ_TIMEOUT_MS > seconds * 1000, `the read waits ${READ_TIMEOUT_MS} ms, the server may work ${seconds} s`);
  // Publiceringen har ingen egen gräns: ett svar som kommer efter läsningens gräns är ett kvitto, inte "kunde inte bekräfta".
  let answer;
  const server = fakeServer({ reads: [() => json(preview()), () => json(unchanged())], writes: [() => new Promise(resolve => { answer = () => resolve(json(receipt)); })] });
  const flow = flowFor(server, { readTimeoutMs: 5 });
  await flow.load();
  const publishing = flow.publish();
  await until(() => answer);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(flow.getState().publishing, true);
  assert.equal(flow.getState().error, '');
  answer();
  await within(publishing);
  assert.equal(flow.getState().notice, 'Publicerat.');
  assert.equal(flow.getState().error, '');
});

test('a blocker about the company links to that company, and a blocker that lost its table does not', () => {
  const company = preview({ ready: false, blockers: [{ area: 'package', code: 'studio_operator_package_missing' }] });
  assert.equal(publishBlockers(company, { operatorId: 'north', roomId: 'vip' })[0].href, '/admin/companies/north?flik=versioner');
  assert.equal(publishBlockers(blocked(), { operatorId: 'north', roomId: '' })[0].href, '/admin/companies');
});

test('old Admin sends no company and keeps its links', () => {
  const ctx = { roomId: 'vip', dealerId: 'vera', dealerName: 'Vera', rooms: [], language: 'sv' };
  assert.equal(roomReleaseBlocker({ code: 'studio_operator_package_missing' }, ctx).href, '/admin/companies');
  assert.equal(roomReleaseBlocker({ code: 'studio_room_choices_draft_pending' }, ctx).href, '/admin/rooms/vip?flik=utseende');
  assert.equal(roomReleaseBlocker({ code: 'studio_room_choices_draft_pending' }, { ...ctx, roomId: '' }).href, '/admin/companies');
});

test('every text from the old flow arrives in the words of the new Admin', () => {
  const ctx = { roomId: 'r1', dealerId: 'd1', dealerName: 'Vera', rooms: [{ id: 'r2', name: 'Andra' }], language: 'sv' };
  const details = measure => ({ size: 2000000, limit: 1000000, measure });
  const texts = [...BLOCKER_CODES.map(code => roomReleaseBlocker({ code }, ctx).text),
    ...RELEASE_REASONS.map(reason => roomReleaseBlocker({ code: 'studio_release_invalid', reason }, ctx).text),
    ...MATERIAL_REASONS.map(materialReason => roomReleaseBlocker({ code: 'studio_room_game_material_unavailable', materialReason }, ctx).text),
    ...['compressed', 'uncompressed', 'branding'].map(measure => roomReleaseBlocker({ code: 'studio_presentation_package_too_large', details: details(measure) }, ctx).text),
    ...['package', 'project', 'administration', 'room_config_head', 'media', 'materials', 'room_choices', undefined].map(step => roomReleaseErrorMessage({ status: 409, code: 'studio_conflict', step })),
    ...[0, 401, 403, 404, 409, 413, 422, 500, 503].flatMap(status => ['read', 'publish'].map(phase => roomReleaseErrorMessage({ status, phase }))),
    ...['studio_release_preview_stale', 'studio_room_choices_draft_pending', 'studio_room_not_found', 'studio_presentation_runtime_update_required', 'studio_room_config_storage_missing', 'studio_media_registry_unavailable', 'studio_room_game_material_unavailable'].map(code => roomReleaseErrorMessage({ status: 409, code })),
    ...RELEASE_REASONS.map(reason => roomReleaseErrorMessage({ status: 422, code: 'studio_release_invalid', reason }))];
  assert.ok(texts.length > 100);
  for (const text of texts) assert.doesNotMatch(publishWords(text), FORBIDDEN, text);
  assert.equal(publishWords('Miljöns bakgrund i miljöerna'), 'Scenens bakgrund i scenerna');
});

test('the confirmation lists what changes, once per change, in the same words', () => {
  const rows = publishChanges(preview({ affectedRooms: [{ id: 'r2', name: 'Andra', bound: true, rebinds: true }], appearanceDraft: { revision: 3, included: true }, changes: [
    { area: 'clips', added: 2, removed: 1 }, { area: 'placement' }, { area: 'package' }, { area: 'settings', before: { language: 'sv', limitPreset: 'casual' }, after: { language: 'en', limitPreset: 'high' } },
    { area: 'roomChoices', key: 'dealer', before: 'vera', after: 'orbit' }, { area: 'appearance', draftRevision: 3, affectedRooms: ['r2'], changes: [{ roomId: null, key: 'lane', before: 'a', after: 'b' }, { roomId: null, key: 'dealer', before: 'vera', after: 'orbit' }] },
  ] }), { dealerNames: { vera: 'Vera', orbit: 'Orbit' }, rooms: [{ id: 'r2', name: 'Andra' }] });
  assert.ok(rows.includes('Klipp: 2 tillkommer, 1 tas bort'));
  assert.ok(rows.includes('Placering: Placeringen i scenen är ändrad'));
  assert.ok(rows.includes('Inställningar: Språk svenska → engelska, Insatsprofil Casual → High'));
  assert.ok(rows.some(row => row.startsWith('Spelbordets val: Dealer: Vera → Orbit')));
  // A server without the package detail: the old summary row, in the new words.
  assert.ok(rows.includes('Följer med: Annat ändras i bolagets dealers och scener'));
  // With the detail: exactly which scene and dealer go along, in the new words (a label that is only the id takes the registry name).
  const detailed = publishChanges(preview({ changes: [{ area: 'package', lanes: [{ id: 'maud-prov', label: 'Maud prov', parts: ['background'], own: true }],
    dealers: [{ id: 'vera', label: 'vera', parts: ['clips', 'idle'] }], other: true }] }), { dealerNames: { vera: 'Vera' } });
  assert.deepEqual(detailed, ['Följer med: Spelbordets scen: bakgrunder', 'Följer med: Dealern Vera: klipp och tal, vila', 'Följer med: Annat ändras i det publicerade']);
  for (const row of detailed) assert.doesNotMatch(row, FORBIDDEN, row);
  for (const row of rows) assert.doesNotMatch(row, FORBIDDEN, row);
  assert.deepEqual(publishChanges(preview({ changes: [] })), []);
  assert.equal(publishChanges(preview({ changes: [{ area: 'appearance', draftRevision: 3, changes: [], affectedRooms: [] }], appearanceDraft: { revision: 3, included: true } }))[0], 'Materialval: Bolagets materialval publiceras samtidigt');
});

const html = props => renderToStaticMarkup(React.createElement(TablePublishStatus, props));
const view = (kind, text, canPublish = false) => ({ kind, text, canPublish });

test('the card always shows Publicera: primary when there is something to publish, otherwise greyed with the reason', () => {
  const changed = html({ view: view('changed', '2 ändringar väntar på publicering', true) });
  assert.match(changed, /class="btn primary small"[^>]*>Publicera</);
  assert.doesNotMatch(changed, /<button[^>]*disabled=""[^>]*>Publicera</);
  assert.match(changed, /2 ändringar väntar på publicering/);
  for (const [kind, text, reason] of [['published', 'Publicerat', 'Inget skiljer från det publicerade.'], ['blocked', 'Ett hinder före publicering', 'Åtgärda hindret först.'],
    ['loading', 'Jämför med det publicerade…', 'Jämför först.'], ['error', 'Kunde inte läsas.', 'Jämförelsen saknas.']]) {
    const markup = html({ view: view(kind, text) });
    assert.doesNotMatch(markup, /primary/, kind);
    assert.match(markup, /<button[^>]*disabled=""[^>]*aria-describedby="[^"]+"[^>]*>Publicera</, kind);
    assert.ok(markup.includes(text), kind);
    assert.ok(markup.includes(reason), kind);
  }
});

test('the card spells out blockers, links them to where they are fixed and keeps reading available', () => {
  const markup = html({ view: view('blocked', 'Ett hinder före publicering'), blockers: [{ code: 'x', text: 'Spelbordet saknar spelinställningar.', href: '/admin/rooms/vip?flik=spel' }, { code: 'y', text: 'Försök igen.', href: null }] });
  assert.match(markup, /Spelbordet saknar spelinställningar\. <a href="\/admin\/rooms\/vip\?flik=spel">Öppna<\/a>/);
  assert.equal(markup.match(/<a /g).length, 1);
  assert.match(markup, /Läs in igen/);
});

test('the card can be read again when it says Publicerat and when an error stands beside Publicera', () => {
  assert.match(html({ view: view('published', 'Publicerat') }), /Läs in igen/);
  assert.match(html({ view: view('changed', '1 ändring väntar på publicering', true), error: 'Servern kunde inte bekräfta publiceringen.' }), /Läs in igen/);
  assert.doesNotMatch(html({ view: view('changed', '1 ändring väntar på publicering', true) }), /Läs in igen/);
  assert.equal(html({ view: view('error', 'Kunde inte läsas.'), error: 'Inget publicerades.' }).match(/Läs in igen/g).length, 1);
});

test('the card keeps an error and a notice after the dialog is closed', () => {
  assert.match(html({ view: view('changed', '1 ändring väntar på publicering', true), error: 'Inget publicerades.' }), /role="alert"[^>]*>Inget publicerades\./);
  assert.match(html({ view: view('changed', 'x', true), notice: 'Publicerat.' }), />Publicerat\.</);
  assert.doesNotMatch(html({ view: view('published', 'Publicerat'), notice: 'Publicerat.' }), /Publicerat\./);
});
