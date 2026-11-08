import test from 'node:test';
import assert from 'node:assert/strict';
import { addDealer, createEmptyProject, defaultPresentationLane } from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import { lifecycleBank, lifecycleClipReferences } from './dealer-bank-lifecycle.mjs';
const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';
const sha256 = 'a'.repeat(64);

function fixture() {
  const project = addDealer(createEmptyProject(), 'paow-v2', 'PAOW');
  const video = { id: a, label: 'POW3 is a label', sha256, revision: 'studio.clip.1', available: true, integrity: 'verified',
    classification: { label: 'POW3 is a label', dealerId: 'paow-v2', eventId: 'idle.ready', kind: 'idle', role: 'standard', situation: '', notes: '' } };
  const inventory = { videos: [video] };
  const catalog = { source: 'registered', administration: { dealers: [{ id: 'paow-v2', name: 'PAOW', archived: false }], rooms: [], operators: [] } };
  return { project, video, inventory, catalog };
}
test('registry ownership never manufactures POW3 or aliases paow-v2 from labels', () => {
  const f = fixture();
  f.inventory.videos.push({ ...f.video, id: b, label: 'PAOW', classification: { ...f.video.classification, dealerId: 'other' } });
  assert.equal(lifecycleBank(f.project, f.inventory, f.catalog, 'pow3'), null);
  assert.equal(lifecycleBank(f.project, f.inventory, f.catalog, 'paow'), null);
  assert.deepEqual(lifecycleBank(f.project, f.inventory, f.catalog, 'paow-v2').videos.map(row => row.id), [a]);
  assert.equal(lifecycleBank(f.project, f.inventory, { ...f.catalog, source: 'demo' }, 'paow-v2'), null);
});
test('exact usage includes another dealer, loops, policy and composition; same text in a label is harmless', () => {
  const f = fixture(), line = f.project.lines.find(row => row.dealerId === 'paow-v2');
  line.label = a;
  assert.deepEqual(lifecycleClipReferences(f.project, a), []);
  line.variants[0].videoGenerationId = a;
  f.project.dealerIdlePolicies = [{ dealerId: 'other', policy: { base: [{ videoId: a }], variants: [] } }];
  f.project.mediaPolicy = [{ familyId: 'unrelated-family', variants: [{ videoId: a }] }];
  const lane = defaultPresentationLane('paow-v2'); lane.idle = { variants: [a] }; f.project.lanes = [lane];
  assert.deepEqual(lifecycleClipReferences(f.project, a).map(row => row.kind), ['line', 'idle', 'family', 'composition']);
});