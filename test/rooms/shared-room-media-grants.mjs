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

function fixture({ grantable, grantMs, grantLimit, expiresAt = binding.expiresAt } = {}) {
  let clock = 1_000_000;
  const counts = { authorize: 0, transactions: 0, full: 0, media: [] }, room = { roomId, configVersion: 'config-a', windowId: 'window-a' };
  let gate = null;
  const access = {
    async authorize() { counts.authorize++; return { ...clone(binding), expiresAt }; },
    async revalidateLocked(value) { return clone(value); },
    async readPresentationContextLocked() {
      if (gate) await gate.promise;
      return { config: { roomId, operatorId: binding.operatorId, configVersion: room.configVersion, packageRevision: 7, material: { revision: 'material-a' } },
        context: clone(context), availability: { dealerAvailable: true, assets: [], media: [] }, saved: {}, authority: {} };
    },
  };
  const repository = { async sharedTransaction(work) { counts.transactions++; return work(); } };
  const withLockedRead = async (_plan, work) => work({ async room() { return clone(room); } });
  const privateMedia = async (record, incoming) => {
    counts.media.push({ record, range: incoming.headers.get('range') });
    const range = incoming.headers.get('range');
    return new Response(range ? 'part' : 'verified bytes', { status: range ? 206 : 200,
      headers: { etag: `"sha256-${record.sha256}"`, 'content-type': record.contentType, ...(range ? { 'content-range': 'bytes 0-3/4096' } : {}) } });
  };
  const createContext = () => Object.freeze({
    grantable: grantable ?? (async () => ({ context: clone(context),
      media: [{ id: clip, pathname: 'croupier/media/clip.mp4', sha256: sha, size: 4096, contentType: 'video/mp4' }],
      assets: [{ id: layer, pathname: 'croupier/layers/bg.webp', sha256: layerSha, size: 2048, contentType: 'image/webp' }] })),
    async response() { counts.full++; return new Response('full clip', { status: 200 }); },
    async layerResponse() { counts.full++; return new Response('full layer', { status: 200 }); },
    async selection() { return {}; },
  });
  const helper = createSharedRoomPresentationAccess({ access, repository, withLockedRead, readPresentationLocked: async () => null,
    privateMedia, createContext, now: () => clock, ...(grantMs === undefined ? {} : { grantMs }), ...(grantLimit === undefined ? {} : { grantLimit }) });
  const binder = (headers = {}) => helper.withActiveRoomPresentation({ request: request('/api/presentation/shared-room/room-a/binding', headers), playerId, roomId,
    expected: { configVersion: 'config-a', windowId: 'window-a' } }, async () => ({ owner: 'web' }));
  const media = (kind = 'video', change = {}) => helper.withRoomMedia({ request: request(kind === 'video' ? clipPath : layerPath, change.headers),
    playerId, roomId, kind, mediaId: kind === 'video' ? clip : layer,
    presentationContext: kind === 'video' ? clone(context) : { operatorSlug: 'north', roomId, packageRevision: 7 }, ...change.args });
  return { helper, counts, room, binder, media, advance: ms => { clock += ms; }, block: () => { gate = deferred(); return gate; } };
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
    repository: { sharedTransaction() {} }, withLockedRead() {}, readPresentationLocked() {}, ...options });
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
