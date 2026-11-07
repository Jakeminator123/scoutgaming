// Medievägen på webben (lib/storage/blob.mjs serveMedia och lib/storage/media-stream.mjs): intervallet
// strömmas ur Blob medan det läses, storleken kontrolleras mot indexet innan första byten, och
// webbläsaren får ETag, 304 och ett års cache för en adress med ?v=<sha256>. Blob är en fejk i minnet
// vars ström håller tillbaka allt efter första biten tills provet öppnar grinden: inget anrop når Vercel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBlobStorage } from '../lib/storage/blob.mjs';
import { MEDIA_INDEX_KEY, mediaKey } from '../lib/storage/keys.mjs';
import { etagMatches, parseContentRange, sliceStream } from '../lib/storage/media-stream.mjs';
import { handleMedia, mediaLogLine } from '../lib/coordinates/routes.mjs';

const TOKEN = 'vercel_blob_rw_abc123_EXAMPLEsecret';
const HOST = 'abc123.private.blob.vercel-storage.com';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
// 4 KiB där varje byte bär sin position (mod 251), så att ett förskjutet intervall syns direkt.
const VIDEO = Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 251));
const HASH = sha(VIDEO), KEY = mediaKey(HASH, 'mp4'), PATH = 'dealers/prov/clips/idle.mp4';
const ETAG = `"sha256-${HASH}"`;
const FIRST = 512; // fejkens första bit

const entry = (hash = HASH, bytes = VIDEO.length) => ({ sha256: hash, expectedSha256: hash, bytes, status: 'ok', source: null, coordinates: [], contentType: 'video/mp4', key: mediaKey(hash, 'mp4') });
const indexBytes = files => Buffer.from(JSON.stringify({ schemaVersion: 1, generatedAt: null, files }));

/** @vercel/blob:s get och head i minnet. `ranges: false` är ett lager som alltid svarar med hela objektet. */
function fakeBlob({ ranges = true, lengthHeader = true, encoding = null, open = false } = {}) {
  const objects = new Map([[KEY, VIDEO], [MEDIA_INDEX_KEY, indexBytes({ [PATH]: entry() })]]), calls = [];
  let release, ended = 0, indexHeld = null;
  const held = new Promise(resolve => { release = resolve; });
  if (open) release();
  class BlobNotFoundError extends Error {}
  const client = {
    BlobNotFoundError,
    async get(key, options) {
      calls.push({ key, options });
      if (key === MEDIA_INDEX_KEY && indexHeld) await indexHeld;
      const object = objects.get(key);
      if (!object) return null;
      const blob = { url: `https://${HOST}/${key}`, pathname: key, contentType: key === MEDIA_INDEX_KEY ? 'application/json' : 'video/mp4', etag: '"b1"' };
      if (key === MEDIA_INDEX_KEY) return { statusCode: 200, stream: new Blob([object]).stream(), headers: new Headers({ 'content-length': String(object.length) }), blob };
      const match = /^bytes=(\d+)-(\d+)$/.exec(options.headers?.range ?? '');
      const [start, end] = ranges && match ? [Number(match[1]), Number(match[2])] : [0, object.length - 1];
      const body = object.subarray(start, end + 1), headers = new Headers();
      if (lengthHeader) headers.set('content-length', String(body.length));
      if (ranges && match) headers.set('content-range', `bytes ${start}-${end}/${object.length}`);
      if (encoding) headers.set('content-encoding', encoding);
      const stream = new ReadableStream({
        start(controller) { controller.enqueue(new Uint8Array(body.subarray(0, FIRST))); },
        async pull(controller) {
          await held;
          if (body.length > FIRST) controller.enqueue(new Uint8Array(body.subarray(FIRST)));
          controller.close(); ended += 1;
        },
      });
      return { statusCode: 200, stream, headers, blob: { ...blob, size: body.length } };
    },
    async head(key) {
      calls.push({ key, head: true });
      const object = objects.get(key);
      if (!object) throw new BlobNotFoundError('not found');
      return { pathname: key, size: object.length, contentType: 'video/mp4', etag: '"b1"' };
    },
  };
  /** Håller nästa läsningar av indexet tills den returnerade funktionen anropas. */
  const holdIndex = () => { let open; indexHeld = new Promise(resolve => { open = resolve; }); return () => { indexHeld = null; open(); }; };
  return { client, calls, objects, release: () => release(), holdIndex, ended: () => ended, mediaGets: () => calls.filter(call => call.key !== MEDIA_INDEX_KEY && !call.head) };
}

function setup(t, options = {}, storageOptions = {}) {
  const blob = fakeBlob(options), cacheDir = mkdtempSync(join(tmpdir(), 'skapa-stream-'));
  t.after(() => rmSync(cacheDir, { recursive: true, force: true }));
  const storage = createBlobStorage({ env: { BLOB_READ_WRITE_TOKEN: TOKEN }, client: async () => blob.client, cacheDir, indexMaxAgeMs: 0, ...storageOptions });
  return { blob, storage, cacheDir };
}
const get = (headers = {}, query = '') => new Request(`https://www.scoutgaming.tech/studio/api/media/${PATH}${query}`, { headers });
async function readAll(reader, chunks = []) {
  for (;;) { const { done, value } = await reader.read(); if (done) return Buffer.concat(chunks); chunks.push(Buffer.from(value)); }
}

test('Range: 206 med exakt intervall, vidarebefordrat till Blob, och svaret börjar innan Blob skickat resten', async t => {
  const { blob, storage, cacheDir } = setup(t);
  const response = await storage.serveMedia(get({ range: 'bytes=100-1099' }), PATH);
  assert.equal(response.status, 206);
  assert.deepEqual(['content-range', 'content-length', 'accept-ranges', 'content-type', 'etag', 'cache-control', 'vary', 'x-content-type-options'].map(name => response.headers.get(name)),
    ['bytes 100-1099/4096', '1000', 'bytes', 'video/mp4', ETAG, 'private, no-cache', 'Cookie', 'nosniff']);
  const [call] = blob.mediaGets();
  assert.deepEqual([call.key, call.options.access, call.options.token, call.options.headers.range, call.options.headers['accept-encoding']], [KEY, 'private', TOKEN, 'bytes=100-1099', 'identity']);
  const reader = response.body.getReader(), first = await reader.read();
  assert.deepEqual(Buffer.from(first.value), VIDEO.subarray(100, 100 + FIRST), 'första biten kommer medan Blob håller resten');
  assert.equal(blob.ended(), 0, 'Blobs ström har inte tagit slut när första biten når webbläsaren');
  blob.release();
  assert.deepEqual(await readAll(reader, [Buffer.from(first.value)]), VIDEO.subarray(100, 1100));
  assert.deepEqual(readdirSync(cacheDir), [], 'ingenting skrivs till /tmp');
});

test('Blob utan Range: hela objektet strömmas och intervallet klipps ur strömmen medan den läses', async t => {
  const { blob, storage } = setup(t, { ranges: false });
  const response = await storage.serveMedia(get({ range: 'bytes=200-1199' }), PATH);
  assert.deepEqual([response.status, response.headers.get('content-range'), response.headers.get('content-length')], [206, 'bytes 200-1199/4096', '1000']);
  const reader = response.body.getReader(), first = await reader.read();
  assert.deepEqual(Buffer.from(first.value), VIDEO.subarray(200, FIRST));
  assert.equal(blob.ended(), 0);
  blob.release();
  assert.deepEqual(await readAll(reader, [Buffer.from(first.value)]), VIDEO.subarray(200, 1200));
});

test('utan Range: 200 med hela filen; bytes=0- ger 206 och hämtar hela objektet utan Range mot Blob', async t => {
  const { blob, storage } = setup(t, { open: true });
  const full = await storage.serveMedia(get(), PATH);
  assert.deepEqual([full.status, full.headers.get('content-length'), full.headers.get('content-range')], [200, '4096', null]);
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), VIDEO);
  const open = await storage.serveMedia(get({ range: 'bytes=0-' }), PATH);
  assert.deepEqual([open.status, open.headers.get('content-range'), open.headers.get('content-length')], [206, 'bytes 0-4095/4096', '4096']);
  assert.deepEqual(Buffer.from(await open.arrayBuffer()), VIDEO);
  const tail = await storage.serveMedia(get({ range: 'bytes=-96' }), PATH);
  assert.deepEqual([tail.status, tail.headers.get('content-range'), Buffer.from(await tail.arrayBuffer())], [206, 'bytes 4000-4095/4096', VIDEO.subarray(4000)]);
  assert.deepEqual(blob.mediaGets().map(call => call.options.headers.range ?? null), [null, null, 'bytes=4000-4095']);
});

test('webbläsarcache: ?v=<sha256> ett år immutable, annars revalidering; If-None-Match ger 304 utan Blob', async t => {
  const { blob, storage } = setup(t, { open: true });
  const versioned = await storage.serveMedia(get({}, `?v=${HASH}`), PATH);
  assert.deepEqual([versioned.status, versioned.headers.get('cache-control'), versioned.headers.get('etag'), versioned.headers.get('vary')], [200, 'private, max-age=31536000, immutable', ETAG, 'Cookie']);
  await versioned.arrayBuffer();
  const other = await storage.serveMedia(get({}, `?v=${'0'.repeat(64)}`), PATH);
  assert.equal(other.headers.get('cache-control'), 'private, no-cache', 'en annan version än indexets cachas aldrig som oföränderlig');
  await other.arrayBuffer();
  const gets = blob.mediaGets().length;
  for (const tag of [ETAG, `W/${ETAG}`, `"annan", ${ETAG}`]) {
    const cached = await storage.serveMedia(get({ 'if-none-match': tag, range: 'bytes=0-' }, `?v=${HASH}`), PATH);
    assert.deepEqual([cached.status, cached.headers.get('etag'), cached.headers.get('cache-control'), cached.body], [304, ETAG, 'private, max-age=31536000, immutable', null], tag);
  }
  assert.equal((await storage.serveMedia(get({ 'if-none-match': '"sha256-annan"' }), PATH)).status, 200);
  assert.equal(blob.mediaGets().length, gets + 1, '304 hämtar ingenting ur Blob');
});

test('404: sökvägen saknas i indexet, eller objektet saknas i lagret', async t => {
  const { blob, storage } = setup(t, { open: true });
  const unknown = await storage.serveMedia(new Request('https://x/'), 'dealers/prov/clips/annan.mp4');
  assert.equal(unknown.status, 404);
  assert.equal(blob.mediaGets().length, 0, 'utan indexpost frågas inte lagret');
  blob.objects.delete(KEY);
  const gone = await storage.serveMedia(get({ range: 'bytes=0-' }), PATH);
  assert.deepEqual([gone.status, gone.headers.get('cache-control'), await gone.text()], [404, 'no-store', 'Mediefilen saknas i lagret']);
  assert.equal((await storage.serveMedia(new Request('https://x/', { method: 'HEAD' }), PATH, { head: true })).status, 404);
});

test('storleksfel mot indexet: 409 innan någon byte skickas, med och utan Range', async t => {
  const { blob, storage } = setup(t, { open: true });
  blob.objects.set(KEY, Buffer.concat([VIDEO, Buffer.from('överskott')]));
  for (const headers of [{}, { range: 'bytes=0-' }, { range: 'bytes=10-19' }]) {
    const response = await storage.serveMedia(get(headers), PATH);
    assert.deepEqual([response.status, response.headers.get('cache-control'), await response.text()], [409, 'no-store', 'Mediefilen kunde inte läsas'], JSON.stringify(headers));
  }
  const head = await storage.serveMedia(new Request('https://x/', { method: 'HEAD' }), PATH, { head: true });
  assert.equal(head.status, 409);
  // Ett kortare objekt som Range inte når fram i: Blob svarar 416, det blir 503 utan byte.
  blob.client.get = async () => { throw new Error('Failed to fetch blob: 416'); };
  assert.equal((await storage.serveMedia(get({ range: 'bytes=4000-4095' }), PATH)).status, 503);
});

test('utan längd från Blob (komprimerat): strömmen bryts innan något utöver indexets storlek skickas', async t => {
  const { blob, storage } = setup(t, { open: true, encoding: 'gzip' });
  blob.objects.set(KEY, Buffer.concat([VIDEO, Buffer.alloc(100, 7)]));
  const response = await storage.serveMedia(get(), PATH);
  assert.equal(response.status, 200);
  const reader = response.body.getReader(), received = [];
  await assert.rejects(readAll(reader, received), error => error.statusCode === 409);
  assert.ok(Buffer.concat(received).length <= VIDEO.length, 'aldrig fler byte än indexet anger');
  // Rätt storlek utan längd går igenom.
  blob.objects.set(KEY, VIDEO);
  assert.deepEqual(Buffer.from(await (await storage.serveMedia(get(), PATH)).arrayBuffer()), VIDEO);
});

test('HEAD utan att hämta byte; If-Range med en annan validator ger hela filen; ogiltigt intervall 416', async t => {
  const { blob, storage } = setup(t, { open: true });
  const head = await storage.serveMedia(new Request('https://x/', { method: 'HEAD', headers: { range: 'bytes=10-19' } }), PATH, { head: true });
  assert.deepEqual([head.status, head.headers.get('content-length'), head.headers.get('content-range'), head.body], [206, '10', 'bytes 10-19/4096', null]);
  assert.equal(blob.mediaGets().length, 0);
  const stale = await storage.serveMedia(get({ range: 'bytes=10-19', 'if-range': '"sha256-annan"' }), PATH);
  assert.deepEqual([stale.status, stale.headers.get('content-length')], [200, '4096']);
  await stale.arrayBuffer();
  const same = await storage.serveMedia(get({ range: 'bytes=10-19', 'if-range': ETAG }), PATH);
  assert.deepEqual([same.status, Buffer.from(await same.arrayBuffer())], [206, VIDEO.subarray(10, 20)]);
  for (const range of ['bytes=5000-5100', 'bytes=0-1,4-5', 'items=0-1']) {
    const refused = await storage.serveMedia(get({ range }), PATH);
    assert.deepEqual([refused.status, refused.headers.get('content-range')], [416, 'bytes */4096'], range);
  }
});

test('medieindexet: en läsning åt gången, och ett gammalt index används medan ett nytt läses utom när sökvägen saknas', async t => {
  let clock = 1_000_000;
  const { blob, storage } = setup(t, { open: true }, { indexMaxAgeMs: 10_000, now: () => clock });
  const indexReads = () => blob.calls.filter(call => call.key === MEDIA_INDEX_KEY).length;
  const responses = await Promise.all([storage.serveMedia(get(), PATH), storage.serveMedia(get({ range: 'bytes=0-9' }), PATH)]);
  await Promise.all(responses.map(response => response.arrayBuffer()));
  assert.equal(indexReads(), 1, 'två samtidiga begäran läser indexet en gång');
  clock += 5_000;
  await (await storage.serveMedia(get(), PATH)).arrayBuffer();
  assert.equal(indexReads(), 1, 'inom tio sekunder läses det inte igen');
  // En ny fil läggs i indexet av en annan instans; det här indexet är gammalt (men inte för gammalt).
  const added = Buffer.from(VIDEO).reverse(), addedHash = sha(added);
  blob.objects.set(mediaKey(addedHash, 'mp4'), added);
  blob.objects.set(MEDIA_INDEX_KEY, indexBytes({ [PATH]: entry(), 'dealers/prov/clips/ny.mp4': entry(addedHash) }));
  clock += 10_000;
  // Den nya sökvägen saknas i det gamla indexet: det nya läses innan svaret, aldrig ett felaktigt 404.
  const fresh = await storage.serveMedia(new Request('https://x/'), 'dealers/prov/clips/ny.mp4');
  assert.deepEqual([fresh.status, Buffer.from(await fresh.arrayBuffer())], [200, added]);
  assert.equal(indexReads(), 2);
  // En känd sökväg i ett gammalt index serveras direkt, medan det nya läses (läsningen hålls här).
  clock += 15_000;
  const open = blob.holdIndex();
  const known = await storage.serveMedia(get(), PATH);
  assert.deepEqual([known.status, Buffer.from(await known.arrayBuffer())], [200, VIDEO], 'svaret väntade inte på indexet');
  assert.equal(indexReads(), 3, 'det nya indexet läses i bakgrunden');
  open();
  // Efter en skrivning (invalidateIndex) läses indexet om innan nästa svar.
  storage.invalidateIndex();
  await (await storage.serveMedia(get(), PATH)).arrayBuffer();
  assert.equal(indexReads(), 4);
});

test('Content-Length ur indexet på 200, 206 och HEAD, med och utan Range hos Blob', async t => {
  for (const ranges of [true, false]) {
    const { storage } = setup(t, { open: true, ranges });
    const head = request => storage.serveMedia(request, PATH, { head: true });
    const cases = [
      [await storage.serveMedia(get(), PATH), 200, '4096'],
      [await storage.serveMedia(get({ range: 'bytes=0-' }), PATH), 206, '4096'],
      [await storage.serveMedia(get({ range: 'bytes=10-19' }), PATH), 206, '10'],
      [await head(new Request('https://x/', { method: 'HEAD' })), 200, '4096'],
      [await head(new Request('https://x/', { method: 'HEAD', headers: { range: 'bytes=4000-' } })), 206, '96'],
    ];
    for (const [index, [response, status, length]] of cases.entries()) {
      assert.deepEqual([response.status, response.headers.get('content-length')], [status, length], `ranges=${ranges} fall ${index}`);
      const body = response.body ? Buffer.from(await response.arrayBuffer()) : null;
      if (body) assert.equal(String(body.length), length, 'Content-Length stämmer med byten som skickas');
    }
  }
});

test('loggraden per mediesvar: status, ms, sha-prefix och Range, aldrig sökväg, kaka eller frågesträng', async t => {
  const { storage } = setup(t, { open: true });
  const ORIGIN = 'https://www.scoutgaming.tech', env = { VERCEL: '1' };
  const session = { configuration: () => ({ publicOrigin: ORIGIN }), async authorize() { return { role: 'admin' }; } };
  const lines = [];
  let clock = 0;
  const request = (headers = {}, query = `?v=${HASH}`) => new Request(`${ORIGIN}/studio/api/media/${PATH}${query}`, { headers: { 'sec-fetch-site': 'same-origin', cookie: 'bo_jwt=HEMLIG-KAKA', ...headers } });
  const serve = async (req, segments = PATH.split('/'), extra = {}) => {
    const response = await handleMedia(req, segments, { env, session, storage, log: line => lines.push(JSON.parse(line)), now: () => (clock += 7), ...extra });
    await response.arrayBuffer().catch(() => {});
    return response;
  };
  await serve(request());
  await serve(request({ range: 'bytes=0-' }));
  await serve(request({ 'if-none-match': ETAG }));
  await serve(request(), ['dealers', 'prov', 'clips', 'saknas.mp4']);
  await serve(request({ 'sec-fetch-site': 'cross-site' }));
  await serve(new Request('https://x/', { method: 'HEAD', headers: { 'sec-fetch-site': 'same-origin' } }), PATH.split('/'), { head: true });
  const sha = HASH.slice(0, 12);
  assert.deepEqual(lines.map(line => [line.event, line.method, line.status, line.kind, line.sha, line.range, line.ms]), [
    ['skapa_media', 'GET', 200, '200', sha, false, 7],
    ['skapa_media', 'GET', 206, '206', sha, true, 7],
    ['skapa_media', 'GET', 304, '304', sha, false, 7],
    ['skapa_media', 'GET', 404, '4xx', null, false, 7],
    ['skapa_media', 'GET', 403, '4xx', null, false, 7],
    ['skapa_media', 'HEAD', 200, '200', sha, false, 7],
  ]);
  const text = JSON.stringify(lines);
  for (const secret of ['HEMLIG-KAKA', 'dealers/', PATH, HASH, '?v=', TOKEN]) assert.ok(!text.includes(secret), secret);
  assert.equal(mediaLogLine(new Request('https://x/'), new Response(null, { status: 503 }), -3), JSON.stringify({ event: 'skapa_media', method: 'GET', status: 503, kind: '5xx', ms: 0, sha: null, range: false }));
  // Utan log: en rad via console.log på Vercel, ingen lokalt.
  const original = console.log, printed = [];
  console.log = line => printed.push(line);
  try {
    await (await handleMedia(request(), PATH.split('/'), { env, session, storage })).arrayBuffer();
    const localRequest = new Request(`http://127.0.0.1:64690/studio/api/media/${PATH}`, { headers: { host: '127.0.0.1:64690', 'x-forwarded-for': '127.0.0.1' } });
    await (await handleMedia(localRequest, PATH.split('/'), { env: {}, storage })).arrayBuffer();
  } finally { console.log = original; }
  assert.equal(printed.length, 1);
  assert.equal(JSON.parse(printed[0]).status, 200);
});

test('media-stream: intervall över bitgränser, för kort källa, för lång källa och huvudena', async () => {
  const source = (...chunks) => new ReadableStream({ start(controller) { for (const chunk of chunks) controller.enqueue(new Uint8Array(chunk)); controller.close(); } });
  const read = stream => new Response(stream).arrayBuffer().then(Buffer.from);
  assert.deepEqual(await read(sliceStream(source([0, 1, 2], [3, 4, 5], [6, 7]), { skip: 2, take: 4 })), Buffer.from([2, 3, 4, 5]));
  assert.deepEqual(await read(sliceStream(source([0, 1, 2]), { skip: 0, take: 3, exactEnd: true })), Buffer.from([0, 1, 2]));
  await assert.rejects(read(sliceStream(source([0, 1]), { skip: 0, take: 3, tooShort: () => new Error('kort') })), /kort/);
  await assert.rejects(read(sliceStream(source([0, 1, 2], [3]), { skip: 0, take: 3, exactEnd: true, tooLarge: () => new Error('lång') })), /lång/);
  assert.deepEqual(parseContentRange('bytes 10-19/4096'), { start: 10, end: 19, total: 4096 });
  for (const bad of ['bytes */4096', 'bytes 20-10/4096', 'bytes 0-4096/4096', null]) assert.equal(parseContentRange(bad), null, String(bad));
  assert.ok(etagMatches('*', '"a"') && etagMatches('W/"a"', '"a"') && !etagMatches('"b"', '"a"') && !etagMatches(null, '"a"'));
});
