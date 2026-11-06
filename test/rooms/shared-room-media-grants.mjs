import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { setImmediate as turn } from 'node:timers/promises';
import { createSharedRoomPresentationAccess } from '../../services/game/shared-room/shared-room-presentation-access.mjs';
import { sharedRoomPresentationRead, createSharedRoomPresentationBridge } from '../../services/game/shared-room/shared-room-presentation-http.mjs';
import { createPresentationApi } from '../../services/game/presentation/presentation-api.mjs';

// Production 5 Nov 2026: clip and layer bytes waited 2-3 s each on the room locks (0.4 s of Blob reading) and four at
// once gave 503s. A full active read grants the session the exact clips and layers of its config for a short time.
const clip = '10000000-0000-4000-8000-000000000001', other = '10000000-0000-4000-8000-000000000002', layer = '20000000-0000-4000-8000-000000000001';
const roomId = 'room-a', playerId = 'alice', sha = 'a'.repeat(64), layerSha = 'b'.repeat(64);
const context = { operatorSlug: 'north', roomId, packageRevision: 7, dealerId: 'nora' };
const token = 'c'.repeat(64);
const binding = { actorId: playerId, sessionId: 'player-' + 'd'.repeat(64), operatorId: 'operator-id', roomId, packageRevision: 8, expiresAt: 10_000_000 };
const clone = value => structuredClone(value);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const request = (path, headers = {}) => new Request('https://engine.invalid' + path, { headers: { cookie: 'theme=dark; player_session=' + token, ...headers } });
const clipPath = '/api/presentation/room-video/north/room-a/7/nora/' + clip, layerPath = '/api/presentation/room-layers/north/room-a/7/' + layer;

// The room's committed plan as the receiver accepted it (shared-room-presentation-access.mjs, POST select).
const material = { revision: 'casual-material-a', dealerId: 'nora', language: 'sv', leadMs: 1000, cardMs: 500, media: [{ id: clip, sha256: sha }] };
const accepted = () => ({ roomId, ver: 4, talkId: 'talk-4', status: 'ready', kind: 'plan', configVersion: 'config-a', windowId: 'window-a', language: 'sv',
  startAt: 999_000, events: [{ type: 'speak', line: 'goodluck', blocking: true }, { type: 'deal', to: 'box', box: 3, handIndex: 0, shoeDraw: 1, faceDown: false, card: { r: '9', s: 'H' } }] });
const selectBody = (change = {}) => ({ dealerId: 'nora', mode: 'off', version: 4, event: { type: 'speak', line: 'goodluck' }, presentationContext: clone(context),
  sharedRoom: { roomId, ver: 4, talkId: 'talk-4' }, ...change });

function fixture({ grantable, grantMs, grantLimit, expiresAt = binding.expiresAt, committed = true, contextLimit } = {}) {
  let clock = 1_000_000;
  const counts = { authorize: 0, transactions: 0, full: 0, media: [], locked: 0, presentations: 0, committed: 0, contexts: 0, rooms: 0 };
  const room = { roomId, configVersion: 'config-a', windowId: 'window-a', presentationVer: 4 };
  let gate = null, receiver = accepted();
  const config = () => ({ roomId, operatorId: binding.operatorId, configVersion: room.configVersion, packageRevision: 7, language: 'sv', leadMs: 1000, cardMs: 500,
    material: clone(material) });
  const access = {
    async authorize() { counts.authorize++; return { ...clone(binding), expiresAt }; },
    async revalidateLocked(value) { return clone(value); },
    async readPresentationContextLocked() {
      counts.contexts++;
      if (gate) await gate.promise;
      return { config: config(), context: clone(context), availability: { dealerAvailable: true, assets: [], media: [] }, saved: {}, authority: {} };
    },
  };
  const repository = { async sharedTransaction(work) { counts.transactions++; return work(); } };
  const withSnapshotRead = async (_plan, work) => { counts.locked++; return work({ async room() { return clone(room); }, async config() { return config(); } }); };
  const privateMedia = async (record, incoming) => {
    counts.media.push({ record, range: incoming.headers.get('range') });
    const range = incoming.headers.get('range');
    return new Response(range ? 'part' : 'verified bytes', { status: range ? 206 : 200,
      headers: { etag: `"sha256-${record.sha256}"`, 'content-type': record.contentType, ...(range ? { 'content-range': 'bytes 0-3/4096' } : {}) } });
  };
  const createContext = captured => Object.freeze({ captured,
    grantable: grantable ?? (async () => ({ context: clone(context),
      media: [{ id: clip, pathname: 'croupier/media/clip.mp4', sha256: sha, size: 4096, contentType: 'video/mp4' }],
      assets: [{ id: layer, pathname: 'croupier/layers/bg.webp', sha256: layerSha, size: 2048, contentType: 'image/webp' }] })),
    async response() { counts.full++; return new Response('full clip', { status: 200 }); },
    async layerResponse() { counts.full++; return new Response('full layer', { status: 200 }); },
    async selection() { return {}; },
  });
  const helper = createSharedRoomPresentationAccess({ access, repository, withSnapshotRead,
    readPresentationSnapshot: async () => { counts.presentations++; return clone(receiver); },
    ...(committed ? { readCommittedPresentation: async () => { counts.committed++; if (receiver instanceof Error) throw receiver; return clone(receiver); },
      readCommittedRoom: async () => { counts.rooms++; return clone(room); } } : {}),
    privateMedia, createContext, now: () => clock, ...(grantMs === undefined ? {} : { grantMs }), ...(grantLimit === undefined ? {} : { grantLimit }),
    ...(contextLimit === undefined ? {} : { contextLimit }) });
  const binder = (headers = {}, args = {}, select = async () => ({ owner: 'web' })) => helper.withActiveRoomPresentation({
    request: request('/api/presentation/shared-room/room-a/binding', headers), playerId, roomId,
    expected: { configVersion: 'config-a', windowId: 'window-a' }, ...args }, select);
  const media = (kind = 'video', change = {}) => helper.withRoomMedia({ request: request(kind === 'video' ? clipPath : layerPath, change.headers),
    playerId, roomId, kind, mediaId: kind === 'video' ? clip : layer,
    presentationContext: kind === 'video' ? clone(context) : { operatorSlug: 'north', roomId, packageRevision: 7 }, ...change.args });
  const select = (body = selectBody(), headers = {}, args = {}) => helper.withSharedCommittedReceipt({ request: request('/api/presentation/select', headers), playerId, body, ...args },
    async (capture, { frozenDealerContext }) => ({ capture: clone(capture), granted: frozenDealerContext.captured.config.configVersion }));
  const configRead = (headers = {}, args = {}) => helper.withActiveRoomPresentation({ request: request('/api/presentation/shared-room/room-a/config', headers), playerId, roomId,
    presentationContext: clone(context), reuseGrant: true, ...args }, async capture => ({ configVersion: capture.configVersion, presentationContext: capture.presentationContext }));
  return { helper, counts, room, binder, media, select, configRead, setReceiver: value => { receiver = value; },
    advance: ms => { clock += ms; }, block: () => { gate = deferred(); return gate; } };
}

test('a full active read grants the session its config\'s exact clips and layers; granted bytes skip authorization and every lock', async () => {
  const h = fixture();
  await h.binder();
  assert.deepEqual([h.counts.authorize, h.counts.transactions], [1, 2], 'the grant comes from the ordinary two-capture read');
  const served = await h.media('video');
  assert.equal(served.status, 200); assert.equal(await served.text(), 'verified bytes');
  assert.equal(served.headers.get('cache-control'), 'private, max-age=31536000, immutable', 'a room-video file keeps its immutable header');
  assert.deepEqual([h.counts.authorize, h.counts.transactions, h.counts.full], [1, 2, 0], 'no authorization, transaction or full read');
  assert.deepEqual(h.counts.media[0].record, { provider: 'vercel-blob', pathname: 'croupier/media/clip.mp4', sha256: sha, size: 4096, contentType: 'video/mp4' });
  const range = await h.media('video', { headers: { range: 'bytes=0-3' } });
  assert.equal(range.status, 206); assert.equal(range.headers.get('content-range'), 'bytes 0-3/4096'); assert.equal(h.counts.media.at(-1).range, 'bytes=0-3');
  const etag = `"sha256-${sha}"`;
  assert.equal((await h.media('video', { headers: { 'if-none-match': etag } })).status, 304);
  const picture = await h.media('layer');
  assert.equal(picture.status, 200); assert.equal(picture.headers.get('cache-control'), 'private, no-cache, must-revalidate', 'a layer revalidates as before');
  assert.equal(h.counts.media.at(-1).record.sha256, layerSha);
  assert.deepEqual([h.counts.authorize, h.counts.transactions, h.counts.full], [1, 2, 0]);
});

test('without the same session, player, revision, dealer and listed id, or after the grant ends, the full read answers', async () => {
  const cases = [
    ['no grant yet', h => h.media('video')],
    ['another session', async h => { await h.binder(); return h.media('video', { headers: { cookie: 'player_session=' + 'e'.repeat(64) } }); }],
    ['no session cookie', async h => { await h.binder(); return h.media('video', { headers: { cookie: 'theme=dark' } }); }],
    ['another package revision', async h => { await h.binder(); return h.media('video', { args: { presentationContext: { ...context, packageRevision: 6 } } }); }],
    ['another dealer', async h => { await h.binder(); return h.media('video', { args: { presentationContext: { ...context, dealerId: 'kevin-v3' } } }); }],
    ['a clip the config does not serve', async h => { await h.binder(); return h.media('video', { args: { mediaId: other } }); }],
    ['a clip id asked as a layer', async h => { await h.binder(); return h.media('layer', { args: { mediaId: clip } }); }],
    ['an ended grant', async h => { await h.binder(); h.advance(60000); return h.media('video'); }],
  ];
  // Another revision or dealer than the room's active config is the full read's ordinary stale answer.
  const staleContext = new Set(['another package revision', 'another dealer']);
  for (const [label, run] of cases) {
    const h = fixture();
    const outcome = await run(h).then(value => value, error => error);
    assert.equal(h.counts.media.length, 0, label + ': no granted bytes');
    if (staleContext.has(label)) {
      assert.equal(outcome?.code, 'shared_room_presentation_stale', label); assert.equal(h.counts.full, 0, label);
      assert.equal(h.counts.transactions, h.counts.authorize * 2 - 1, label + ': refused inside the first capture');
      continue;
    }
    assert.equal(h.counts.full, 1, label); assert.equal(h.counts.transactions, h.counts.authorize * 2, label + ': every answer passed both captures');
    assert.match(await outcome.text(), /^full (clip|layer)$/, label);
  }
  const off = fixture({ grantMs: 0 }); await off.binder(); await off.media('video'); assert.equal(off.counts.full, 1, 'grantMs 0 turns grants off');
  const someoneElse = fixture(); await someoneElse.binder();
  await assert.rejects(someoneElse.media('video', { args: { playerId: 'bob' } }), error => error?.code === 'shared_room_presentation_forbidden',
    'another player never reads this session\'s grant: the full read denies it');
  assert.equal(someoneElse.counts.media.length, 0);
});

test('a granted clip does not wait for a locked config read in progress', async () => {
  const h = fixture(); await h.binder();
  const gate = h.block(); let settled = false;
  const locked = h.binder().then(() => { settled = true; });
  await turn();
  const served = await h.media('video');
  assert.equal(served.status, 200); assert.equal(settled, false, 'the clip was answered while the locked read still waited');
  gate.resolve(); await locked; assert.equal(settled, true);
});

test('a read that fails its second capture grants nothing, and a failing grant never fails the read', async () => {
  const h = fixture(); let reads = 0;
  const failing = h.helper.withActiveRoomPresentation({ request: request('/api/presentation/shared-room/room-a/config'), playerId, roomId },
    async () => { if (++reads === 1) h.room.windowId = 'window-b'; return { owner: 'web' }; });
  await assert.rejects(failing, error => error?.code === 'shared_room_presentation_stale');
  await h.media('video'); assert.equal(h.counts.full, 1, 'no grant from a stale read');
  const broken = fixture({ grantable: async () => { throw Error('no grant'); } });
  assert.deepEqual(await broken.binder(), { owner: 'web' }); await broken.media('video'); assert.equal(broken.counts.full, 1);
  const foreign = fixture({ grantable: async () => ({ context: { ...context, roomId: 'room-b' }, media: [{ id: clip, pathname: 'p', sha256: sha, size: 1, contentType: 'video/mp4' }], assets: [] }) });
  await foreign.binder(); await foreign.media('video'); assert.equal(foreign.counts.full, 1, 'a grant for another room is not kept');
});

test('a grant ends with its session and the newest grants are kept within the limit', async () => {
  const short = fixture({ expiresAt: 1_000_000 + 1000 }); await short.binder();
  await short.media('video'); assert.equal(short.counts.full, 0);
  short.advance(1000); await short.media('video'); assert.equal(short.counts.full, 1, 'never past the session\'s expiry');
  const bounded = fixture({ grantLimit: 1 });
  await bounded.binder(); await bounded.binder({ cookie: 'player_session=' + 'f'.repeat(64) });
  await bounded.media('video', { headers: { cookie: 'player_session=' + 'f'.repeat(64) } }); assert.equal(bounded.counts.full, 0, 'the newest grant is kept');
  await bounded.media('video'); assert.equal(bounded.counts.full, 1, 'the oldest grant was dropped');
  assert.throws(() => createSharedRoomPresentationAccess({ access: {}, repository: {} }), TypeError);
  for (const options of [{ grantMs: -1 }, { grantMs: 300001 }, { grantLimit: 1.5 }, { now: 1 }])
    assert.throws(() => fixtureFactory(options), TypeError);
});

function fixtureFactory(options) {
  return createSharedRoomPresentationAccess({ access: { authorize() {}, revalidateLocked() {}, readPresentationContextLocked() {} },
    repository: { sharedTransaction() {} }, withSnapshotRead() {}, readPresentationSnapshot() {}, ...options });
}

test('HTTP routes a room clip and a room layer to the grant port with their kind and id; a service without it reads in full', async () => {
  const calls = [];
  const port = async args => { calls.push(args); return new Response('granted'); };
  const active = async () => assert.fail('the full read is the grant port\'s own fallback');
  await sharedRoomPresentationRead({ request: { url: clipPath, method: 'GET' }, playerId }, active, port);
  await sharedRoomPresentationRead({ request: { url: layerPath, method: 'GET' }, playerId }, active, port);
  assert.deepEqual(calls.map(({ kind, mediaId, presentationContext }) => ({ kind, mediaId, presentationContext })), [
    { kind: 'video', mediaId: clip, presentationContext: context },
    { kind: 'layer', mediaId: layer, presentationContext: { operatorSlug: 'north', roomId, packageRevision: 7 } }]);
  let idle = 0;
  await sharedRoomPresentationRead({ request: { url: '/api/presentation/room-idle/north/room-a/7/nora', method: 'GET' }, playerId },
    async () => { idle++; return new Response('idle'); }, port);
  assert.equal(idle, 1, 'room-idle names no media id and keeps the full read'); assert.equal(calls.length, 2);
  const headers = { host: 'engine.invalid', cookie: 'player_session=' + token, 'sec-fetch-site': 'same-origin' };
  for (const [service, expected] of [[{ async withRoomMedia(args) { return 'grant:' + args.kind; }, async withActiveRoomPresentation() { return 'full'; } }, 'grant:video'],
    [{ async withActiveRoomPresentation(_args, work) { return work({}, { frozenDealerContext: { response: async () => 'full clip', layerResponse: async () => 'full layer' } }); } }, 'full clip']]) {
    const bridge = createSharedRoomPresentationBridge({ origin: 'https://ui.invalid', engineOrigin: 'https://engine.invalid', service: () => service });
    assert.equal(await bridge.withRoomMedia({ request: { method: 'GET', url: clipPath, headers }, roomId, playerId, presentationContext: context, kind: 'video', mediaId: clip }), expected);
  }
});

test('a failed shared read logs its status, path, time and error name/SQLSTATE, never the message', async () => {
  const rows = [];
  const req = Readable.from([]); req.method = 'GET'; req.url = clipPath; req.headers = { host: 'engine.invalid' };
  const res = new EventEmitter(); res.writableEnded = false; res.destroyed = false;
  res.writeHead = status => { res.status = status; }; res.end = text => { res.body = text; res.writableEnded = true; };
  const api = createPresentationApi({ env: {}, db: {}, logSharedFailure: row => rows.push(row),
    withActiveRoomPresentation: async () => { throw Object.assign(Error('canceling statement due to lock timeout key=secret-value'), { code: '55P03' }); },
    withRoomMedia: async () => { throw Object.assign(Error('canceling statement due to lock timeout key=secret-value'), { code: '55P03' }); } });
  assert.equal(await api(req, res, clipPath, playerId), true);
  assert.equal(res.status, 503); assert.deepEqual(JSON.parse(res.body), { error: 'shared_room_presentation_unavailable' });
  assert.equal(rows.length, 1);
  const { ms, ...row } = rows[0];
  assert.ok(Number.isSafeInteger(ms) && ms >= 0);
  assert.deepEqual(row, { event: 'shared_room_presentation_failure', status: 503, code: 'shared_room_presentation_unavailable', path: clipPath, clientGone: false,
    cause: { name: 'Error', code: '55P03' } });
  assert.doesNotMatch(JSON.stringify(rows), /secret-value|lock timeout/);
});

// Production 5 Nov 2026: POST select took 4-7 s and the config read 3.4-3.7 s through the same two locked captures, so a
// gesture began seconds into its plan. Within the session's grant both answer from the granted capture; select checks
// the line against the receiver's accepted presentation and reads no room, seat, round, window, wallet or deadline state.
const locks = h => ({ authorize: h.counts.authorize, transactions: h.counts.transactions, locked: h.counts.locked, presentations: h.counts.presentations, contexts: h.counts.contexts });

test('a granted select answers from the session capture and the accepted presentation without authorization, locks or room state', async () => {
  const h = fixture(); await h.binder();
  const before = locks(h);
  const granted = await h.select();
  assert.deepEqual(locks(h), before, 'no authorization, transaction, locked read, locked presentation or context read');
  assert.equal(h.counts.committed, 1, 'one read of the accepted presentation');
  assert.equal(granted.granted, 'config-a', 'the selection runs on the granted capture');
  // The locked read builds the same capture for the same request.
  const full = fixture({ committed: false }); await full.binder();
  const locked = await full.select();
  assert.equal(full.counts.transactions, 4, 'without the receiver port: both captures');
  assert.deepEqual(granted.capture, locked.capture);
  assert.deepEqual(granted.capture.sourceEvent, { type: 'speak', line: 'goodluck', blocking: true });
  assert.deepEqual(granted.capture.published[1].card, { r: '9', s: 'H' });
  assert.equal(granted.capture.publishedAt, 999_000);
  const deal = await h.select(selectBody({ event: { type: 'deal', to: 'box', box: 3, shoeDraw: 1 } }));
  assert.deepEqual(deal.capture.sourceEvent.card, { r: '9', s: 'H' }); assert.deepEqual(locks(h), before);
});

test('without the same session, dealer, revision, config, version, line or a live grant, select takes the locked read', async () => {
  const cases = [
    ['no grant yet', h => h.select()],
    ['another session', async h => { await h.binder(); return h.select(selectBody(), { cookie: 'player_session=' + 'e'.repeat(64) }); }],
    ['an ended grant', async h => { await h.binder(); h.advance(60000); return h.select(); }],
    ['another dealer', async h => { await h.binder(); return h.select(selectBody({ dealerId: 'kevin-v3', presentationContext: { ...context, dealerId: 'kevin-v3' } })); }],
    ['another package revision', async h => { await h.binder(); return h.select(selectBody({ presentationContext: { ...context, packageRevision: 6 } })); }],
    ['a newer accepted presentation', async h => { await h.binder(); h.setReceiver({ ...accepted(), ver: 5, talkId: 'talk-5' }); return h.select(); }],
    ['another config presentation', async h => { await h.binder(); h.setReceiver({ ...accepted(), configVersion: 'config-b' }); return h.select(); }],
    ['no accepted presentation', async h => { await h.binder(); h.setReceiver(null); return h.select(); }],
    ['a failed receiver read', async h => { await h.binder(); h.setReceiver(Error('read failed')); return h.select(); }],
    ['a line the plan does not speak', async h => { await h.binder(); return h.select(selectBody({ event: { type: 'speak', line: 'win' } })); }],
  ];
  for (const [label, run] of cases) {
    const h = fixture();
    await run(h).then(() => {}, () => {});
    const binderTransactions = label === 'no grant yet' ? 0 : 2;
    assert.ok(h.counts.transactions > binderTransactions, label + ': the locked read answered');
  }
  const someoneElse = fixture(); await someoneElse.binder();
  await assert.rejects(someoneElse.select(selectBody(), {}, { playerId: 'bob' }), error => error?.code === 'shared_room_presentation_forbidden',
    'another player never uses this session grant');
  const off = fixture({ grantMs: 0 }); await off.binder(); await off.select(); assert.equal(off.counts.transactions, 4, 'grantMs 0 turns grants off');
  const none = fixture({ contextLimit: 0 }); await none.binder(); await none.select(); assert.equal(none.counts.transactions, 4, 'contextLimit 0 keeps no capture');
});

test('a locked select grants too, and a granted select does not wait for a locked read in progress', async () => {
  const h = fixture(); await h.select();
  assert.equal(h.counts.transactions, 2); const before = locks(h);
  await h.select(); assert.deepEqual(locks(h), before, 'the next select within the grant takes no lock');
  const gate = h.block(); let settled = false;
  const blocked = h.binder().then(() => { settled = true; });
  await turn();
  await h.select(); assert.equal(settled, false, 'answered while the locked read still waited');
  gate.resolve(); await blocked;
});

test('the config read within the grant answers from the binding capture; other reads stay locked', async () => {
  const h = fixture(); await h.binder();
  const before = locks(h);
  assert.deepEqual(await h.configRead(), { configVersion: 'config-a', presentationContext: context });
  assert.deepEqual(locks(h), before, 'no authorization, transaction or locked read');
  assert.equal(h.counts.committed, 0, 'the config read reads no presentation');
  await h.configRead({}, { reuseGrant: false }); assert.equal(h.counts.transactions, before.transactions + 2, 'only the config route asks to reuse the grant');
  const binding = h.counts.transactions; await h.binder(); assert.equal(h.counts.transactions, binding + 2, 'the binding read confirms the window under the locks');
  const other = fixture(); await other.binder();
  await assert.rejects(other.configRead({}, { presentationContext: { ...context, dealerId: 'kevin-v3' } }), error => error?.code === 'shared_room_presentation_stale');
  assert.equal(other.counts.transactions, 3, 'another dealer: the locked read refuses it in its first capture');
  const fromSelect = fixture(); await fromSelect.select(); await fromSelect.configRead();
  assert.equal(fromSelect.counts.transactions, 4, 'a grant from select has confirmed no window: the locked read');
  const kept = fixture({ committed: false }); await kept.binder(); await kept.select();
  const afterSelect = kept.counts.transactions; await kept.configRead();
  assert.equal(kept.counts.transactions, afterSelect, 'a locked select of the same capture keeps the window the binding confirmed');
  const ended = fixture(); await ended.binder(); ended.advance(60000); await ended.configRead(); assert.equal(ended.counts.transactions, 4);
});

// The binding's grant (production 5 Nov 2026: 2.8 s at p50) answers only when the room's committed row still has the
// expected config and window; anything else is the full read in two snapshots.
test('the binding read within the grant answers when the committed room still has the expected config and window', async () => {
  const full = async (capture, { frozenDealerContext }) => ({ owner: 'web', configVersion: capture.configVersion, windowId: capture.windowId,
    presentationContext: capture.presentationContext, selection: await frozenDealerContext.selection() });
  const h = fixture(); const first = await h.binder({}, {}, full);
  const before = locks(h), rooms = h.counts.rooms;
  assert.deepEqual(await h.binder({}, { reuseGrant: true }, full), first, 'the same binding the full read gave');
  assert.deepEqual(locks(h), before, 'no authorization, transaction or snapshot read');
  assert.equal(h.counts.rooms, rooms + 1, 'one unlocked read of the room confirms its window');
  h.room.windowId = 'window-b';
  await assert.rejects(h.binder({}, { reuseGrant: true }), error => error?.code === 'shared_room_presentation_stale');
  assert.equal(h.counts.transactions, before.transactions + 1, 'a moved window takes the full read, which refuses the old window');
  h.room.windowId = 'window-a';
  const other = h.counts.transactions; await h.binder({ cookie: 'player_session=' + 'e'.repeat(64) }, { reuseGrant: true });
  assert.equal(h.counts.transactions, other + 2, 'another session has no grant');
  const ended = fixture(); await ended.binder(); ended.advance(60000); await ended.binder({}, { reuseGrant: true });
  assert.equal(ended.counts.transactions, 4, 'an ended grant answers nothing');
  const fromSelect = fixture(); await fromSelect.select(); await fromSelect.binder({}, { reuseGrant: true });
  assert.equal(fromSelect.counts.transactions, 4, 'a grant from select has confirmed no window: the full read');
  const unconfirmed = fixture({ committed: false }); await unconfirmed.binder(); await unconfirmed.binder({}, { reuseGrant: true });
  assert.equal(unconfirmed.counts.transactions, 4, 'without the committed room reader the binding is always the full read');
});

test('HTTP asks the config and binding reads to reuse the grant', async () => {
  const calls = [];
  const active = async (args, work) => { calls.push(args); return work({ configVersion: 'config-a', windowId: 'window-a', presentationContext: context },
    { frozenDealerContext: { configuration: async () => ({}), selection: async () => ({}) } }); };
  await sharedRoomPresentationRead({ request: { url: '/api/presentation/shared-room/room-a/config?operatorSlug=north&roomId=room-a&packageRevision=7&dealerId=nora', method: 'GET' }, playerId }, active);
  await sharedRoomPresentationRead({ request: { url: '/api/presentation/shared-room/room-a/binding?configVersion=config-a&windowId=window-a', method: 'GET' }, playerId }, active);
  assert.deepEqual(calls.map(args => args.reuseGrant), [true, true]);
});
