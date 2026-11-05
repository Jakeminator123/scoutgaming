import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPresentationApi } from '../../../services/game/presentation/presentation-api.mjs';
import { createSeedProject, addDealer, normalizeProject } from '../../../packages/presentation/contracts/studio-model.mjs';
import { selectPresentation } from '../../../services/game/presentation/presentation-selection.mjs';
import { loadVideoRegistry } from '../../../apps/studio/test/fixtures/local-video-registry.mjs';
import { nativeReceipts } from '../../fixtures/native-receipts.mjs';
import { writeSyntheticPresentationBank } from '../../fixtures/presentation-bank.mjs';

const source = { type: 'deal', to: 'box', box: 3, handIndex: 1, shoeDraw: 7, faceDown: false, card: { r: 'A', s: '♠' }, clip: { action: 'deal-centre' } };
test('a retired clip policy is refused before it can change the selected dealer presentation', async t => {
  const archiveDir = await mkdtemp(join(tmpdir(), 'croupier-select-bank-'));
  t.after(() => rm(archiveDir, { recursive: true, force: true }));
  await writeSyntheticPresentationBank(archiveDir);
  const registry = await loadVideoRegistry({archiveDir});
  const choose = project => selectPresentation({
    requestId: 'snapshot-c5b', project, dealerId: 'astrid', eventId: 'deal.player.centre', sourceEvent: source, mode: 'off',
  }, { videoRegistry: registry, random: () => 0 });
  const before = await choose(createSeedProject());
  assert.equal(before.decision.media.fileName, 'deal_pos4.mp4', 'the bank supplies the exact box');
  const migrated = { ...structuredClone(createSeedProject()), legacyClipPolicy: [
    { dealerId: 'vera', part: 'box3', clipId: 'vera:legacy/box3' },
    { dealerId: 'vera', part: 'idle', clipId: 'vera:legacy/idle' },
  ] };
  assert.throws(() => normalizeProject(migrated), /legacyClipPolicy/);
  await assert.rejects(choose(migrated), /legacyClipPolicy/);
  await assert.rejects(selectPresentation({
    requestId: 'vera-box3', project: createSeedProject(), dealerId: 'vera', eventId: 'deal.player.centre', sourceEvent: source, mode: 'off',
  }, { videoRegistry: registry, random: () => 0 }), /okänd croupier/);
});

test('select accepts every active registered dealer and does not reuse another dealer cache', async t => {
  // No committed receipt exists for this player.
  const db = nativeReceipts(new Map());
  const seen = [];
  const active = ['astrid', 'paow', 'dragan', 'marten'];
  const project = active.slice(1).reduce((current, dealerId) => addDealer(current, dealerId, dealerId), createSeedProject());
  const handler = createPresentationApi({
    db, env: {}, store: { load: async () => project }, registryLoader: async () => ({ videos: [], families: [], summary: {} }),
    select: async body => {
      seen.push(body.dealerId);
      return { decision: { requestId: body.requestId, variantId: body.dealerId, reason: 'ai_disabled', mode: body.mode, sourceEvent: body.sourceEvent, media: null, context: {}, simulated: false, presentationReplay: true },
        trace: [], eligible: [], variant: { id: body.dealerId, videoGenerationId: null }, asset: null, videoGenerationId: null, provider: 'off',
        contextReceipt: { contractVersion: null, observedChatMessages: null } };
    },
  });
  const server = createServer(async (req, res) => { await handler(req, res, '/api/presentation/select', 'dealer-qa'); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = dealerId => fetch(`${origin}/api/presentation/select`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ dealerId, version: 1, mode: 'off', event: { type: 'speak', line: 'win' } }) });
  for (const dealerId of active) {
    const response = await post(dealerId);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).decision.variantId, dealerId);
  }
  assert.deepEqual(seen, active);
  for (const dealerId of ['vera', 'mei', 'amira', 'johanna']) assert.equal((await post(dealerId)).status, 400);
  const rejected = await post('nora');
  assert.equal(rejected.status, 400);
  assert.deepEqual(seen, active, 'rejected identities never reach selection or its cache');
});

test('a selected clip carries its measured placement to the player', async t => {
  const sourceFit = { schemaVersion: 1, plane: { width: 1080, height: 1920, fps: 24 }, lead: 1, cuts: [1], fits: [[0.9681, 17, 14], [0.9893, 5.7, 8]] };
  const framing = { scale: 1, x: 0, y: 0 }, id = '00000000-0000-4000-8000-000000000044';
  const video = { id, sha256: 'a'.repeat(64), fileName: 'fit.mp4', dealer: 'astrid', available: true,
    classification: { dealerId: 'astrid', eventId: 'speak.win', kind: 'action', role: 'standard', situation: 'win', framing, sourceFit } };
  const handler = createPresentationApi({
    db: nativeReceipts(new Map()), env: {}, store: { load: async () => createSeedProject() },
    registryLoader: async () => ({ videos: [video], families: [], summary: {} }),
    select: async body => ({ decision: { requestId: body.requestId, variantId: 'astrid', reason: 'ai_disabled', mode: body.mode, sourceEvent: body.sourceEvent, media: null, context: {}, simulated: false, presentationReplay: true },
      trace: [], eligible: [], variant: { id: 'astrid', videoGenerationId: id }, asset: null, videoGenerationId: id, provider: 'off',
      contextReceipt: { contractVersion: null, observedChatMessages: null } }),
  });
  const server = createServer(async (req, res) => { await handler(req, res, '/api/presentation/select', 'dealer-qa'); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/presentation/select`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ dealerId: 'astrid', version: 1, mode: 'off', event: { type: 'speak', line: 'win' } }) });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.video.id, id);
  assert.deepEqual(body.video.sourceFit, sourceFit, 'publicVideo projects classification.sourceFit');
  assert.deepEqual(body.video.framing, framing);
});
