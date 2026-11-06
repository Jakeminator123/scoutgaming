// verifyCapturedMedia läser och hashar varje fryst klipps bytes (en kall server laddar ner dem). En publicering
// kontrollerar alla klipp i bolagets miljöer, så kontrollerna gick en i taget och tog emils-spelbolags publicering
// förbi routens gräns (6 nov 2026). Nu går några åt gången, med samma kontroll och samma vägran.
import test from 'node:test';
import assert from 'node:assert/strict';
import {RETAINED_BANK_VARIANTS,createRetainedStudioMedia} from '../../../../../packages/studio-registry/server/document-contract.mjs';
import {CAPTURED_MEDIA_CHECKS,createNeonVideoRegistry} from '../../../../../packages/studio-registry/server/registry-reader.mjs';

const scope = {environment:'captured-checks', workspaceId:'isolated'};
const records = RETAINED_BANK_VARIANTS.map(row => createRetainedStudioMedia(row.id));
// Samma klipp flera gånger: fler kontroller än som får gå samtidigt.
const preconditions = count => Array.from({length:count}, (_, index) => ({record:records[index % records.length]}));

function registryWith(check) {
  return createNeonVideoRegistry({repository:{scope, listMedia:async () => []}, scope, env:{BLOB_READ_WRITE_TOKEN:'fixture'},
    reader:{loadVideoRegistry:async () => { throw Error('not used'); }, getVideoResponse:async () => { throw Error('not used'); }},
    getPrivateMedia:check, isMediaConfigured:() => true});
}

test('captured clips are checked a few at a time, every one of them, with HEAD', async () => {
  let running = 0, most = 0;
  const seen = [];
  const registry = registryWith(async (storage, request) => {
    running++; most = Math.max(most, running);
    seen.push(storage.pathname); assert.equal(request.method, 'HEAD');
    await new Promise(resolve => setTimeout(resolve, 5));
    running--;
    return new Response(null, {status:200});
  });
  const count = CAPTURED_MEDIA_CHECKS * 3 + 1;
  await registry.verifyCapturedMedia(preconditions(count));
  assert.equal(seen.length, count, 'every clip is checked');
  assert.ok(most > 1, 'checks overlap');
  assert.ok(most <= CAPTURED_MEDIA_CHECKS, `at most ${CAPTURED_MEDIA_CHECKS} at once, saw ${most}`);
  await registry.verifyCapturedMedia([]);
});

test('time grows with clips divided by the parallel checks, not with every clip after another', async () => {
  const registry = registryWith(async () => { await new Promise(resolve => setTimeout(resolve, 40)); return new Response(null, {status:200}); });
  const count = CAPTURED_MEDIA_CHECKS * 4, started = performance.now();
  await registry.verifyCapturedMedia(preconditions(count));
  const elapsed = performance.now() - started;
  // En i taget vore count × 40 ms = 960 ms; sex åt gången ger omkring 160 ms.
  assert.ok(elapsed < count * 40 / 2, `took ${elapsed.toFixed(0)} ms for ${count} checks`);
});

test('one refused clip refuses the whole capture; no new check starts and the running ones finish first', async () => {
  let started = 0, finished = 0;
  const registry = registryWith(async () => {
    const index = started++;
    await new Promise(resolve => setTimeout(resolve, index === 0 ? 1 : 10));
    finished++;
    return new Response(null, {status:index === 0 ? 404 : 200});
  });
  const count = CAPTURED_MEDIA_CHECKS * 5;
  await assert.rejects(registry.verifyCapturedMedia(preconditions(count)), error => error.code === 'studio_media_storage_unavailable');
  assert.equal(finished, started, 'no check is left running');
  assert.ok(started < count, `stopped after ${started} of ${count}`);
});

test('a thrown check is thrown as it was, after the others finish', async () => {
  let started = 0, finished = 0;
  const failure = Object.assign(Error('provider'), {statusCode:503});
  const registry = registryWith(async () => {
    const index = started++;
    await new Promise(resolve => setTimeout(resolve, index === 0 ? 1 : 10));
    finished++;
    if (index === 0) throw failure;
    return new Response(null, {status:200});
  });
  await assert.rejects(registry.verifyCapturedMedia(preconditions(CAPTURED_MEDIA_CHECKS * 2)), error => error === failure);
  assert.equal(finished, started);
});

test('an invalid captured record is refused before any provider check', async () => {
  let checks = 0;
  const registry = registryWith(async () => { checks++; return new Response(null, {status:200}); });
  await assert.rejects(registry.verifyCapturedMedia([{record:records[0]}, {record:{...records[1], sha256:'0'.repeat(64)}}]));
  assert.equal(checks, 0);
});
