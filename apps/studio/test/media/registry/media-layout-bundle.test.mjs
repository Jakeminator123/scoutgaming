// Studios Vercel-bundle saknar media/layout.json och media/blob-index.json
// (outputFileTracingExcludes i apps/studio/next.config.mjs). tools/media-layout.mjs läser
// layoutfilen bara när readMediaLayout anropas, och Studios nativa medievägar skickar alltid
// Neons runtimeCatalog. Provet låser båda: importen läser ingen mediefil, och de nativa
// vägarna (metadata, publik media och borttagningens indexkontroll) fungerar
// när filerna saknas, utan att ens försöka läsa dem.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';

const repository = fileURLToPath(new URL('../../../../../', import.meta.url));
const watched = /(?:^|[\\/])media[\\/](?:layout\.json|blob-index\.json|catalog[\\/])/;
const touched = [];
let missing = false; // true: filerna finns inte, som i Vercel-bundeln.
const restore = [];
const absent = path => Object.assign(new Error(`ENOENT: no such file or directory, '${path}'`), { code: 'ENOENT', path });

function spy(target, names, asyncCall) {
  for (const name of names) {
    const original = target[name];
    restore.push(() => { target[name] = original; });
    target[name] = function (path, ...rest) {
      if (watched.test(String(path))) {
        touched.push(`${name} ${String(path).replaceAll('\\', '/').replace(/^.*\/media\//, 'media/')}`);
        if (missing) { if (asyncCall) return Promise.reject(absent(path)); throw absent(path); }
      }
      return original.call(this, path, ...rest);
    };
  }
}
spy(fs, ['lstatSync', 'statSync', 'readFileSync', 'existsSync', 'openSync', 'realpathSync', 'accessSync'], false);
spy(fsp, ['readFile', 'lstat', 'stat', 'open', 'realpath', 'access'], true);
syncBuiltinESMExports(); // Även `import { lstatSync } from 'node:fs'` ser spionerna.
test.after(() => { for (const undo of restore) undo(); syncBuiltinESMExports(); });

test('importing tools/media-layout.mjs and the Studio modules that use it reads no media file', async () => {
  const layout = await import('../../../../../tools/media-layout.mjs');
  for (const module of ['media-blob-index.mjs', 'studio-media-runtime.mjs',
    'studio-native-runtime.mjs', 'studio-render-persistence.mjs', 'studio-media-deletion.mjs']) await import(`../../../lib/${module}`);
  assert.deepEqual(touched, []);
  assert.equal(typeof layout.readMediaLayout, 'function', 'the reader exists for local tools and is only called on demand');
});

test('native Studio media paths serve from the Neon catalogue when the bundle has no layout or Blob index file', async () => {
  const { readRuntimeCatalogFixture } = await import('../../../../../test/fixtures/runtime-media-catalog.mjs');
  const { createStudioMediaRuntime } = await import('../../../lib/studio-media-runtime.mjs');
  const { createStudioMediaDeletion } = await import('../../../lib/studio-media-deletion.mjs');
  const { mediaBlobPath } = await import('../../../../../packages/studio-registry/server/private-media-contract.mjs');
  const { validateRuntimeMediaCatalog } = await import('../../../../../packages/studio-registry/server/runtime-catalog.mjs');
  const catalog = readRuntimeCatalogFixture(repository); // Testets eget underlag, läst före provet.
  // Provet äger sina exakta JSON-bytes även när produktkatalogen saknar publik JSON.
  const jsonPath = 'game/runtime/assets/bundle-fixture-config.json', publicUrl = '/assets/bundle-fixture-config.json';
  const jsonText = '{ "caption": "Bundle åäö", "version": 1 }\n';
  const sha256 = createHash('sha256').update(jsonText).digest('hex'), size = Buffer.byteLength(jsonText);
  const id = `${sha256.slice(0, 8)}-${sha256.slice(8, 12)}-${sha256.slice(12, 16)}-${sha256.slice(16, 20)}-${sha256.slice(20, 32)}`;
  catalog.layout.files.push({ path: jsonPath, legacyPath: 'web/public/assets/bundle-fixture-config.json', publicUrl, access: 'public', sha256, size });
  catalog.blobIndex.files.push({ logicalPath: jsonPath, id, sha256, size, access: 'public', legacyUrls: [publicUrl],
    storage: { provider: 'vercel-blob', pathname: mediaBlobPath('game/runtime/assets', id, sha256, 'json'), sha256, size, contentType: 'application/json' } });
  catalog.legacy.entries['media/' + jsonPath] = jsonText;
  validateRuntimeMediaCatalog(catalog);
  touched.length = 0; missing = true;
  try {
    const scope = { environment: 'media_layout_bundle_qa', workspaceId: 'croupier' };
    let reads = 0;
    const neon = { scope, listMedia: async () => [], readRuntimeCatalog: async () => { reads++; return { revision: 'a'.repeat(64), value: structuredClone(catalog) }; },
      readDocument: async name => name === 'administration' ? { revision: 'fixture', value: { tiers: {}, rooms: [], pitboss: {}, tournaments: [], voiceReview: {},
        genVerdicts: {}, genLandings: {}, legacyClipReview: { sourceSha256: 'a'.repeat(64), neverAgain: {} } } } : null };
    // Produktionen har fortfarande CROUPIER_MEDIA_BLOB_INDEX satt (docs/operations/ENVIRONMENT-VARIABLES.md); katalogen går före.
    const env = { BLOB_READ_WRITE_TOKEN: 'fixture-no-network', CROUPIER_MEDIA_BLOB_INDEX: '/var/task/media/blob-index.json' };
    const media = createStudioMediaRuntime({ repository: neon, scope, env, repositoryRoot: repository });
    const blobRows = new Map(catalog.blobIndex.files.map(row => [row.logicalPath, row]));
    const json = catalog.layout.files.find(row => row.path === jsonPath);
    const video = catalog.layout.files.find(row => row.access === 'public' && !row.path.endsWith('.json') && blobRows.get(row.path)?.access === 'public');
    assert.ok(json && video, 'the catalogue fixture has public metadata and public media');
    assert.deepEqual(await media.readMetadata(json.publicUrl.slice(1)), JSON.parse(catalog.legacy.entries['media/' + json.path]));
    const response = await media.publicMediaResponse(json.publicUrl, new Request('https://metadata.qa.invalid' + json.publicUrl));
    assert.equal(response.status, 200);
    assert.equal(await response.text(), jsonText, 'public metadata preserves the exact UTF-8 JSON bytes');
    assert.equal(await media.hasPublicMedia('media/' + video.path), true);
    assert.equal(await media.hasPublicMedia('media/unregistered/clip.mp4'), false);
    // Logical dealer checks require the scoped project; the physical queue reads the catalogue later.
    const readsBeforeDeletion=reads;
    const deletion = createStudioMediaDeletion({ repository: { ...neon, transaction: run => run() }, env });
    await assert.rejects(deletion.checkDealer({ dealerId: 'qa-dealer', expectedRevision: 'a'.repeat(64) }), { code: 'studio_conflict' });
    assert.equal(reads,readsBeforeDeletion,'logical deletion preflight needs no physical index');
    assert.deepEqual(touched, [], 'no native path tried to read media/layout.json or media/blob-index.json');
  } finally { missing = false; }
});
