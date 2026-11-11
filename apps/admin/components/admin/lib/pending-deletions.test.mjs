import test from 'node:test';
import assert from 'node:assert/strict';
import { CLEANUP_PATH, cleanupHeld, cleanupSettled, holdCleanup, pendingCount, pendingSummary, runCleanup, waitingText } from './pending-deletions.mjs';
import { createDeletionClient } from './deletion.mjs';
import { checkDealerMaterialRemoval } from '../scene-archive.mjs';

// Ta bort går före städningen (Jakob 11 november 2026): en Ta bort som skickades medan en städkörning pågick kunde nekas.
// En öppen dialog håller nya körningar borta (skalet hoppar över sin tur), och kontrollen och borttagningen väntar på en
// körning som redan pågår innan de skickas.
test('Ta bort går före: en öppen dialog håller städningen borta, och kontroll och borttagning väntar på en pågående körning', async () => {
  const order = [];
  let finish;
  const answer = { ok: true, status: 200, json: async () => ({ materials: [], clips: 0 }) };
  const running = runCleanup(undefined, async () => { order.push('städning'); await new Promise(resolve => { finish = resolve; }); order.push('städning klar'); return answer; });
  const release = holdCleanup(), again = holdCleanup();
  assert.equal(cleanupHeld(), true, 'skalet startar ingen ny körning');
  const room = { id: 'bord-1', operatorId: 'nordic' }, token = 'a'.repeat(64);
  const check = { kind: 'room', id: 'bord-1', name: 'Bord 1', allowed: true, requires: [], keeps: [], token, affects: {} };
  const client = createDeletionClient({ fetchImpl: async path => { order.push(path.endsWith('-check') ? 'kontroll' : 'borttagning');
    return { ok: true, status: 200, json: async () => path.endsWith('-check') ? check : { ok: true, deleted: { kind: 'room', id: 'bord-1' } } }; } });
  const checked = client.check('room', room);
  const material = checkDealerMaterialRemoval({ dealerId: 'vera', materialId: 'm1' }, async () => { order.push('dealermaterial'); return { ok: true, json: async () => ({ requires: [], archive: [], token }) }; });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(order, ['städning'], 'inget skickas medan städningen pågår');
  finish();
  await running; await client.remove('room', room, await checked); await material;
  assert.deepEqual(order.slice(0, 2), ['städning', 'städning klar']);
  assert.deepEqual(order.slice(2).sort(), ['borttagning', 'dealermaterial', 'kontroll']);
  release(); release();
  assert.equal(cleanupHeld(), true, 'ett släpp räknas en gång');
  again();
  assert.equal(cleanupHeld(), false);
  // Ingen körning: inget väntar. En körning som aldrig blir klar hindrar inte Ta bort längre än gränsen.
  const started = Date.now(); await cleanupSettled(); assert.ok(Date.now() - started < 50);
  void runCleanup(undefined, () => new Promise(() => {}));
  await cleanupSettled(30);
});

// Väntande raderingar: skalet kör cleanup, Material visar varför. Provet byter fetch och läser bara texterna.
test('cleanup skickar ett tomt anrop eller bara filens id och läser svaret', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => { sent.push([url, init.method, init.body]); return { ok: true, json: async () => ({ materials: [{ id: 'a', name: 'Bord' }], clips: 2 }) }; };
  assert.deepEqual(await runCleanup(undefined, fetchImpl), { materials: [{ id: 'a', name: 'Bord' }], clips: 2 });
  await runCleanup('a', fetchImpl);
  assert.deepEqual(sent, [[CLEANUP_PATH, 'POST', '{}'], [CLEANUP_PATH, 'POST', '{"id":"a"}']]);
  await assert.rejects(runCleanup(undefined, async () => ({ ok: false, json: async () => ({ error: 'provider text' }) })), /Försök igen om en stund/);
  assert.equal(pendingCount({ materials: [{}, {}], clips: 1 }), 3);
});

test('orsaken sägs i klartext, med det som håller filen, och en okänd kod syns i stället för att döljas', () => {
  assert.equal(waitingText({ id: 'a' }), null, 'inte prövad ännu');
  assert.match(waitingText({ waitingFor: [] }), /Inget håller filen längre/);
  assert.match(waitingText({ waitingFor: ['studio_media_upload_grant_active'] }), /^Väntar en kvart efter Ta bort/);
  const held = waitingText({ waitingFor: ['studio_media_in_use'], holders: ['forge-profile:gammal-dealer', 'forge-job:1', 'forge-layer-output:2', 'workspace:other'] });
  assert.equal(held, 'Något pekar fortfarande på filen. Det som håller den: dealerprofilen gammal-dealer (sparade scener eller material), ett pågående dealerjobb, en annan arbetsyta.');
  assert.match(waitingText({ waitingFor: ['studio_media_delete_coverage_incomplete'], holders: ['speech:unresolved_fullfile'] }), /en oavslutad talbeställning/);
  assert.match(waitingText({ waitingFor: ['studio_something_new'] }), /\(studio_something_new\)/);
  assert.equal(pendingSummary(0, 0), '');
  assert.match(pendingSummary(1, 2), /^Borttaget men ännu inte raderat: 1 fil i Material och 2 klippfiler\./);
});
