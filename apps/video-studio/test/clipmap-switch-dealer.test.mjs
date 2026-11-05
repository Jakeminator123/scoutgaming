// Dealerbyte i en scen (lib/clipmap/switch-dealer.mjs + buildTimeline): sekvensen mappas per fack,
// posvariant och roll bevaras, saknade fack ger en samlad varning, främmande sökvägar löses tyst.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { switchDealerSequence } from '../lib/clipmap/switch-dealer.mjs';
import { buildTimeline } from '../lib/clipmap/timeline.mjs';

const sha = n => String(n).padStart(64, '0');
const dealerOf = (id, label, rows) => ({
  id, label, plane: { width: 1080, height: 1920, fps: 24 },
  clips: rows.map(([slot, name, frames, extra = {}]) => ({ slot, path: `dealers/${id}/clips/${id}_${name}.mp4`, sha256: sha(name.length), frames, sourceFit: null, ...extra })),
});
const rows = [
  ['idle.ready/', 'idle', 39],
  ['idle.ready/', 'idle-blick', 48, { role: 'variant', behaviour: true }],
  ['idle.ready/', 'idle-klia', 52, { role: 'variant', behaviour: true }],
  ['transition.shoe/to-shoe', 'vila_till_redo', 21],
  ['transition.shoe/from-shoe', 'redo_till_vila', 21],
  ['deal.player.right/box5', 'pos6', 39, { variant: 'base' }],
  ['deal.player.right/box5', 'pos6-i', 60, { variant: 'i' }],
  ['deal.player.right/box5', 'pos6-v', 52, { variant: 'v' }],
  ['deal.player.right/box5', 'pos6-iv', 73, { variant: 'iv' }],
  ['deal.dealer/dealer-hole', 'hole', 39, { variant: 'base' }],
  ['deal.dealer/dealer-hole', 'hole-i', 60, { variant: 'i' }],
  ['reveal.dealer/dealer-hole', 'flip', 56],
  ['speak.other/win', 'win-sv-1', 78, { hasAudio: true }],
  ['speak.other/win', 'win-sv-2', 80, { hasAudio: true }],
];
const PALMA = dealerOf('palma-man', 'Palma-mannen', rows);
const VERA = dealerOf('vera', 'Vera', rows);
const p = name => `dealers/palma-man/clips/palma-man_${name}.mp4`;
const v = name => `dealers/vera/clips/vera_${name}.mp4`;
const SEQUENCE = [
  { slot: 'idle.ready/', clip: p('idle'), holdMs: 2000 },
  { slot: 'transition.shoe/to-shoe', clip: p('vila_till_redo') },
  { slot: 'deal.player.right/box5', clip: p('pos6') },
  { slot: 'transition.shoe/from-shoe', clip: p('redo_till_vila') },
  { slot: 'deal.dealer/dealer-hole', clip: p('hole-i') },
  { slot: 'reveal.dealer/dealer-hole', clip: p('flip') },
  { slot: 'speak.other/win', clip: p('win-sv-2') },
  { slot: 'idle.ready/', clip: p('idle'), holdMs: 2000 },
];
const scene = (sequence, dealer = 'palma-man') => ({ dealer, sequence });

test('byte palma-man → vera: varje steg får Veras klipp i samma fack och 0 varningar', () => {
  const before = buildTimeline(scene(SEQUENCE), VERA);
  assert.ok(before.items.length > 0);
  const switched = switchDealerSequence(SEQUENCE, PALMA, VERA);
  assert.equal(switched.warning, null);
  assert.deepEqual(switched.missingSlots, []);
  assert.deepEqual(switched.sequence.map(step => step.clip), [v('idle'), v('vila_till_redo'), v('pos6'), v('redo_till_vila'), v('hole-i'), v('flip'), v('win-sv-2'), v('idle')]);
  assert.equal(switched.sequence[0].holdMs, 2000, 'övriga fält behålls');
  assert.equal(SEQUENCE[0].clip, p('idle'), 'indata ändras inte');
  const timeline = buildTimeline(scene(switched.sequence, 'palma-man'), VERA);
  assert.deepEqual(timeline.warnings, []);
  assert.ok(timeline.items.every(item => item.path.startsWith('dealers/vera/')));
});

test('posvarianten bevaras: pos6-v och hole-i blir Veras v och i', () => {
  const { sequence } = switchDealerSequence([
    { slot: 'deal.player.right/box5', clip: p('pos6-v') }, { slot: 'deal.player.right/box5', clip: p('pos6-iv') },
    { slot: 'deal.dealer/dealer-hole', clip: p('hole-i') }, { slot: 'deal.player.right/box5', clip: 1 },
  ], PALMA, VERA);
  assert.deepEqual(sequence.map(step => step.clip), [v('pos6-v'), v('pos6-iv'), v('hole-i'), v('pos6-i')]);
});

test('variantsteg förblir variant, standardsteg förblir standard', () => {
  const { sequence } = switchDealerSequence([
    { slot: 'idle.ready/', variant: p('idle-klia') },
    { slot: 'idle.ready/', clip: p('idle-blick') },
    { slot: 'idle.ready/', clip: p('idle') },
    { slot: 'idle.ready/', behaviour: true },
  ], PALMA, VERA);
  assert.equal(sequence[0].variant, v('idle-klia'));
  assert.equal(sequence[1].clip, v('idle-blick'));
  assert.equal(sequence[2].clip, v('idle'));
  assert.deepEqual(sequence[3], { slot: 'idle.ready/', behaviour: true }, 'steg utan klipp lämnas orörda');
  const roles = VERA.clips.filter(clip => sequence.slice(0, 3).some(step => [step.clip, step.variant].includes(clip.path))).map(clip => clip.role ?? 'standard');
  assert.deepEqual(roles.sort(), ['standard', 'variant', 'variant']);
});

test('talfack: samma läge och tagning hos nya dealern, annars en tyst gest i samma fack', () => {
  const quiet = dealerOf('vera', 'Vera', [['speak.other/win', 'win-tyst', 40, { hasAudio: false }], ['speak.other/win', 'win-sv-1', 78, { hasAudio: true }]]);
  assert.equal(switchDealerSequence([{ slot: 'speak.other/win', clip: p('win-sv-2') }], PALMA, quiet).sequence[0].clip, v('win-sv-1'));
  const onlyQuiet = dealerOf('vera', 'Vera', [['speak.other/win', 'win-tyst', 40, { hasAudio: false }]]);
  assert.equal(switchDealerSequence([{ slot: 'speak.other/win', clip: p('win-sv-1') }], PALMA, onlyQuiet).sequence[0].clip, v('win-tyst'));
});

test('fack som saknas hos nya dealern ger en enda samlad varning, inte en per steg', () => {
  const partial = dealerOf('vera', 'Vera', rows.filter(([slot]) => slot !== 'deal.player.right/box5' && slot !== 'reveal.dealer/dealer-hole'));
  const sequence = [...SEQUENCE, { slot: 'deal.player.right/box5', clip: p('pos6-i') }];
  const switched = switchDealerSequence(sequence, PALMA, partial);
  assert.deepEqual(switched.missingSlots, ['deal.player.right/box5', 'reveal.dealer/dealer-hole']);
  assert.equal(switched.warning.code, 'dealer-switch-missing');
  assert.match(switched.warning.message, /^Dealern byttes: 2 fack saknas hos Vera: deal\.player\.right\/box5, reveal\.dealer\/dealer-hole/);
  assert.equal(switched.sequence[2], sequence[2], 'stegen med saknat fack lämnas orörda (fallback)');
  const timeline = buildTimeline(scene(switched.sequence), partial);
  assert.ok(!timeline.warnings.some(w => w.code === 'clip-missing'));
});

test('buildTimeline: en annan dealers sökväg löses tyst per fack; den egna dealerns saknade sökväg varnar', () => {
  const timeline = buildTimeline(scene(SEQUENCE), VERA);
  assert.ok(!timeline.warnings.some(w => w.code === 'clip-missing' || w.code === 'variant-missing'), JSON.stringify(timeline.warnings));
  assert.ok(timeline.items.every(item => item.path.startsWith('dealers/vera/')));
  const own = buildTimeline(scene([{ slot: 'deal.player.right/box5', clip: v('pos6-saknas') }], 'vera'), VERA);
  assert.deepEqual(own.warnings.map(w => w.code), ['clip-missing']);
  assert.match(own.warnings[0].message, /finns inte i facket deal\.player\.right\/box5/);
  const foreignVariant = buildTimeline(scene([{ slot: 'idle.ready/', variant: p('idle-saknas') }]), VERA);
  assert.ok(!foreignVariant.warnings.some(w => w.code === 'variant-missing'));
  assert.equal(foreignVariant.items[0].role, 'variant');
});

test('riktig data: palma-man-boden med Vera ger inga klippvarningar efter bytet', () => {
  const read = path => JSON.parse(readFileSync(new URL(`../coordinates/${path}`, import.meta.url), 'utf8'));
  const boden = read('scenes/palma-man-boden.json'), palma = read('dealers/palma-man.json'), vera = read('dealers/vera.json');
  const switched = switchDealerSequence(boden.sequence, palma, vera);
  assert.equal(switched.warning, null);
  const timeline = buildTimeline({ ...boden, sequence: switched.sequence }, vera);
  assert.ok(!timeline.warnings.some(w => ['clip-missing', 'variant-missing', 'slot-empty'].includes(w.code)), JSON.stringify(timeline.warnings));
  assert.equal(timeline.items.filter(item => !item.hold).length, boden.sequence.filter(step => !(step.slot === 'idle.ready/' && step.holdMs)).length);
  assert.ok(timeline.items.every(item => item.path.startsWith('dealers/vera/')));
});
