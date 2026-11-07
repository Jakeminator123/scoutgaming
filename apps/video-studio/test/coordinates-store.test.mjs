// Koordinatlagret (lib/coordinates/store.mjs), som exportläget läser och snabblägets steg skriver genom.
// Filerna kommer från fixturen test/fixtures/studio-root; appen har inga koordinatfiler i Git.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coordinatePath, listCoordinates, loadCoordinate, saveCoordinate } from '../lib/coordinates/store.mjs';
import { isLocalRequest } from '../lib/coordinates/local-request.mjs';

const fixtures = fileURLToPath(new URL('./fixtures/studio-root/', import.meta.url));
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'video-studio-store-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'scoutgaming-video-studio' }));
  mkdirSync(join(root, 'coordinates', 'tables'), { recursive: true });
  cpSync(join(fixtures, 'coordinates', 'tables', 'olive-blackjack-v1.json'), join(root, 'coordinates', 'tables', 'olive-blackjack-v1.json'));
  return root;
}

test('koordinatfiler läses, valideras och sparas formaterade bara i sin typmapp', async t => {
  const root = fixture(t);
  const doc = await loadCoordinate('table', 'olive-blackjack-v1', { root });
  doc.layouts.desktop.placement.y = .5;
  await saveCoordinate('table', 'olive-blackjack-v1', doc, { root });
  const text = readFileSync(join(root, 'coordinates', 'tables', 'olive-blackjack-v1.json'), 'utf8');
  assert.equal(text, JSON.stringify(doc, null, 2) + '\n');
  assert.equal((await loadCoordinate('table', 'olive-blackjack-v1', { root })).layouts.desktop.placement.y, .5);
  const list = await listCoordinates('table', { root });
  assert.deepEqual(list.map(item => [item.id, item.error]), [['olive-blackjack-v1', null]]);
});

test('en typmapp som saknas ger en tom lista, inte ett fel (appen har inga koordinatfiler i Git)', async t => {
  const root = fixture(t);
  assert.deepEqual(await listCoordinates('scene', { root }), []);
  await assert.rejects(loadCoordinate('scene', 'finns-inte', { root }), err => err.statusCode === 404);
});

test('ogiltiga id, fel id i filen och ogiltig geometri skrivs aldrig', async t => {
  const root = fixture(t);
  const doc = await loadCoordinate('table', 'olive-blackjack-v1', { root });
  for (const id of ['../escape', '..', 'a/b', 'A', '']) assert.throws(() => coordinatePath('table', id, { root }), /Ogiltigt id/, id);
  await assert.rejects(saveCoordinate('table', 'other-v1', doc, { root }), /id i filen/);
  const broken = structuredClone(doc); broken.layouts.desktop.anchors.seats = [];
  await assert.rejects(saveCoordinate('table', 'olive-blackjack-v1', broken, { root }), err => err.statusCode === 422);
  await assert.rejects(loadCoordinate('table', 'missing-v1', { root }), err => err.statusCode === 404);
  await assert.rejects(saveCoordinate('nope', 'x', {}, { root }), err => err.statusCode === 404);
  assert.ok(!existsSync(join(root, 'coordinates', 'tables', 'other-v1.json')));
});

test('en scen sparas bara när dess delar finns', async t => {
  const root = fixture(t);
  const scene = { schemaVersion: 1, kind: 'scene', id: 'prov', background: 'palma-photo-front-v1', table: 'olive-blackjack-v1', chair: null, dealer: null };
  await assert.rejects(saveCoordinate('scene', 'prov', scene, { root }), /background: palma-photo-front-v1 finns inte/);
  mkdirSync(join(root, 'coordinates', 'backgrounds'), { recursive: true });
  cpSync(join(fixtures, 'coordinates', 'backgrounds', 'palma-photo-front-v1.json'), join(root, 'coordinates', 'backgrounds', 'palma-photo-front-v1.json'));
  await saveCoordinate('scene', 'prov', scene, { root });
  assert.equal((await loadCoordinate('scene', 'prov', { root })).table, 'olive-blackjack-v1');
});

test('lokala anrop: värd, ursprung och klientadress ska vara lokala', () => {
  const request = headers => ({ headers: new Headers(headers) });
  assert.ok(isLocalRequest(request({ host: '127.0.0.1:64690' })));
  assert.ok(isLocalRequest(request({ host: 'localhost:64690', origin: 'http://localhost:64690', 'x-forwarded-for': '::1' })));
  assert.ok(!isLocalRequest(request({ host: 'example.com' })));
  assert.ok(!isLocalRequest(request({ host: '127.0.0.1:64690', origin: 'https://evil.example' })));
  assert.ok(!isLocalRequest(request({ host: '127.0.0.1:64690', 'x-forwarded-for': '10.0.0.5' })));
  assert.ok(!isLocalRequest(request({ host: '127.0.0.1:64690', 'sec-fetch-site': 'cross-site' })));
  assert.ok(!isLocalRequest(request({ host: '127.0.0.1:64690', origin: 'null' })));
  assert.ok(!isLocalRequest(request({})));
});
