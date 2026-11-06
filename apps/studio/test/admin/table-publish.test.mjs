import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { jsxRequire } from '../fixtures/jsx-require.mjs';
import { BLOCKER_CODES, MATERIAL_REASONS, RELEASE_REASONS } from '../../client/admin/lib/blocker-view.mjs';
import { roomReleaseBlocker, roomReleaseErrorMessage } from '../../client/admin/lib/room-release.mjs';
import { createReadTurns, createTablePublish, publishBlockers, publishChanges, publishView, publishWords } from '../../components/admin/table-publish.mjs';

process.env.NEXT_PUBLIC_LAB_BASE_PATH = '/studio';
const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { TablePublishStatus } = jsxRequire(import.meta.url)('../../components/admin/table-publish-card.tsx');

const READ = '/studio/api/admin/room-release?operatorId=north&roomId=vip';
const WRITE = '/studio/api/admin/operator-package';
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
const flowFor = server => createTablePublish({ operatorId: 'north', roomId: 'vip', fetchImpl: server.fetchImpl, turns: work => work() });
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

test('an uncertain answer never claims failure: it says to look, and reads the state again', async () => {
  const server = fakeServer({ reads: [() => json(preview()), () => json(unchanged())], writes: [() => json({}, 500)] });
  const flow = flowFor(server);
  await flow.load();
  await flow.publish();
  assert.equal(flow.getState().error, 'Servern kunde inte bekräfta publiceringen.');
  assert.equal(viewOf(flow).kind, 'published');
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
  assert.ok(rows.includes('Övrigt: Annat ändras i bolagets dealers och scener'));
  for (const row of rows) assert.doesNotMatch(row, FORBIDDEN, row);
  assert.deepEqual(publishChanges(preview({ changes: [] })), []);
  assert.equal(publishChanges(preview({ changes: [{ area: 'appearance', draftRevision: 3, changes: [], affectedRooms: [] }], appearanceDraft: { revision: 3, included: true } }))[0], 'Materialval: Bolagets materialval publiceras samtidigt');
});

const html = props => renderToStaticMarkup(React.createElement(TablePublishStatus, props));
const view = (kind, text, canPublish = false) => ({ kind, text, canPublish });

test('the card shows Publicera as primary only when there is something to publish', () => {
  const changed = html({ view: view('changed', '2 ändringar väntar på publicering', true) });
  assert.match(changed, /class="btn primary small"[^>]*>Publicera</);
  assert.match(changed, /2 ändringar väntar på publicering/);
  for (const [kind, text] of [['published', 'Publicerat'], ['blocked', 'Ett hinder före publicering'], ['loading', 'Jämför med det publicerade…'], ['error', 'Kunde inte läsas.']]) {
    const markup = html({ view: view(kind, text) });
    assert.doesNotMatch(markup, /primary/, kind);
    assert.ok(markup.includes(text), kind);
  }
});

test('the card spells out blockers, links them to old Admin and keeps reading available', () => {
  const markup = html({ view: view('blocked', 'Ett hinder före publicering'), blockers: [{ code: 'x', text: 'Spelbordet saknar spelinställningar.', href: '/admin/rooms/vip?flik=spel' }, { code: 'y', text: 'Försök igen.', href: null }] });
  assert.match(markup, /Spelbordet saknar spelinställningar\. <a href="\/admin\/rooms\/vip\?flik=spel">Öppna i gamla Admin<\/a>/);
  assert.equal(markup.match(/<a /g).length, 1);
  assert.match(markup, /Läs in igen/);
});

test('the card keeps an error and a notice after the dialog is closed', () => {
  assert.match(html({ view: view('changed', '1 ändring väntar på publicering', true), error: 'Inget publicerades.' }), /role="alert"[^>]*>Inget publicerades\./);
  assert.match(html({ view: view('changed', 'x', true), notice: 'Publicerat.' }), />Publicerat\.</);
  assert.doesNotMatch(html({ view: view('published', 'Publicerat'), notice: 'Publicerat.' }), /Publicerat\./);
});
