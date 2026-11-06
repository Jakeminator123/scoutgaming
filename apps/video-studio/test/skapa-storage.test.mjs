// Studions lager. Lokalt repots filer som tidigare; på Vercel privat Blob under croupier/skapa/ med
// etag för JSON, oföränderliga media, en verifierad cache och klienttokens för exakt en fil. Blob är en
// fejk i minnet: inget anrop når Vercel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MEDIA_INDEX_KEY, coordinateKey, isJsonKey, mediaExtension, mediaKey, parseKey, runwayKey } from '../lib/storage/keys.mjs';
import { createBlobStorage, createLocalStorage } from '../lib/storage/index.mjs';
import { blobTokenStore } from '../lib/storage/blob.mjs';
import { listCoordinates, readCoordinateEntry, sameEtag, saveCoordinateEntry } from '../lib/coordinates/store.mjs';
import { readMediaIndex, serveMedia, writeMediaIndexEntries } from '../lib/coordinates/media.mjs';
import { commitUpload, prepareUpload } from '../lib/media/uploads.mjs';
import { uploadMedia } from '../lib/media/upload-client.mjs';
import { planPush, pushMedia } from '../scripts/push-media.mjs';

const app = fileURLToPath(new URL('..', import.meta.url));
const TOKEN = 'vercel_blob_rw_abc123_EXAMPLEsecret';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(56, 7)]);

function temporary(t, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// @vercel/blob i minnet, med samma felklasser och resultatform som SDK:t. Som SDK:t ger get() etag ur
// ETag-huvudet (med citattecken) och put() etag ur svarets JSON (här utan).
// compressed: som lagret svarade 2026-11-06 på croupier/skapa/media/index.json. get() går via CDN:et och
// får för ett komprimerat svar den svaga formen W/"<etag>", medan put({ifMatch}) jämför starkt och bara
// godtar "<etag>".
function fakeBlob({ host = 'abc123.private.blob.vercel-storage.com', pageSize = 2, compressed = false } = {}) {
  const objects = new Map(), calls = [];
  let version = 0;
  class BlobNotFoundError extends Error {}
  class BlobPreconditionFailedError extends Error {}
  const url = key => `https://${host}/${key}`;
  const client = {
    BlobNotFoundError, BlobPreconditionFailedError,
    async get(key, options) {
      calls.push(['get', key, options]);
      const object = objects.get(key);
      if (!object) return null;
      // Som ett lager som inte honorerar Range: alltid hela objektet (test/media-stream.test.mjs prövar Range).
      const headers = new Headers(compressed ? { 'content-encoding': 'br' } : { 'content-length': String(object.bytes.length) });
      return { statusCode: 200, stream: new Blob([object.bytes]).stream(), headers, blob: { url: url(key), pathname: key, contentType: object.contentType, size: object.bytes.length, etag: `${compressed ? 'W/' : ''}"${object.etag}"` } };
    },
    async put(key, body, options) {
      calls.push(['put', key, options]);
      const existing = objects.get(key);
      if (options.ifMatch !== undefined) {
        const matches = existing && (compressed ? options.ifMatch === `"${existing.etag}"` : existing.etag === options.ifMatch.replace(/"/g, ''));
        if (!matches) throw new BlobPreconditionFailedError('precondition');
      }
      else if (options.allowOverwrite === false && existing) throw new Error('This blob already exists');
      const object = { bytes: Buffer.from(body), contentType: options.contentType, etag: `v${++version}` };
      objects.set(key, object);
      return { url: url(key), pathname: key, contentType: options.contentType, etag: object.etag };
    },
    async head(key) {
      calls.push(['head', key]);
      const object = objects.get(key);
      if (!object) throw new BlobNotFoundError('not found');
      return { pathname: key, size: object.bytes.length, contentType: object.contentType, etag: object.etag };
    },
    async list({ prefix, cursor }) {
      calls.push(['list', prefix, cursor ?? null]);
      const keys = [...objects.keys()].filter(key => key.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0, page = keys.slice(start, start + pageSize);
      return { blobs: page.map(key => ({ pathname: key, size: objects.get(key).bytes.length, etag: objects.get(key).etag, url: url(key) })), hasMore: start + pageSize < keys.length, cursor: String(start + pageSize) };
    },
  };
  return { objects, calls, client };
}
function blobStorage(t, blob = fakeBlob(), grants = []) {
  return createBlobStorage({ env: { BLOB_READ_WRITE_TOKEN: TOKEN }, client: async () => blob.client, cacheDir: temporary(t, 'skapa-cache-'), indexMaxAgeMs: 0,
    uploadClient: async () => ({ generateClientTokenFromReadWriteToken: async args => { grants.push(args); return 'client-token'; } }) });
}
const leaksToken = value => JSON.stringify(value ?? '').includes('EXAMPLEsecret');

test('nycklarna är strikta och ligger alltid under croupier/skapa/', () => {
  const hash = 'a'.repeat(64);
  assert.equal(mediaKey(hash, 'mp4'), `croupier/skapa/media/${hash}.mp4`);
  assert.equal(coordinateKey('table', 'olive-blackjack-v1'), 'croupier/skapa/coordinates/tables/olive-blackjack-v1.json');
  assert.equal(coordinateKey('tables', 'olive-blackjack-v1'), 'croupier/skapa/coordinates/tables/olive-blackjack-v1.json');
  assert.equal(runwayKey('20261105-120000-table-image-abcdef', 'request.json'), 'croupier/skapa/runway/2026-11-05/20261105-120000-table-image-abcdef/request.json');
  assert.deepEqual(parseKey(MEDIA_INDEX_KEY), { type: 'media-index' });
  assert.deepEqual(parseKey(`croupier/skapa/media/${hash}.webp`), { type: 'media', sha256: hash, ext: 'webp', contentType: 'image/webp' });
  for (const key of [`croupier/media/backgrounds/x/${hash}.webp`, `croupier/skapa/media/${hash.slice(1)}.mp4`, `croupier/skapa/media/${hash}.svg`, `croupier/skapa/media/${hash.toUpperCase()}.mp4`,
    'croupier/skapa/coordinates/tables/../x.json', 'croupier/skapa/coordinates/tables/A.json', 'croupier/skapa/coordinates/other/x.json', 'croupier/skapad/media/index.json', null]) {
    assert.equal(parseKey(key), null, String(key));
  }
  for (const bad of [() => mediaKey('x', 'mp4'), () => mediaKey(hash, 'svg'), () => coordinateKey('table', '../x'), () => coordinateKey('nope', 'x'), () => runwayKey('../x', 'a.json')]) assert.throws(bad);
  assert.equal(isJsonKey(coordinateKey('scene', 'x')), true);
  assert.equal(isJsonKey(mediaKey(hash, 'json')), false, 'en mediefil är aldrig ett JSON-dokument i lagret');
  assert.deepEqual(['backgrounds/x.WEBP', 'a/b.svg', '../x.png', 'x'].map(mediaExtension), ['webp', null, null, null]);
  assert.equal(blobTokenStore(TOKEN), 'abc123');
});

test('Blob-JSON: läses förbi CDN-cachen, skapas bara om den saknas och skrivs bara över i exakt rätt version', async t => {
  const blob = fakeBlob(), storage = blobStorage(t, blob);
  const key = coordinateKey('table', 'prov-v1');
  assert.equal(await storage.readJson(key), null);
  await assert.rejects(storage.writeJson(key, { id: 'prov-v1' }), error => error.statusCode === 428);
  const created = await storage.writeJson(key, { id: 'prov-v1', n: 1 }, { create: true });
  await assert.rejects(storage.writeJson(key, { id: 'prov-v1', n: 2 }, { create: true }), error => error.statusCode === 409);
  await assert.rejects(storage.writeJson(key, { id: 'prov-v1', n: 2 }, { ifMatch: '"gammal"' }), error => error.statusCode === 409);
  const updated = await storage.writeJson(key, { id: 'prov-v1', n: 2 }, { ifMatch: created.etag });
  assert.notEqual(updated.etag, created.etag);
  const read = await storage.readJson(key);
  assert.deepEqual([read.value, read.invalid, read.etag], [{ id: 'prov-v1', n: 2 }, false, `"${updated.etag}"`]);
  const gets = blob.calls.filter(call => call[0] === 'get');
  assert.ok(gets.every(([, , options]) => options.access === 'private' && options.useCache === false && options.token === TOKEN));
  const puts = blob.calls.filter(call => call[0] === 'put');
  assert.ok(puts.every(([, , options]) => options.access === 'private' && options.addRandomSuffix === false));
  assert.ok(puts.filter(([, , options]) => options.ifMatch).every(([, , options]) => options.allowOverwrite === undefined), 'ifMatch utan allowOverwrite');
  // Allt utanför studions egna JSON-nycklar nekas innan lagret anropas (produktens prefix prövas i keys-provet ovan).
  await assert.rejects(storage.readJson('croupier/skapad/index.json'), error => error.statusCode === 400);
  await assert.rejects(storage.writeJson(mediaKey('a'.repeat(64), 'json'), {}, { create: true }), error => error.statusCode === 400);
  // Ett svar från en annan värd än det privata lagret godtas aldrig.
  const foreign = blobStorage(t, Object.assign(fakeBlob({ host: 'abc123.public.blob.vercel-storage.com' })));
  await foreign.writeJson(key, {}, { create: true }).catch(() => {});
  await assert.rejects(foreign.readJson(key), error => error.statusCode === 503 && !leaksToken(error.message));
  // Utan token: 503 med en text som inte nämner något värde.
  const missing = createBlobStorage({ env: {}, client: async () => blob.client });
  await assert.rejects(missing.readJson(key), error => error.statusCode === 503 && error.code === 'skapa_storage_unavailable');
});

test('Blob-JSON: get svarar med svag etag (komprimerat svar); lagret lämnar ut den starka, som put({ifMatch}) kräver', async t => {
  const blob = fakeBlob({ compressed: true }), storage = blobStorage(t, blob);
  const key = coordinateKey('table', 'prov-v1');
  await storage.writeJson(key, { id: 'prov-v1', n: 1 }, { create: true });
  const read = await storage.readJson(key);
  assert.equal(read.etag, `"${blob.objects.get(key).etag}"`, 'readJson ger den starka formen, utan W/');
  await storage.writeJson(key, { id: 'prov-v1', n: 2 }, { ifMatch: read.etag });
  assert.deepEqual((await storage.readJson(key)).value, { id: 'prov-v1', n: 2 });
  // Låsningen är oförändrad: den lästa versionen är nu gammal och skriver inte över.
  await assert.rejects(storage.writeJson(key, { id: 'prov-v1', n: 3 }, { ifMatch: read.etag }), error => error.statusCode === 409 && error.code === 'storage_conflict');
  assert.deepEqual((await storage.readJson(key)).value, { id: 'prov-v1', n: 2 });
});

test('medieindexet skrivs när get svarar med svag etag (push-media fick 409 i alla tre försöken)', async t => {
  const blob = fakeBlob({ compressed: true }), storage = blobStorage(t, blob);
  const hash = 'a'.repeat(64), entry = { sha256: hash, expectedSha256: hash, bytes: 10, status: 'ok', source: null, coordinates: [] };
  const indexPuts = () => blob.calls.filter(([name, key]) => name === 'put' && key === MEDIA_INDEX_KEY);
  await writeMediaIndexEntries({ 'tables/a.png': entry }, { storage });
  await writeMediaIndexEntries({ 'tables/b.png': entry }, { storage });
  assert.deepEqual(Object.keys((await readMediaIndex({ storage })).files).sort(), ['tables/a.png', 'tables/b.png']);
  assert.deepEqual(indexPuts().map(([, , options]) => options.ifMatch), [undefined, '"v1"'], 'ett försök per skrivning, villkorat på den starka etagen');
  // En annan skrivare hinner före mellan läsning och skrivning: krock, ny läsning och sammanslagning, ingen överskrivning.
  let raced = false;
  await writeMediaIndexEntries(() => {
    if (!raced) {
      raced = true;
      const other = JSON.parse(blob.objects.get(MEDIA_INDEX_KEY).bytes);
      other.files['tables/annan.png'] = entry;
      blob.objects.set(MEDIA_INDEX_KEY, { bytes: Buffer.from(JSON.stringify(other)), contentType: 'application/json', etag: 'annan' });
    }
    return { 'tables/c.png': entry };
  }, { storage });
  assert.deepEqual(Object.keys((await readMediaIndex({ storage })).files).sort(), ['tables/a.png', 'tables/annan.png', 'tables/b.png', 'tables/c.png']);
  assert.deepEqual(indexPuts().slice(2).map(([, , options]) => options.ifMatch), ['"v2"', '"annan"']);
});

test('Blob-cachen (readMedia, inspectMedia): tar bort den äldst använda filen, aldrig en pågående hämtning eller en fil som läses', async t => {
  const blob = fakeBlob(), cacheDir = temporary(t, 'skapa-cache-');
  const storage = createBlobStorage({ env: { BLOB_READ_WRITE_TOKEN: TOKEN }, client: async () => blob.client, cacheDir, cacheLimit: 100, indexMaxAgeMs: 0 });
  const long = new Date(Date.now() - 10 * 60_000);
  const put = (name, at) => { const file = join(cacheDir, name); writeFileSync(file, Buffer.alloc(50)); if (at) utimesSync(file, at, at); return file; };
  const old = put(`${'b'.repeat(64)}.png`, long);
  const part = put(`${'c'.repeat(64)}.png.0f1e2d3c.part`, long); // en annan begärans hämtning
  const served = put(`${'d'.repeat(64)}.png`); // serverad nyss (mtime nu)
  const bytes = Buffer.concat([PNG, Buffer.from('0123456789')]), hash = sha(bytes), key = mediaKey(hash, 'png');
  await storage.putImmutable(key, bytes, { sha256: hash, size: bytes.length, contentType: 'image/png' });
  assert.deepEqual(await storage.readMedia({ key, sha256: hash, size: bytes.length, contentType: 'image/png' }), bytes);
  assert.deepEqual([existsSync(old), existsSync(part), existsSync(served)], [false, true, true]);
  // Medievägen (/api/media) använder inte cachen: den strömmar direkt ur Blob.
  await writeMediaIndexEntries({ 'tables/ny.png': { sha256: hash, expectedSha256: hash, bytes: bytes.length, status: 'ok', source: null, coordinates: [], key } }, { storage });
  const before = readdirSync(cacheDir).sort();
  const response = await serveMedia(new Request('https://x/'), 'tables/ny.png', { storage });
  assert.deepEqual([response.status, Buffer.from(await response.arrayBuffer())], [200, bytes]);
  assert.deepEqual(readdirSync(cacheDir).sort(), before);
});

test('Blob-media: oföränderliga, storleken mot indexet, strömmade med Range', async t => {
  const blob = fakeBlob(), storage = blobStorage(t, blob);
  const bytes = Buffer.concat([PNG, Buffer.from('0123456789')]), hash = sha(bytes), key = mediaKey(hash, 'png');
  assert.deepEqual(await storage.putImmutable(key, bytes, { sha256: hash, size: bytes.length, contentType: 'image/png' }), { created: true });
  assert.deepEqual(await storage.putImmutable(key, bytes, { sha256: hash, size: bytes.length, contentType: 'image/png' }), { created: false });
  await assert.rejects(storage.putImmutable(key, Buffer.from('annat'), { sha256: hash, size: bytes.length, contentType: 'image/png' }), error => error.statusCode === 409);
  assert.equal((await serveMedia(new Request('https://x/'), 'tables/prov.png', { storage })).status, 404, 'utan indexpost finns filen inte');
  await writeMediaIndexEntries({ 'tables/prov.png': { sha256: hash, expectedSha256: hash, bytes: bytes.length, status: 'ok', source: null, coordinates: [], key } }, { storage });
  const full = await serveMedia(new Request('https://x/'), 'tables/prov.png', { storage });
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('content-type'), 'image/png');
  assert.equal(full.headers.get('etag'), `"sha256-${hash}"`);
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), bytes);
  const part = await serveMedia(new Request('https://x/', { headers: { range: 'bytes=64-67' } }), 'tables/prov.png', { storage });
  assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, `bytes 64-67/${bytes.length}`, '0123']);
  const cached = await serveMedia(new Request('https://x/', { headers: { 'if-none-match': `"sha256-${hash}"` } }), 'tables/prov.png', { storage });
  assert.equal(cached.status, 304);
  assert.equal(blob.calls.filter(call => call[0] === 'get' && call[1] === key).length, 2, 'en hämtning per svar med byte; 304 utan Blob');
  assert.equal((await serveMedia(new Request('https://x/'), '../x.png', { storage })).status, 404);
  // Byte i lagret med en annan storlek än indexet serveras aldrig. sha256 kontrolleras när filen kommer in
  // (putImmutable ovan, uppladdningens commit), inte per begäran: nyckeln är innehållsadresserad.
  const other = Buffer.concat([PNG, Buffer.from('ABCDEFGHIJ')]), otherHash = sha(other), otherKey = mediaKey(otherHash, 'png');
  blob.objects.set(otherKey, { bytes: Buffer.concat([PNG, Buffer.from('xxxxxxxxxxxx')]), contentType: 'image/png', etag: '"x"' });
  await writeMediaIndexEntries({ 'tables/other.png': { sha256: otherHash, expectedSha256: otherHash, bytes: other.length, status: 'ok', source: null, coordinates: [] } }, { storage });
  const tampered = await serveMedia(new Request('https://x/'), 'tables/other.png', { storage });
  assert.equal(tampered.status, 409);
  assert.ok(!(await tampered.text()).includes('xxxx'));
});

test('klienttoken gäller exakt en nyckel, en typ och en storlek, utan överskrivning och högst 15 minuter', async t => {
  const grants = [], storage = blobStorage(t, fakeBlob(), grants), hash = 'b'.repeat(64), key = mediaKey(hash, 'mp4');
  const now = Date.now();
  assert.deepEqual(await storage.uploadGrant({ key, sha256: hash, size: 1000, contentType: 'video/mp4', validUntil: now + 60_000 }), { clientToken: 'client-token' });
  assert.deepEqual(grants, [{ token: TOKEN, pathname: key, allowedContentTypes: ['video/mp4'], maximumSizeInBytes: 1000, validUntil: now + 60_000, addRandomSuffix: false, allowOverwrite: false, cacheControlMaxAge: 60 }]);
  await assert.rejects(storage.uploadGrant({ key, sha256: hash, size: 1000, contentType: 'video/mp4', validUntil: now + 16 * 60_000 }), error => error.statusCode === 400);
  await assert.rejects(storage.uploadGrant({ key, sha256: hash, size: 1000, contentType: 'image/png', validUntil: now + 60_000 }), error => error.statusCode === 422);
  await assert.rejects(storage.uploadGrant({ key, sha256: hash, size: 600 * 1024 * 1024, contentType: 'video/mp4', validUntil: now + 60_000 }), error => error.statusCode === 422);
});

function repo(t) {
  const root = temporary(t, 'skapa-repo-');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'scoutgaming-video-studio' }));
  for (const [folder, id] of [['tables', 'olive-blackjack-v1'], ['backgrounds', 'palma-photo-front-v1']]) {
    mkdirSync(join(root, 'coordinates', folder), { recursive: true });
    cpSync(join(app, 'coordinates', folder, `${id}.json`), join(root, 'coordinates', folder, `${id}.json`));
  }
  return root;
}

test('koordinater på webben: repots filer är standardvärden, lagret vinner per id och sparning kräver rätt etag', async t => {
  const root = repo(t), blob = fakeBlob(), storage = blobStorage(t, blob), options = { root, storage };
  const repoFile = join(root, 'coordinates', 'tables', 'olive-blackjack-v1.json'), repoText = readFileSync(repoFile, 'utf8');
  const first = await readCoordinateEntry('table', 'olive-blackjack-v1', options);
  assert.equal(first.source, 'repo');
  const doc = structuredClone(first.doc); doc.layouts.desktop.placement.y = 0.5;
  await assert.rejects(saveCoordinateEntry('table', 'olive-blackjack-v1', doc, options), error => error.statusCode === 428);
  await assert.rejects(saveCoordinateEntry('table', 'olive-blackjack-v1', doc, { ...options, ifMatch: '"annan"' }), error => error.statusCode === 409);
  const saved = await saveCoordinateEntry('table', 'olive-blackjack-v1', doc, { ...options, ifMatch: first.etag });
  assert.equal(readFileSync(repoFile, 'utf8'), repoText, 'repots fil är skrivskyddad');
  assert.ok(blob.objects.has(coordinateKey('table', 'olive-blackjack-v1')));
  const second = await readCoordinateEntry('table', 'olive-blackjack-v1', options);
  assert.deepEqual([second.source, second.doc.layouts.desktop.placement.y], ['store', 0.5]);
  assert.ok(sameEtag(second.etag, saved.etag), 'läsningens etag (med citattecken) är samma version som skrivningens');
  assert.ok(sameEtag('W/"a"', 'a') && !sameEtag('"a"', '"b"') && !sameEtag(null, null));
  // Två flikar med samma version: den andra krockar i stället för att skriva över.
  await assert.rejects(saveCoordinateEntry('table', 'olive-blackjack-v1', doc, { ...options, ifMatch: first.etag }), error => error.statusCode === 409);
  doc.layouts.desktop.placement.y = 0.6;
  const third = await saveCoordinateEntry('table', 'olive-blackjack-v1', doc, { ...options, ifMatch: saved.etag });
  await assert.rejects(saveCoordinateEntry('table', 'olive-blackjack-v1', doc, { ...options, ifMatch: saved.etag }), error => error.statusCode === 409);
  // En ny fil som bara finns i lagret, och unionen i listningen.
  const fresh = { ...structuredClone(first.doc), id: 'rw-table-1234567890-v1' };
  await storage.writeJson(coordinateKey('table', fresh.id), fresh, { create: true });
  await storage.writeJson(coordinateKey('table', 'broken-v1'), { id: 'annat' }, { create: true });
  const items = await listCoordinates('table', options);
  assert.deepEqual(items.map(item => [item.id, item.source, item.error === null]), [['broken-v1', 'store', false], ['olive-blackjack-v1', 'store', true], ['rw-table-1234567890-v1', 'store', true]]);
  assert.ok(sameEtag(items.find(item => item.id === 'olive-blackjack-v1').etag, third.etag));
  // En scen godtas när dess delar finns i unionen, även en del som bara finns i lagret.
  const scene = { schemaVersion: 1, kind: 'scene', id: 'prov', background: 'palma-photo-front-v1', table: fresh.id, chair: null, dealer: null };
  const missingScene = await readCoordinateEntry('scene', 'prov', options).catch(error => error);
  assert.equal(missingScene.statusCode, 404);
  await assert.rejects(saveCoordinateEntry('scene', 'prov', { ...scene, table: 'finns-inte-v1' }, { ...options, ifMatch: '"x"' }), /finns inte/);
});

test('koordinater: klientens If-Match godtas svag eller stark, men bara för den version som ligger i lagret', async t => {
  assert.ok(sameEtag('W/"a"', '"a"') && !sameEtag('W/"a"', '"b"') && !sameEtag('W/"a"', 'W/"b"') && !sameEtag('W/', 'W/'));
  const root = repo(t), blob = fakeBlob({ compressed: true }), storage = blobStorage(t, blob), options = { root, storage };
  const id = 'olive-blackjack-v1', y = value => { const doc = structuredClone(first.doc); doc.layouts.desktop.placement.y = value; return doc; };
  const first = await readCoordinateEntry('table', id, options);
  await saveCoordinateEntry('table', id, y(0.5), { ...options, ifMatch: first.etag });
  const stored = await readCoordinateEntry('table', id, options);
  assert.equal(stored.source, 'store');
  assert.ok(!stored.etag.startsWith('W/'), 'etagen som går till klienten är stark');
  const second = await saveCoordinateEntry('table', id, y(0.6), { ...options, ifMatch: `W/${stored.etag}` });
  for (const stale of [`W/${stored.etag}`, stored.etag]) {
    await assert.rejects(saveCoordinateEntry('table', id, y(0.7), { ...options, ifMatch: stale }), error => error.statusCode === 409, stale);
  }
  await saveCoordinateEntry('table', id, y(0.8), { ...options, ifMatch: second.etag });
  assert.equal((await readCoordinateEntry('table', id, options)).doc.layouts.desktop.placement.y, 0.8);
  // Lokalt samma regel: den svaga formen av filens etag godtas, en gammal version inte.
  const localRoot = repo(t), local = { root: localRoot, storage: createLocalStorage({ root: localRoot }) };
  const before = await readCoordinateEntry('table', id, local);
  await saveCoordinateEntry('table', id, y(0.5), { ...local, ifMatch: `W/${before.etag}` });
  await assert.rejects(saveCoordinateEntry('table', id, y(0.6), { ...local, ifMatch: `W/${before.etag}` }), error => error.statusCode === 409);
});

test('koordinater lokalt: repots fil skrivs som tidigare, och en skickad etag som inte stämmer ger 409', async t => {
  const root = repo(t), storage = createLocalStorage({ root }), options = { root, storage };
  const file = join(root, 'coordinates', 'tables', 'olive-blackjack-v1.json');
  const first = await readCoordinateEntry('table', 'olive-blackjack-v1', options);
  const doc = structuredClone(first.doc); doc.layouts.desktop.placement.y = 0.5;
  const saved = await saveCoordinateEntry('table', 'olive-blackjack-v1', doc, { ...options, ifMatch: first.etag });
  assert.equal(readFileSync(file, 'utf8'), `${JSON.stringify(doc, null, 2)}\n`);
  await assert.rejects(saveCoordinateEntry('table', 'olive-blackjack-v1', doc, { ...options, ifMatch: first.etag }), error => error.statusCode === 409);
  doc.layouts.desktop.placement.y = 0.7;
  await saveCoordinateEntry('table', 'olive-blackjack-v1', doc, options);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).layouts.desktop.placement.y, 0.7, 'utan etag skrivs filen som förut');
  assert.equal((await listCoordinates('table', options))[0].etag === saved.etag, false);
  assert.equal(await readMediaIndex(options), null, 'inget index lokalt i provmappen');
  await assert.rejects(storage.uploadGrant({}), error => error.statusCode === 503);
});

test('uppladdning: klienttoken, återläsning med sha256 och första byten, och indexet med klientens mätning', async t => {
  const blob = fakeBlob(), storage = blobStorage(t, blob), started = Date.now(), now = () => started;
  const bytes = Buffer.concat([PNG, Buffer.from('bild')]), hash = sha(bytes), target = { path: 'backgrounds/ny-v1.png', sha256: hash, size: bytes.length, contentType: 'image/png' };
  const grant = await prepareUpload(target, { storage, now });
  assert.deepEqual(grant, { key: mediaKey(hash, 'png'), exists: false, clientToken: 'client-token', validUntil: now() + 15 * 60_000 });
  for (const body of [{ ...target, contentType: 'image/webp' }, { ...target, path: '../x.png' }, { ...target, path: 'x.svg', contentType: 'image/svg+xml' }, { ...target, sha256: 'x' }, { ...target, size: 1 }, { ...target, extra: 1 }]) {
    await assert.rejects(prepareUpload(body, { storage, now }), error => error.statusCode >= 400 && error.statusCode < 500, JSON.stringify(body));
  }
  await assert.rejects(commitUpload({ ...target, measured: {} }, { storage, now }), error => error.statusCode === 404, 'inget objekt uppladdat');
  blob.objects.set(grant.key, { bytes, contentType: 'image/png', etag: '"u1"' });
  const committed = await commitUpload({ ...target, measured: { width: 1920, height: 1080, fps: 'x', frames: -1 } }, { storage, now });
  assert.equal(committed.entry.measuredBy, 'client');
  assert.deepEqual([committed.entry.width, committed.entry.height, committed.entry.fps, committed.entry.frames, committed.entry.key], [1920, 1080, null, null, grant.key]);
  assert.equal((await readMediaIndex({ storage })).files['backgrounds/ny-v1.png'].sha256, hash);
  assert.deepEqual(await prepareUpload(target, { storage, now }), { key: grant.key, exists: true, clientToken: null, validUntil: null });
  // Samma sökväg med en annan fil skrivs inte över.
  const other = Buffer.concat([PNG, Buffer.from('annan')]), otherTarget = { ...target, sha256: sha(other), size: other.length };
  blob.objects.set(mediaKey(otherTarget.sha256, 'png'), { bytes: other, contentType: 'image/png', etag: '"u2"' });
  await assert.rejects(commitUpload({ ...otherTarget, measured: {} }, { storage, now }), error => error.statusCode === 409 && error.code === 'upload_path_taken');
  // Rätt sha256 men fel innehåll för typen nekas (415) och kommer aldrig in i indexet.
  const text = Buffer.from('det här är ingen png-bild alls, bara text'), textTarget = { path: 'backgrounds/falsk.png', sha256: sha(text), size: text.length, contentType: 'image/png' };
  blob.objects.set(mediaKey(textTarget.sha256, 'png'), { bytes: text, contentType: 'image/png', etag: '"u3"' });
  await assert.rejects(commitUpload({ ...textTarget, measured: {} }, { storage, now }), error => error.statusCode === 415);
  assert.equal((await readMediaIndex({ storage })).files['backgrounds/falsk.png'], undefined);
  // En post som ffprobe redan mätt behåller sin mätning.
  await writeMediaIndexEntries({ 'backgrounds/ny-v1.png': { ...committed.entry, width: 1919, measuredBy: 'ffprobe' } }, { storage });
  assert.equal((await commitUpload({ ...target, measured: { width: 1 } }, { storage, now })).entry.width, 1919);
  // Lokalt finns ingen uppladdning.
  await assert.rejects(prepareUpload(target, { storage: createLocalStorage({ root: app }) }), error => error.statusCode === 503 && error.code === 'upload_web_only');
});

test('webbläsarens uppladdning: fel fil nekas innan något skickas; annars token, put direkt till Blob och commit', async () => {
  const file = new File([Buffer.concat([PNG, Buffer.from('bild')])], 'ny-v1.png', { type: 'image/png' });
  const hash = sha(Buffer.from(await file.arrayBuffer()));
  const measure = async () => ({ sha256: hash, size: file.size, contentType: 'image/png', width: 10, height: 20, fps: null, frames: null, durationMs: null, hasAudio: null });
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([url, JSON.parse(init.body)]);
    const body = url.endsWith('/commit') ? { path: 'backgrounds/ny-v1.png', entry: { sha256: hash } } : { key: mediaKey(hash, 'png'), exists: false, clientToken: 'client-token' };
    return Response.json(body);
  };
  const puts = [];
  const putImpl = async (pathname, body, options) => { puts.push([pathname, options.token, options.access, options.contentType]); return { pathname }; };
  await assert.rejects(uploadMedia({ file, path: 'backgrounds/ny-v1.png', contentType: 'image/png', expectedSha256: 'c'.repeat(64) }, { measure, fetchImpl, putImpl }), /sha256/);
  assert.equal(calls.length, 0);
  const done = await uploadMedia({ file, path: 'backgrounds/ny-v1.png', contentType: 'image/png', expectedSha256: hash }, { measure, fetchImpl, putImpl });
  assert.equal(done.entry.sha256, hash);
  assert.deepEqual(calls.map(([url]) => url), ['/skapa/api/media/uploads', '/skapa/api/media/uploads/commit']);
  assert.deepEqual(calls[1][1].measured, { width: 10, height: 20, fps: null, frames: null, durationMs: null, hasAudio: null });
  assert.deepEqual(puts, [[mediaKey(hash, 'png'), 'client-token', 'private', 'image/png']]);
  // Ett mål med en annan nyckel än filens sha256 godtas inte.
  const wrong = async url => Response.json(url.endsWith('/commit') ? {} : { key: mediaKey('d'.repeat(64), 'png'), exists: false, clientToken: 't' });
  await assert.rejects(uploadMedia({ file, path: 'backgrounds/ny-v1.png', contentType: 'image/png' }, { measure, fetchImpl: wrong, putImpl }), /verifieras/);
});

test('push-media: planen kontrollerar sha256 och mäter med ffprobe; uppladdningen skriver indexet med measuredBy ffprobe', async t => {
  const root = temporary(t, 'skapa-push-');
  const media = join(root, 'workspace', 'media');
  mkdirSync(join(media, 'backgrounds'), { recursive: true });
  const good = Buffer.concat([PNG, Buffer.from('ok')]), stale = Buffer.concat([PNG, Buffer.from('ändrad')]);
  writeFileSync(join(media, 'backgrounds', 'a.png'), good);
  writeFileSync(join(media, 'backgrounds', 'b.png'), stale);
  writeFileSync(join(media, 'backgrounds', 'c.svg'), '<svg/>');
  writeFileSync(join(media, 'index.json'), JSON.stringify({ schemaVersion: 1, generatedAt: 'x', files: {
    'backgrounds/a.png': { sha256: sha(good), expectedSha256: sha(good), bytes: good.length, status: 'ok', source: 'palma:x', coordinates: ['backgrounds/a#media'] },
    'backgrounds/b.png': { sha256: sha(good), expectedSha256: sha(good), bytes: good.length, status: 'ok', source: null, coordinates: [] },
    'backgrounds/c.svg': { sha256: sha(Buffer.from('<svg/>')), status: 'ok', coordinates: [] },
    'backgrounds/d.png': { sha256: 'e'.repeat(64), status: 'missing', coordinates: [] },
  } }));
  const probe = async () => ({ streams: [{ codec_type: 'video', width: 1672, height: 941 }], format: {} });
  const plan = await planPush({ root, tools: { ffprobe: 'ffprobe' }, probe });
  assert.deepEqual(plan.rows.map(row => [row.path, row.key, row.entry.width, row.entry.measuredBy]), [['backgrounds/a.png', mediaKey(sha(good), 'png'), 1672, 'ffprobe']]);
  assert.deepEqual(plan.skipped.map(row => row.path).sort(), ['backgrounds/b.png', 'backgrounds/c.svg', 'backgrounds/d.png']);
  assert.equal((await planPush({ root, tools: {}, probe })).skipped.find(row => row.path === 'backgrounds/a.png').reason, 'ffprobe saknas i studio.local.json (tools.ffprobe)');
  const blob = fakeBlob(), storage = blobStorage(t, blob);
  const result = await pushMedia(plan, { storage, now: () => new Date('2026-11-05T12:00:00Z') });
  assert.deepEqual(result, { created: 1, existing: 0, indexed: 1, files: 1 });
  const index = await readMediaIndex({ storage });
  assert.deepEqual([index.files['backgrounds/a.png'].source, index.files['backgrounds/a.png'].coordinates, index.files['backgrounds/a.png'].measuredBy], ['palma:x', ['backgrounds/a#media'], 'ffprobe']);
  assert.deepEqual((await pushMedia(plan, { storage })).existing, 1, 'en andra körning laddar inte upp igen');
});
