import assert from 'node:assert/strict';
import test from 'node:test';
import { bindClip, clipSlots, currentClipId } from '../../components/admin/lib/admin-client.mjs';
import { slotBank } from '../../components/admin/dealer-slot.mjs';
import { NEW_VARIANT_SELECTION, baseLoopBlocker, baseLoops, slotVariants, takeVariantState, variantConditions, variantErrorText, variantPhrase, variantWayText,
  withBaseLoop, withBaseWeight, withMainLoop, withSlotVariant, withVariantPhrase, withVariantPolicy, withoutBaseLoop, withoutSlotVariant } from '../../components/admin/dealer-slot-variants.mjs';
import { StudioValidationError, addDealer, createSeedProject, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';

// Varianter och grundloopar i dealerns fack (dealer-slot-variants.mjs), tillbaka efter Admin steg 3 (Jakob 8 nov 2026: "man
// kan inte längre välja olika varianter"). Allt mot syntetiska projekt; inget nätverk och ingen sparning.
const DEALER = 'nora';
const project = () => addDealer(createSeedProject(), DEALER, 'Nora');
const noBank = { shas: new Set(), error: '' };
const slotOf = (value, inventory, eventId, situation) => clipSlots(value, inventory, DEALER, 'blackjack').find(slot => slot.eventId === eventId && (situation === undefined || slot.situation === situation));
const dealTake = (id, label, sha) => ({ id, label, available: true, integrity: 'verified', previewUrl: `/admin-app/api/videos/${id}`, contentType: 'video/mp4', sha256: sha.repeat(64),
  classification: { label, dealerId: DEALER, eventId: 'deal.player.left', kind: 'action', role: 'standard', situation: 'box0', playback: 'once', notes: '', compositing: { mode: 'opaque' } } });
// Vilans policy tar bara klipp-id i Studios form (UUID, presentation idle-policy.mjs), som inventariets klipp har.
const IDLE = { bas: '00000000-0000-4000-8000-0000000000b1', tva: '00000000-0000-4000-8000-0000000000b2', tre: '00000000-0000-4000-8000-0000000000b3', blink: '00000000-0000-4000-8000-0000000000b4' };
const idleTake = (id, situation) => ({ id, label: id, available: true, integrity: 'verified', previewUrl: `/admin-app/api/videos/${id}`, contentType: 'video/mp4', sha256: id.replaceAll('-', '').padEnd(64, '0'),
  classification: { label: id, dealerId: DEALER, eventId: 'idle.ready', kind: 'idle', role: 'standard', situation, playback: 'once', notes: '', compositing: { mode: 'opaque' } } });

function dealWorkspace() {
  const inventory = { videos: [dealTake('deal-a', 'nora_box1_1', 'a'), dealTake('deal-b', 'nora_box1_2', 'b'), dealTake('deal-c', 'nora_box1_3', 'c')] };
  let value = project();
  const slot = slotOf(value, inventory, 'deal.player.left', 'box0');
  value = bindClip(value, inventory, DEALER, slot, 'deal-a');
  return { value, inventory, slot };
}

test('a take beside the standard can be added as a variant, chosen on Slump first, and removed again', () => {
  const { value, inventory, slot } = dealWorkspace();
  assert.equal(currentClipId(value, DEALER, slot, undefined, inventory), 'deal-a');
  assert.equal(takeVariantState(value, inventory, DEALER, slot, 'deal-a', noBank).kind, 'standard');
  assert.equal(takeVariantState(value, inventory, DEALER, slot, 'deal-b', noBank).kind, 'candidate');
  assert.deepEqual(slotVariants(value, inventory, DEALER, slot, noBank), { kind: 'line', rows: [] });

  const added = withSlotVariant(value, inventory, DEALER, slot, 'deal-b', noBank);
  validateProject(added);
  assert.equal(currentClipId(added, DEALER, slot, undefined, inventory), 'deal-a', 'the standard stays');
  const [row] = slotVariants(added, inventory, DEALER, slot, noBank).rows;
  assert.equal(row.videoId, 'deal-b');
  assert.deepEqual(row.selection, NEW_VARIANT_SELECTION);
  assert.equal(variantWayText(row.selection), 'Slump');
  const state = takeVariantState(added, inventory, DEALER, slot, 'deal-b', noBank);
  assert.equal(state.kind, 'variant');
  assert.ok(variantConditions(added, row).some(item => item.locked && item.checked), 'the slot keeps its seat condition, locked');

  const ruled = withVariantPolicy(added, inventory, DEALER, slot, row.key, { selection: { rules: true, model: true, random: false }, priority: 40 });
  const [changed] = slotVariants(ruled, inventory, DEALER, slot, noBank).rows;
  assert.equal(variantWayText(changed.selection), 'Regler · OpenClaw');
  assert.equal(changed.priority, 40);
  assert.equal(variantWayText({ rules: false, model: false, random: false }), 'Bara prov');
  assert.throws(() => withVariantPolicy(added, inventory, DEALER, slot, row.key, { priority: 101 }), /heltal/);

  const phrased = withVariantPhrase(ruled, inventory, DEALER, slot, row.key, '  Snyggt spelat ');
  assert.equal(variantPhrase(phrased, inventory, DEALER, slot, row.key), 'Snyggt spelat');
  assert.equal(withVariantPhrase(phrased, inventory, DEALER, slot, row.key, 'Snyggt spelat'), phrased, 'the same phrase changes nothing');

  const removed = withoutSlotVariant(phrased, inventory, DEALER, slot, row.key);
  assert.deepEqual(slotVariants(removed, inventory, DEALER, slot, noBank).rows, []);
  assert.ok(!removed.triggers.some(trigger => trigger.id.startsWith('studio.chat.')), 'the phrase goes with the variant');
  assert.equal(takeVariantState(removed, inventory, DEALER, slot, 'deal-b', noBank).kind, 'candidate');
  assert.throws(() => withSlotVariant(added, inventory, DEALER, slot, 'deal-b', noBank), /kan inte läggas till/, 'a variant is not added twice');
});

test('takes in the filmed deal bank are neither variants nor candidates, and transitions and the idle have no variants', () => {
  const { value, inventory, slot } = dealWorkspace();
  const bank = { shas: new Set(['b'.repeat(64)]), error: '' };
  assert.equal(takeVariantState(value, inventory, DEALER, slot, 'deal-b', bank).kind, 'bank');
  assert.equal(takeVariantState(value, inventory, DEALER, slot, 'deal-c', bank).kind, 'candidate');
  const idle = slotOf(value, { videos: [] }, 'idle.ready');
  assert.equal(slotVariants(value, { videos: [] }, DEALER, idle, noBank).kind, 'none');
  const shoe = clipSlots(value, { videos: [] }, DEALER, 'blackjack').find(row => row.eventId === 'transition.shoe' || row.eventId === 'transition.scene');
  if (shoe) assert.equal(slotVariants(value, { videos: [] }, DEALER, shoe, noBank).kind, 'none');
  assert.deepEqual(slotBank(value, inventory, DEALER), noBank);
});

function idleWorkspace() {
  let value = project();
  const situation = slotOf(value, { videos: [] }, 'idle.ready').situation;
  const inventory = { videos: [IDLE.bas, IDLE.tva, IDLE.tre, IDLE.blink].map(id => idleTake(id, situation)) };
  value = { ...value, dealerIdlePolicies: [{ dealerId: DEALER, policy: { schemaVersion: 1, familyId: `${DEALER}/idle.ready/ready`,
    base: [{ videoId: IDLE.bas, durationMs: 4000, weight: 100 }], variants: [{ videoId: IDLE.blink, durationMs: 3000, automatic: null, use: 'manual' }] } }] };
  const line = value.lines.find(row => row.dealerId === DEALER && row.eventId === 'idle.ready');
  line.variants.find(row => row.id === line.baselineVariantId).videoGenerationId = IDLE.bas;
  return { value: validateProject(value), inventory, slot: slotOf(value, inventory, 'idle.ready') };
}

test('several base loops: add one (its length read from the file), share, make main and remove; a behaviour clip cannot be one', async () => {
  const { value, inventory, slot } = idleWorkspace(), read = [];
  assert.deepEqual(baseLoops(value, inventory, DEALER, slot).rows, [{ videoId: IDLE.bas, weight: 100, durationMs: 4000, main: true }]);
  assert.match(baseLoopBlocker(value, inventory, DEALER, slot, IDLE.blink), /beteendeklipp/);
  assert.match(baseLoopBlocker(value, inventory, DEALER, slot, IDLE.bas), /redan en grundloop/);
  assert.equal(baseLoopBlocker(value, inventory, DEALER, slot, IDLE.tva), '');
  let next = await withBaseLoop({ project: value, inventory, dealerId: DEALER, slot, videoId: IDLE.tva, readDuration: async url => { read.push(url); return 5000; } });
  assert.deepEqual(read, [`/admin-app/api/videos/${IDLE.tva}`]);
  assert.deepEqual(baseLoops(next, inventory, DEALER, slot).rows.map(row => [row.videoId, row.weight, row.main]), [[IDLE.bas, 99, true], [IDLE.tva, 1, false]]);
  next = withBaseWeight(next, inventory, DEALER, slot, IDLE.tva, 30);
  assert.deepEqual(baseLoops(next, inventory, DEALER, slot).rows.map(row => row.weight), [70, 30]);
  next = withMainLoop(next, inventory, DEALER, slot, IDLE.tva);
  assert.deepEqual(baseLoops(next, inventory, DEALER, slot).rows.map(row => [row.videoId, row.main]), [[IDLE.tva, true], [IDLE.bas, false]]);
  const line = next.lines.find(row => row.dealerId === DEALER && row.eventId === 'idle.ready');
  assert.equal(line.variants.find(row => row.id === line.baselineVariantId).videoGenerationId, IDLE.tva, 'the main loop is the line standard');
  next = withoutBaseLoop(next, inventory, DEALER, slot, IDLE.tva);
  assert.deepEqual(baseLoops(next, inventory, DEALER, slot).rows.map(row => [row.videoId, row.weight, row.main]), [[IDLE.bas, 100, true]], 'its share goes to the next');
  assert.throws(() => withoutBaseLoop(next, inventory, DEALER, slot, IDLE.bas), /minst en grundloop/);
  assert.throws(() => withBaseWeight(next, inventory, DEALER, slot, IDLE.bas, 0), /andel/i);
});

test('a slot without a standard offers no variant: the new variant would have become the standard', () => {
  const inventory = { videos: [dealTake('deal-a', 'nora_box1_1', 'a'), dealTake('deal-b', 'nora_box1_2', 'b')] };
  const value = project(), slot = slotOf(value, inventory, 'deal.player.left', 'box0');
  assert.equal(currentClipId(value, DEALER, slot, undefined, inventory), '');
  const state = takeVariantState(value, inventory, DEALER, slot, 'deal-b', noBank);
  assert.deepEqual([state.kind, state.text], ['none', 'Sätt en standard i facket först.']);
  assert.throws(() => withSlotVariant(value, inventory, DEALER, slot, 'deal-b', noBank), /Sätt en standard i facket först/);
});

test('an unreadable filmed bank stops Lägg till som variant with plain words, not the bank error from bindClip', () => {
  const { value, inventory, slot } = dealWorkspace();
  const broken = { shas: new Set(), error: 'filmProfile.takes[3]: sha256 saknas' };
  const state = takeVariantState(value, inventory, DEALER, slot, 'deal-b', broken);
  assert.equal(state.kind, 'none');
  assert.match(state.text, /filmbank kunde inte läsas/);
  assert.doesNotMatch(state.text, /sha256/);
  assert.throws(() => withSlotVariant(value, inventory, DEALER, slot, 'deal-b', broken), /filmbank kunde inte läsas/);
  assert.equal(takeVariantState(value, inventory, DEALER, slot, 'deal-a', broken).kind, 'standard', 'the standard is still shown as the standard');
});

test('technical validation errors are said in plain words; server answers go through saveErrorText; the policy helpers own words pass through', () => {
  const plain = /går inte ihop med dealerns klipp/;
  assert.match(variantErrorText(Error('Ogiltigt labbprojekt: dealerIdlePolicies: x')), plain);
  // Projektkontrollens fel bär statusCode 400 utan att ha nått servern; det får inte nå användaren oöversatt.
  const validation = new StudioValidationError(['dealerIdlePolicies: nora: base[1].videoId saknas']);
  assert.equal(validation.statusCode, 400);
  assert.match(variantErrorText(validation), plain);
  assert.match(variantErrorText(Object.assign(Error('lines[3]: x'), { name: 'StudioValidationError', statusCode: 400 })), plain, 'known by its name too');
  assert.match(variantErrorText(Object.assign(Error('En annan ändring har sparats.'), { statusCode: 409 })), /Någon annan sparade samtidigt/);
  assert.equal(variantErrorText(Object.assign(Error('N1-behörigheten saknas eller har gått ut. Logga in igen.'), { statusCode: 401 })), 'Logga in igen.');
  assert.equal(variantErrorText(Error('Högst fyra basklipp.')), 'Högst fyra basklipp.');
  assert.match(variantErrorText('inte ett fel'), plain);
});
