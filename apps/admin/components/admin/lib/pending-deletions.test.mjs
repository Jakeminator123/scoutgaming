import test from 'node:test';
import assert from 'node:assert/strict';
import { CLEANUP_PATH, pendingCount, pendingSummary, runCleanup, waitingText } from './pending-deletions.mjs';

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
