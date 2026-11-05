// Fackvarianter (klippkartans role) i tidslinjen (lib/clipmap/timeline.mjs): standard är förval,
// `variant` och `behaviour` väljer en variant, och scenens idle.variants blandar in varianter i holdMs-vilan
// deterministiskt med fröet = stegets index.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline, clipRole, idleRoleWarnings, idleRotation, seededIndex, seededUnit, CLIP_ROLES, VARIANT_LEAD_LOOPS } from '../lib/clipmap/timeline.mjs';

const sha = n => String(n).padStart(64, '0');
const clip = (slot, path, frames, extra = {}) => ({ slot, path, sha256: sha(path.length), frames, sourceFit: null, ...extra });
const behaviour = { role: 'variant', behaviour: true };
// Varianten står först i facket: valet ska bero på rollen, inte på ordningen.
const DEALER = {
  plane: { width: 1080, height: 1920, fps: 24 },
  clips: [
    clip('idle.ready/', 'd/vila_andning.mp4', 121, behaviour),
    clip('idle.ready/', 'd/idle.mp4', 39, { role: 'standard' }),
    clip('idle.ready/', 'd/vila_blick.mp4', 121, behaviour),
    clip('idle.ready/', 'd/vila_kliar.mp4', 100, behaviour),
    clip('transition.shoe/to-shoe', 'd/vila_till_redo.mp4', 21),
    clip('deal.player.right/box5', 'd/pos6.mp4', 39, { variant: 'base' }),
    clip('deal.player.right/box5', 'd/pos6-iv.mp4', 73, { variant: 'iv', role: 'variant' }),
    clip('reveal.dealer/dealer-hole', 'd/flip.mp4', 56),
    clip('speak.other/win', 'd/gest.mp4', 121, { hasAudio: false }),
  ],
};
const VARIANTS = ['d/vila_andning.mp4', 'd/vila_blick.mp4', 'd/vila_kliar.mp4'];
const scene = (sequence, extra = {}) => ({ sequence, ...extra });
const rows = timeline => timeline.items.map(item => [item.step, item.path, item.itemFrames, item.role]);
const sum = timeline => timeline.items.reduce((total, item) => total + item.itemFrames, 0);

test('roll: standard är förval, bara role: variant är en variant', () => {
  assert.deepEqual(CLIP_ROLES, ['standard', 'variant']);
  assert.equal(clipRole({}), 'standard');
  assert.equal(clipRole({ role: 'standard' }), 'standard');
  assert.equal(clipRole({ role: 'variant' }), 'variant');
  assert.equal(clipRole({ role: 'annat' }), 'standard');
  assert.equal(clipRole(null), 'standard');
});

test('utan clip väljs standardklippet, även när varianten står först eller passar poskedjan bättre', () => {
  const idle = buildTimeline(scene([{ slot: 'idle.ready/' }]), DEALER);
  assert.deepEqual(rows(idle), [[0, 'd/idle.mp4', 39, 'standard']]);
  // pos6-iv (VILA → VILA) håller kedjan efter vilan, men är en variant: standard (bas, REDO → REDO) väljs.
  const deal = buildTimeline(scene([{ slot: 'idle.ready/' }, { slot: 'deal.player.right/box5' }, { slot: 'idle.ready/' }]), DEALER);
  assert.equal(deal.items[1].path, 'd/pos6.mp4');
  assert.equal(deal.items[1].role, 'standard');
  assert.ok(deal.warnings.some(w => w.code === 'pose-chain'), 'standard bryter kedjan, och det syns som varning');
  // Utan roller är allt standard och valet som förut (poskedjan).
  const plain = { clips: DEALER.clips.map(({ role, behaviour: _, ...rest }) => rest) };
  assert.equal(buildTimeline(scene([{ slot: 'idle.ready/' }, { slot: 'deal.player.right/box5' }, { slot: 'idle.ready/' }]), plain).items[1].path, 'd/pos6-iv.mp4');
});

test('variant: index bland fackets varianter eller sökväg; clip går före', () => {
  assert.deepEqual(rows(buildTimeline(scene([{ slot: 'idle.ready/', variant: 1 }]), DEALER)), [[0, 'd/vila_blick.mp4', 121, 'variant']]);
  assert.deepEqual(rows(buildTimeline(scene([{ slot: 'idle.ready/', variant: 'd/vila_kliar.mp4' }]), DEALER)), [[0, 'd/vila_kliar.mp4', 100, 'variant']]);
  assert.equal(buildTimeline(scene([{ slot: 'deal.player.right/box5', variant: 0 }]), DEALER).items[0].path, 'd/pos6-iv.mp4');
  assert.equal(buildTimeline(scene([{ slot: 'idle.ready/', clip: 'd/idle.mp4', variant: 0 }]), DEALER).items[0].path, 'd/idle.mp4');
  const missing = buildTimeline(scene([{ slot: 'idle.ready/', variant: 'd/finns-inte.mp4' }]), DEALER);
  assert.deepEqual(missing.warnings.map(w => w.code), ['variant-missing']);
  assert.equal(missing.items[0].role, 'variant', 'en annan variant väljs');
  assert.deepEqual(rows(missing), rows(buildTimeline(scene([{ slot: 'idle.ready/', variant: 'd/finns-inte.mp4' }]), DEALER)), 'samma val varje gång');
});

test('behaviour: true väljer en variant med fröet = stegets index; fack utan variant ger standard och varning', () => {
  for (const step of [0, 1, 2, 5]) {
    const sequence = [...Array(step).fill({ slot: 'reveal.dealer/dealer-hole' }), { slot: 'idle.ready/', behaviour: true }];
    const item = buildTimeline(scene(sequence), DEALER).items.at(-1);
    assert.equal(item.path, VARIANTS[seededIndex(step, 0, VARIANTS.length)], `steg ${step}`);
    assert.equal(item.role, 'variant');
  }
  const none = buildTimeline(scene([{ slot: 'reveal.dealer/dealer-hole', behaviour: true }]), DEALER);
  assert.deepEqual(none.warnings.map(w => w.code), ['variant-none']);
  assert.equal(none.items[0].path, 'd/flip.mp4');
});

test('holdMs utan idle.variants: bara standardvilan, som förut', () => {
  const timeline = buildTimeline(scene([{ slot: 'idle.ready/', holdMs: 20000 }]), DEALER);
  assert.deepEqual(rows(timeline), [[0, 'd/idle.mp4', 480, 'standard']]);
  assert.equal(timeline.items[0].loops, 13);
});

test('idle.variants: ett standardvarv och sedan en hel variant så länge båda ryms, exakt holdMs, deterministiskt', () => {
  const sequence = [{ slot: 'idle.ready/', holdMs: 20000 }];
  const timeline = buildTimeline(scene(sequence, { idle: { variants: true } }), DEALER);
  assert.deepEqual(timeline.warnings, []);
  assert.equal(sum(timeline), 480, 'holdMs 20 000 ms = 480 rutor, oförändrat');
  assert.equal(timeline.durationFrames, 480);
  const lead = 39 * VARIANT_LEAD_LOOPS;
  const items = timeline.items;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    assert.equal(item.hold, true);
    if (item.role === 'variant') {
      assert.equal(item.itemFrames, item.frames, 'en variant kapas aldrig');
      assert.deepEqual([items[i - 1].path, items[i - 1].itemFrames], ['d/idle.mp4', lead], 'ett standardvarv före');
      const previous = items.slice(0, i).filter(row => row.role === 'variant').at(-1);
      if (previous) assert.notEqual(item.path, previous.path, 'aldrig samma variant två gånger i rad');
    }
  }
  const variants = items.filter(item => item.role === 'variant');
  assert.ok(variants.length >= 2, `${variants.length} varianter i 20 s`);
  // Första varianten: fröet = stegets index (0), salt 1, bland de varianter som ryms.
  assert.equal(variants[0].path, VARIANTS[seededIndex(0, 1, VARIANTS.length)]);
  assert.deepEqual(rows(buildTimeline(scene(sequence, { idle: { variants: true } }), DEALER)), rows(timeline), 'samma scen ger samma tidslinje');
  // Ett annat stegindex kan ge en annan blandning, men alltid samma längd.
  const later = buildTimeline(scene([{ slot: 'reveal.dealer/dealer-hole' }, ...sequence], { idle: { variants: true } }), DEALER);
  assert.equal(later.durationFrames, 56 + 480);
  assert.equal(later.items.filter(item => item.role === 'variant')[0].path, VARIANTS[seededIndex(1, 1, VARIANTS.length)]);
});

test('idle.variants: för kort vila ger ingen variant; blandningen gäller också vilan efter ett annat fack', () => {
  const short = buildTimeline(scene([{ slot: 'idle.ready/', holdMs: 5000 }], { idle: { variants: true } }), DEALER);
  assert.deepEqual(rows(short), [[0, 'd/idle.mp4', 120, 'standard']], '39 + 100 > 120: ingen variant ryms');
  const after = buildTimeline(scene([{ slot: 'speak.other/win', holdMs: 6250 }], { idle: { variants: true } }), DEALER);
  assert.equal(after.items[0].path, 'd/gest.mp4');
  assert.equal(after.durationFrames, 121 + 150);
  assert.deepEqual(after.items.slice(1).map(item => [item.path, item.itemFrames]), [['d/idle.mp4', 39], ['d/vila_kliar.mp4', 100], ['d/idle.mp4', 11]],
    'bara kliar (100 rutor) ryms efter ett standardvarv i 150 rutor');
});

test('vald variant i en vila med holdMs: varianten en gång, sedan standardvilan; för kort holdMs kapar och varnar', () => {
  const timeline = buildTimeline(scene([{ slot: 'idle.ready/', variant: 'd/vila_kliar.mp4', holdMs: 6000 }]), DEALER);
  assert.deepEqual(rows(timeline), [[0, 'd/vila_kliar.mp4', 100, 'variant'], [0, 'd/idle.mp4', 44, 'standard']]);
  assert.deepEqual(timeline.warnings, []);
  const cut = buildTimeline(scene([{ slot: 'idle.ready/', behaviour: true, holdMs: 2000 }]), DEALER);
  assert.equal(cut.durationFrames, 48);
  assert.deepEqual(cut.warnings.map(w => w.code), ['variant-cut']);
});

test('idleRotation: live loopar standard och spelar en variant efter var tredje varv', () => {
  const plain = [clip('idle.ready/', 'a.mp4', 10), clip('idle.ready/', 'b.mp4', 10), clip('transition.shoe/to-shoe', 'c.mp4', 10)];
  assert.deepEqual(idleRotation(plain).map(c => c.path), ['a.mp4', 'b.mp4'], 'utan roller: alla vilans klipp som förut');
  assert.deepEqual(idleRotation(DEALER.clips).map(c => c.path), [
    'd/idle.mp4', 'd/idle.mp4', 'd/idle.mp4', 'd/vila_andning.mp4',
    'd/idle.mp4', 'd/idle.mp4', 'd/idle.mp4', 'd/vila_blick.mp4',
    'd/idle.mp4', 'd/idle.mp4', 'd/idle.mp4', 'd/vila_kliar.mp4',
  ]);
  assert.equal(idleRotation(DEALER.clips, { standardLoops: 1 }).length, 6);
  assert.deepEqual(idleRotation([]), []);
  // Fler standardklipp än varv per variant: alla spelas i tur och ordning, ingen börjar om på det första.
  const many = ['s0', 's1', 's2', 's3'].map(name => clip('idle.ready/', `${name}.mp4`, 10)).concat(['v0', 'v1'].map(name => clip('idle.ready/', `${name}.mp4`, 10, behaviour)));
  assert.deepEqual(idleRotation(many).map(c => c.path), ['s0.mp4', 's1.mp4', 's2.mp4', 'v0.mp4', 's3.mp4', 's0.mp4', 's1.mp4', 'v1.mp4']);
  // Som holdMs-vilan: en variant som inte börjar och slutar i VILA blandas aldrig in live.
  const ready = clip('idle.ready/', 'v-redo.mp4', 10, { ...behaviour, poses: { start: 'VILA', end: 'REDO' } });
  assert.deepEqual(idleRotation([clip('idle.ready/', 's.mp4', 10), ready]).map(c => c.path), ['s.mp4']);
  assert.deepEqual(idleRotation([clip('idle.ready/', 's.mp4', 10), ready, clip('idle.ready/', 'v.mp4', 10, behaviour)], { standardLoops: 1 }).map(c => c.path), ['s.mp4', 'v.mp4']);
});

test('ett angivet klipp som saknas ger samma lookahead som valet: poskedjan hålls ändå', () => {
  const dealer = { plane: { fps: 24 }, clips: [
    clip('idle.ready/', 'd/idle.mp4', 24),
    clip('transition.shoe/to-shoe', 'd/to-redo.mp4', 24, { poses: { start: 'VILA', end: 'REDO' } }),
    clip('transition.shoe/to-shoe', 'd/to-vila.mp4', 24, { poses: { start: 'VILA', end: 'VILA' } }),
  ] };
  const timeline = buildTimeline({ sequence: [{ slot: 'transition.shoe/to-shoe' }, { slot: 'idle.ready/', clip: 'd/finns-inte.mp4' }] }, dealer);
  assert.deepEqual(timeline.items.map(item => item.path), ['d/to-vila.mp4', 'd/idle.mp4']);
  assert.ok(timeline.warnings.some(warning => warning.code === 'clip-missing'));
  assert.ok(!timeline.warnings.some(warning => warning.code === 'pose-chain'));
});

test('fröet: heltalshash i [0, 1), samma svar varje gång, jämnt fördelat', () => {
  const counts = [0, 0, 0, 0];
  for (let seed = 0; seed < 2000; seed++) {
    const unit = seededUnit(seed, 1);
    assert.ok(unit >= 0 && unit < 1);
    assert.equal(unit, seededUnit(seed, 1));
    counts[seededIndex(seed, 1, 4)]++;
  }
  for (const count of counts) assert.ok(count > 400 && count < 600, `fördelning ${counts}`);
  assert.notEqual(seededUnit(3, 0), seededUnit(3, 1), 'saltet ändrar talet');
  assert.equal(seededIndex(1, 0, 0), -1);
});

test('standardvilan andas bara: varning när standard bär behaviour eller heter som ett beteende', () => {
  // DEALER har rätt roller: standardvilan utan beteende, beteendena som varianter. Inga varningar.
  assert.deepEqual(idleRoleWarnings(DEALER), []);
  assert.deepEqual(buildTimeline(scene([{ slot: 'idle.ready/' }]), DEALER).warnings, []);
  // Standard med behaviour, och behaviour utan role (som då räknas som standard): "Standardvilan har ett beteende".
  const flagged = { id: 'd', clips: [clip('idle.ready/', 'd/idle.mp4', 39, { role: 'standard', behaviour: true }), clip('idle.ready/', 'd/vila_blick.mp4', 121, { behaviour: true })] };
  assert.deepEqual(idleRoleWarnings(flagged).map(w => [w.code, w.slot]), [['idle-standard-behaviour', 'idle.ready/'], ['idle-standard-behaviour', 'idle.ready/']]);
  assert.match(idleRoleWarnings(flagged)[0].message, /^Standardvilan har ett beteende: idle\.mp4/);
  // Standard som heter som ett beteende (rör händerna, kliar huvudet, reaktion): "Beteendeklippet är standard".
  const named = { id: 'robot', clips: [clip('idle.ready/', 'dealers/robot/clips/robot_idle.mp4', 39, { role: 'standard' }),
    clip('idle.ready/', 'dealers/robot/clips/robot_vila_ror-handerna_01.mp4', 39), clip('idle.ready/', 'dealers/robot/clips/robot_vila_kliar-huvud_01.mp4', 121, { role: 'standard' }),
    clip('idle.ready/', 'dealers/robot/clips/robot_settle_win.mp4', 60), clip('idle.ready/', 'dealers/robot/clips/robot_vila_andning_02.mp4', 121)] };
  const warnings = idleRoleWarnings(named);
  assert.deepEqual(warnings.map(w => w.code), ['idle-behaviour-standard', 'idle-behaviour-standard', 'idle-behaviour-standard']);
  assert.match(warnings[0].message, /^Beteendeklippet är standard: robot_vila_ror-handerna_01\.mp4 \(clips\[1\]\) heter som ett beteende \(hand\)/);
  assert.match(warnings[1].message, /kliar-huvud.*\(klia\)/); assert.match(warnings[2].message, /settle_win.*\(settle\)/);
  // Samma klipp som varianter med behaviour: inga varningar. Andning är vila, inget beteende.
  const fixed = { id: 'robot', clips: named.clips.map(row => /idle|andning/.test(row.path) ? row : { ...row, role: 'variant', behaviour: true }) };
  assert.deepEqual(idleRoleWarnings(fixed), []);
  // Varningarna syns i tidslinjen, och ändrar inget val.
  const timeline = buildTimeline(scene([{ slot: 'idle.ready/' }]), named);
  assert.deepEqual(timeline.warnings.map(w => w.code), ['idle-behaviour-standard', 'idle-behaviour-standard', 'idle-behaviour-standard']);
  assert.equal(timeline.items[0].path, 'dealers/robot/clips/robot_idle.mp4');
  // Andra fack berörs inte, och dealerns eget id är inget beteende (en dealer som heter Nicke nickar inte).
  assert.deepEqual(idleRoleWarnings({ id: 'nicke', clips: [clip('idle.ready/', 'dealers/nicke/clips/nicke_idle.mp4', 39), clip('transition.shoe/to-shoe', 'x/blick.mp4', 21)] }), []);
  assert.deepEqual(idleRoleWarnings(null), []);
});
