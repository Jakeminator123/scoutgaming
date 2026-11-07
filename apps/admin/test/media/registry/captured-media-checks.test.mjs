// verifyCapturedMedia kontrollerar varje fryst klipp hos Blob före publicering. Förr hämtades och hashades
// varje klipp; emils-spelbolag (≈ 655 MB klipp) fyllde funktionens /tmp och nådde routens gräns (6–7 nov 2026).
// Nu läses bara providerns metadata (checkPrivateMedia), några åt gången, med samma vägran.
import test from 'node:test';
import assert from 'node:assert/strict';
import {CAPTURED_MEDIA_CHECKS,createNeonVideoRegistry} from '../../../../../packages/studio-registry/server/registry-reader.mjs';
import {unpublishedMediaPreconditions} from '../../../../../packages/presentation/server/frozen-presentation-capture.mjs';

const scope = {environment:'captured-checks', workspaceId:'isolated'};
const upload = index => {
  const id = `00000000-0000-4000-8000-0000000003${String(index).padStart(2,'0')}`, sha256 = 'bcdef9'[index].repeat(64);
  return {id, sha256, size:32, contentType:'video/mp4', pathname:`croupier/media/dealers/nora/review/uploads/${id}/${sha256}.mp4`,
    classification:{dealerId:'nora', eventId:'idle.ready', kind:'idle', role:'alternative', situation:'', label:`Klipp ${index+1}`, notes:''}};
};
const records = Array.from({length:6}, (_, index) => upload(index));
// Samma klipp flera gånger: fler kontroller än som får gå samtidigt.
const preconditions = count => Array.from({length:count}, (_, index) => ({record:records[index % records.length]}));

function registryWith(check) {
  return createNeonVideoRegistry({repository:{scope, listMedia:async () => []}, scope, env:{BLOB_READ_WRITE_TOKEN:'fixture'},
    reader:{loadVideoRegistry:async () => { throw Error('not used'); }, getVideoResponse:async () => { throw Error('not used'); }},
    checkPrivateMedia:check, isMediaConfigured:() => true});
}

test('the registry requires the metadata check port', () => {
  assert.throws(() => registryWith(undefined), TypeError);
});

test('captured clips are checked a few at a time, every one of them, by metadata with the exact stored reference', async () => {
  let running = 0, most = 0;
  const seen = [];
  const registry = registryWith(async (storage, options) => {
    running++; most = Math.max(most, running);
    const record = records.find(row => row.pathname === storage.pathname);
    assert.deepEqual(storage, {provider:'vercel-blob', pathname:record.pathname, sha256:record.sha256, size:record.size, contentType:record.contentType});
    assert.equal(options.env.BLOB_READ_WRITE_TOKEN, 'fixture');
    seen.push(storage.pathname);
    await new Promise(resolve => setTimeout(resolve, 5));
    running--;
    return 200;
  });
  const count = CAPTURED_MEDIA_CHECKS * 3 + 1;
  await registry.verifyCapturedMedia(preconditions(count));
  assert.equal(seen.length, count, 'every clip is checked');
  assert.ok(most > 1, 'checks overlap');
  assert.ok(most <= CAPTURED_MEDIA_CHECKS, `at most ${CAPTURED_MEDIA_CHECKS} at once, saw ${most}`);
  await registry.verifyCapturedMedia([]);
});

test('time grows with clips divided by the parallel checks, not with every clip after another', async () => {
  const registry = registryWith(async () => { await new Promise(resolve => setTimeout(resolve, 40)); return 200; });
  const count = CAPTURED_MEDIA_CHECKS * 4, started = performance.now();
  await registry.verifyCapturedMedia(preconditions(count));
  const elapsed = performance.now() - started;
  // En i taget vore count × 40 ms = 960 ms; sex åt gången ger omkring 160 ms.
  assert.ok(elapsed < count * 40 / 2, `took ${elapsed.toFixed(0)} ms for ${count} checks`);
});

test('one refused clip (missing, wrong size or provider error) refuses the whole capture; no new check starts and the running ones finish first', async () => {
  for (const refusal of [404, 409, 503]) {
    let started = 0, finished = 0;
    const registry = registryWith(async () => {
      const index = started++;
      await new Promise(resolve => setTimeout(resolve, index === 0 ? 1 : 10));
      finished++;
      return index === 0 ? refusal : 200;
    });
    const count = CAPTURED_MEDIA_CHECKS * 5;
    await assert.rejects(registry.verifyCapturedMedia(preconditions(count)), error => error.code === 'studio_media_storage_unavailable');
    assert.equal(finished, started, 'no check is left running');
    assert.ok(started < count, `stopped after ${started} of ${count}`);
  }
});

test('a thrown check is thrown as it was, after the others finish', async () => {
  let started = 0, finished = 0;
  const failure = Object.assign(Error('provider'), {statusCode:503});
  const registry = registryWith(async () => {
    const index = started++;
    await new Promise(resolve => setTimeout(resolve, index === 0 ? 1 : 10));
    finished++;
    if (index === 0) throw failure;
    return 200;
  });
  await assert.rejects(registry.verifyCapturedMedia(preconditions(CAPTURED_MEDIA_CHECKS * 2)), error => error === failure);
  assert.equal(finished, started);
});

test('an invalid captured record is refused before any provider check', async () => {
  let checks = 0;
  const registry = registryWith(async () => { checks++; return 200; });
  await assert.rejects(registry.verifyCapturedMedia([{record:records[0]}, {record:{...records[1], sha256:'0'.repeat(64)}}]));
  assert.equal(checks, 0);
});

test('only clips the live package does not already carry go to the provider check', () => {
  const [published, idle, roulette, start, fresh] = records;
  const previous = {playback:{media:[published]}, registeredDealers:[{id:'dealer', idle, rouletteIdle:{base:roulette, variants:[]}, rouletteStart:{clip:start}}]};
  const all = [published, idle, roulette, start, fresh].map(record => ({id:record.id, revision:'r', record}));
  assert.deepEqual(unpublishedMediaPreconditions(all, previous).map(row => row.id), [fresh.id]);
  // Ändrad klassning av samma objekt kontrolleras inte igen; ett annat objekt (annan sökväg eller storlek) gör det.
  const relabelled = {...published, classification:{...published.classification, label:'Ny etikett'}};
  assert.deepEqual(unpublishedMediaPreconditions([{id:published.id, record:relabelled}], previous), []);
  for (const changed of [{...published, size:published.size + 1}, {...published, pathname:fresh.pathname}])
    assert.equal(unpublishedMediaPreconditions([{id:published.id, record:changed}], previous).length, 1);
  // Inget levande paket: allt kontrolleras.
  assert.equal(unpublishedMediaPreconditions(all, null).length, all.length);
});
