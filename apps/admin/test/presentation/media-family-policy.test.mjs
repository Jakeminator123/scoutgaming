import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { mediaLineForEvent, validateMediaPolicy, dealFrequencyPolicies } from '../../../../packages/presentation/runtime/media-family-policy.mjs';

// Families come only from the inventory; nothing here is a dealer bank or a special dealer.
const family = (dealerId, eventId, situation, ids) => ({ id: `${dealerId}/${eventId}/${situation}`, dealerId, eventId, situation, playbackType: 'once', standardIds: ids.slice(0, 1), variantIds: ids.slice(1) });
const uuid = i => `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`;
const variant = { videoId: '11111111-1111-1111-1111-111111111111', priority: 10, triggerIds: [], selection: { rules: false, model: false, random: false } };

test('media policy rejects unknown triggers, duplicate entries and more than four variants', () => {
  const row = { familyId: 'astrid/deal.player.left/box0', variants: [variant] };
  assert.throws(() => validateMediaPolicy([row, row]));
  assert.throws(() => validateMediaPolicy([{ ...row, variants: [variant, variant] }]));
  assert.throws(() => validateMediaPolicy([{ ...row, variants: [{ ...variant, triggerIds: ['unknown'] }] }]));
  assert.throws(() => validateMediaPolicy([{ ...row, variants: Array(5).fill(variant) }]));
});

test('deal frequencies are valid for any dealer deal family and nowhere else', () => {
  const frequency = familyId => [{ familyId, variants: [{ ...variant, frequencyPercent: 20 }] }];
  for (const familyId of ['vera/deal.player.centre/box2', 'nora/deal.dealer/dealer-up']) assert.equal(validateMediaPolicy(frequency(familyId))[0].familyId, familyId);
  for (const familyId of ['vera/speak.other/win', 'vera/idle.ready/ready', 'vera/reveal.dealer/dealer-hole']) assert.throws(() => validateMediaPolicy(frequency(familyId)));
  for (const value of [-1, 101, 1.5, NaN, '20', null]) assert.throws(() => validateMediaPolicy([{ familyId: 'vera/deal.player.left/box0', variants: [{ ...variant, frequencyPercent: value }] }]));
  const project = { mediaPolicy: frequency('vera/deal.player.centre/box2') };
  assert.equal(dealFrequencyPolicies(project, family('vera', 'deal.player.centre', 'box2', [uuid(0)])).length, 1);
  assert.equal(dealFrequencyPolicies(project, family('vera', 'speak.other', 'win', [uuid(0)])), null);
});

test('a dealer without inventory families keeps its saved line', () => {
  const project = createSeedProject(), dealerId = project.dealers[0].id;
  const view = mediaLineForEvent(project, { families: [], videos: [] }, dealerId, 'speak.goodluck', { type: 'speak', line: 'goodluck' });
  assert.equal(view.managed, false);
  assert.equal(view.line, project.lines.find(row => row.dealerId === dealerId && row.eventId === 'speak.goodluck'));
});

test('editor can inspect every speech candidate and runtime includes a configured fifth upload', () => {
  const project = createSeedProject(), dealerId = project.dealers[0].id;
  const ids = Array.from({ length: 6 }, (_, i) => uuid(i));
  const goodluck = family(dealerId, 'speak.goodluck', 'goodluck', ids);
  const inventory = { families: [goodluck], videos: ids.map((id, i) => ({ id, familyId: goodluck.id, role: i ? 'variant' : 'standard', available: true, fileName: `clip-${i}.mp4` })) };
  const event = { type: 'speak', line: 'goodluck' };
  assert.equal(mediaLineForEvent(project, inventory, dealerId, 'speak.goodluck', event, { includeManualVariants: true }).line.variants.length, 6);
  project.mediaPolicy = [{ familyId: goodluck.id, variants: [{ videoId: ids[5], selection: { rules: true, model: false, random: false }, priority: 10, triggerIds: [] }] }];
  const runtime = mediaLineForEvent(project, inventory, dealerId, 'speak.goodluck', event);
  assert.equal(runtime.line.variants.length, 5);
  assert.ok(runtime.line.variants.some(row => row.videoGenerationId === ids[5]));
});
