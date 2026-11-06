// Dealer- och scenfilerna i coordinates/ (README §4): giltig JSON, README:s fält, fack ur klippkartan,
// sökvägar utan bytes i Git, och scener som går att spela utan varningar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { slotById, slotPoses, slotForFilename, SLOTS } from '../lib/clipmap/slots.mjs';
import { buildTimeline } from '../lib/clipmap/timeline.mjs';
import { validateDealer, validateScene, KINDS } from '../lib/coordinates/validate.mjs';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (dir, name) => JSON.parse(readFileSync(join(APP, 'coordinates', dir, name), 'utf8'));
const list = dir => existsSync(join(APP, 'coordinates', dir)) ? readdirSync(join(APP, 'coordinates', dir)).filter(name => name.endsWith('.json')).sort() : [];
const dealers = list('dealers').map(name => ({ name, doc: read('dealers', name) }));
const scenes = list('scenes').map(name => ({ name, doc: read('scenes', name) }));
const ROOTS = Object.keys(JSON.parse(readFileSync(join(APP, 'studio.example.json'), 'utf8')).roots);
const HEX = /^[0-9a-f]{64}$/;
const media = entry => entry && typeof entry.path === 'string' && HEX.test(entry.sha256 ?? '');

test('dealer- och scenfilerna finns och är giltig JSON med schemaVersion, kind och id = filnamn', () => {
  assert.deepEqual(dealers.map(row => row.name), ['jakob-2.json', 'kevin-v3.json', 'mannen-i-blatt.json', 'palma-man.json', 'paow.json', 'robot.json', 'vera.json']);
  assert.ok(scenes.length >= 3);
  for (const { name, doc } of [...dealers, ...scenes]) {
    assert.equal(doc.schemaVersion, 1, name);
    assert.equal(`${doc.id}.json`, name);
    assert.ok(['dealer', 'scene'].includes(doc.kind), name);
  }
});

test('dealerfilerna har README:s fält och varje klipp är fullständigt', () => {
  for (const { name, doc } of dealers) {
    assert.equal(doc.kind, 'dealer', name);
    assert.deepEqual(doc.plane, { width: 1080, height: 1920, fps: 24 }, name);
    assert.match(doc.chroma.color, /^#[0-9A-F]{6}$/i);
    for (const key of ['threshold', 'softness']) assert.ok(doc.chroma[key] >= 0 && doc.chroma[key] <= 1, `${name} chroma.${key}`);
    for (const key of ['crownY', 'handY', 'waistY', 'cropHeight']) assert.ok(Number.isFinite(doc.body[key]) && doc.body[key] > 0 && doc.body[key] <= 1920, `${name} body.${key}`);
    assert.ok(doc.body.crownY < doc.body.waistY && doc.body.waistY < doc.body.handY && doc.body.handY < doc.body.cropHeight, `${name} body i ordning`);
    assert.equal(typeof doc.body.estimated, 'boolean', `${name} body.estimated`);
    assert.ok(doc.card.width > 0 && doc.card.height > 0, name);
    assert.deepEqual(Object.keys(doc.positions).sort(), ['1', '2', '3', '4', '5', '6', '7', 'dealer'], name);
    for (const ref of [doc.reference, doc.redoReference].filter(Boolean)) {
      assert.ok(media(ref), `${name} reference`);
      assert.match(ref.path, new RegExp(`^dealers/${doc.id}/reference/[a-z]+\\.png$`));
    }
    assert.ok(doc.clips.length > 0, name);
    doc.clips.forEach((clip, index) => {
      const at = `${name} clips[${index}] ${clip.path}`;
      const slot = slotById(clip.slot);
      assert.ok(slot, `${at}: okänt fack ${clip.slot}`);
      assert.match(clip.path, new RegExp(`^dealers/${doc.id}/(clips|speech)/[A-Za-z0-9][A-Za-z0-9._-]*\\.mp4$`), at);
      assert.ok(HEX.test(clip.sha256), at);
      assert.ok(ROOTS.includes(clip.source.split(':')[0]), `${at}: okänd rot`);
      assert.ok(Number.isSafeInteger(clip.frames) && clip.frames > 0, at);
      assert.equal(clip.fps, 24, at);
      assert.equal(clip.durationMs, Math.round(clip.frames * 1000 / 24), at);
      assert.equal(typeof clip.hasAudio, 'boolean', at);
      assert.equal(clip.sourceFit, null, at);
      assert.equal(typeof clip.confirmed, 'boolean', at);
      assert.equal(typeof clip.evidence, 'string', at);
      const [width, height] = slot.fullScene ? [1920, 1080] : [1080, 1920];
      assert.deepEqual([clip.width, clip.height], [width, height], at);
      if (slot.fullScene) { assert.equal(clip.fullScene, true, at); assert.equal(clip.poses, null, at); }
      else assert.deepEqual(clip.poses, slotPoses(clip.slot, clip.variant), `${at}: poser och variant`);
      // Talklipp med ljud ligger i speech/, allt stumt i clips/. Bara talfack har ljud.
      assert.equal(clip.path.includes('/speech/'), clip.hasAudio, at);
      if (clip.hasAudio) assert.ok(slot.speech, at);
    });
  }
});

test('samma sökväg har samma sha256 och källa överallt; inga bytes i coordinates/', () => {
  const seen = new Map();
  for (const { name, doc } of dealers) {
    for (const entry of [doc.reference, doc.redoReference, ...doc.clips].filter(Boolean)) {
      const prior = seen.get(entry.path);
      if (prior) assert.deepEqual([entry.sha256, entry.source], [prior.sha256, prior.source], `${name} ${entry.path}`);
      else seen.set(entry.path, entry);
    }
  }
  const files = [...readdirSync(join(APP, 'coordinates', 'dealers')), ...readdirSync(join(APP, 'coordinates', 'scenes'))];
  assert.ok(files.every(file => file.endsWith('.json')));
});

test('filnamnet föreslår samma fack som filen anger (utom tysta gester i talfack)', () => {
  for (const { doc } of dealers) {
    for (const clip of doc.clips) {
      if (slotById(clip.slot).speech && !clip.hasAudio) continue;
      const parsed = slotForFilename(clip.path.split('/').at(-1));
      assert.equal(parsed.slotId, clip.slot, clip.path);
      if (slotById(clip.slot).variants.length) assert.equal(parsed.variant, clip.variant, clip.path);
    }
  }
});

test('palma-man: 38 klipp och 10 talklipp, alla belagda; kevin-v3 och mannen i blått redovisar beläggen', () => {
  const byId = Object.fromEntries(dealers.map(({ doc }) => [doc.id, doc]));
  const palma = byId['palma-man'];
  assert.equal(palma.clips.filter(clip => !clip.hasAudio).length, 38);
  assert.equal(palma.clips.filter(clip => clip.hasAudio).length, 10);
  assert.ok(palma.clips.every(clip => clip.confirmed));
  const needed = SLOTS.filter(slot => !slot.fullScene && (!slot.speech || slot.requiredSpeech)).map(slot => slot.id);
  for (const id of ['palma-man', 'kevin-v3', 'mannen-i-blatt']) {
    const slots = new Set(byId[id].clips.map(clip => clip.slot));
    assert.deepEqual(needed.filter(slot => !slots.has(slot)), [], `${id} saknar fack`);
  }
  for (const id of ['kevin-v3', 'mannen-i-blatt']) {
    assert.equal(typeof byId[id].slotEvidence?.method, 'string', id);
    const deals = byId[id].clips.filter(clip => clip.slot.startsWith('deal.') || clip.slot.startsWith('reveal.') || clip.slot.startsWith('transition.'));
    assert.ok(deals.every(clip => clip.confirmed), `${id}: givar, skon och helscen är belagda`);
    assert.ok(byId[id].clips.filter(clip => slotById(clip.slot).speech).every(clip => !clip.confirmed && !clip.hasAudio), `${id}: talfacken är obekräftade tysta gester`);
  }
  assert.deepEqual(byId['kevin-v3'].clips.filter(clip => clip.slot.startsWith('transition.scene/')).map(clip => clip.slot), ['transition.scene/enter', 'transition.scene/exit']);
  for (const id of ['jakob-2', 'paow']) assert.deepEqual(byId[id].clips.map(clip => clip.slot), ['idle.ready/']);
});

test('robot: 38 klipp, fyra vila-varianter (role variant) och den tysta gesten i tio talfack; robot-orbit spelar varianterna', () => {
  const robot = dealers.find(row => row.doc.id === 'robot').doc;
  const variants = robot.clips.filter(clip => clip.role === 'variant' && clip.slot === 'idle.ready/');
  const gestures = robot.clips.filter(clip => clip.silentGesture);
  assert.equal(robot.clips.length, 56);
  // 38 klipp ur Dealer Factory; robot_idle (rör händerna) ligger nu som varianten robot_vila_ror-handerna_01 i vila/.
  assert.equal(robot.clips.filter(clip => clip.source.startsWith('nydealer:robot/admin_export/klipp/')).length, 37);
  // Standardvilan andas bara (Jakobs regel 2026-11-05, ny-dealer/vila-matning.md).
  assert.deepEqual(robot.clips.filter(clip => clip.slot === 'idle.ready/' && clip.role === 'standard').map(clip => clip.path.split('/').at(-1)), ['robot_vila_andning_02.mp4']);
  // Helscens-entré/utgång (v46): opaka 1920x1080-klipp. Standard = T2-versionen (produktionens bord), variant = olivbordsscenens.
  const scene = robot.clips.filter(clip => clip.slot.startsWith('transition.scene/'));
  assert.deepEqual(scene.map(clip => `${clip.slot} ${clip.role} ${clip.environment?.table}`), [
    'transition.scene/enter standard bord-3d-v2', 'transition.scene/enter variant olive-blackjack-orbit-v1',
    'transition.scene/exit standard bord-3d-v2', 'transition.scene/exit variant olive-blackjack-orbit-v1']);
  assert.ok(scene.every(clip => clip.fullScene === true && clip.width === 1920 && clip.height === 1080 && clip.frames === 120 && !clip.hasAudio && clip.sourceFit === null));
  assert.deepEqual(variants.map(clip => clip.path.split('/').at(-1)), ['robot_vila_ror-handerna_01.mp4', 'robot_vila_blick_01.mp4', 'robot_vila_kliar-huvud_01_v2.mp4', 'robot_vila_ogon-lyser_01.mp4']);
  assert.ok(variants.every(clip => clip.slot === 'idle.ready/' && clip.behaviour === true && clip.source.startsWith('nydealer:robot/vila/')));
  // Sömmarna (ny-dealer/robot/redo-sommar-matning.md): omgång 1 (REDO) 20 klipp, omgång 2 (VILA) 13 klipp, varav 6 ersätter en _v2 med _v3.
  const seamFixed = robot.clips.filter(clip => clip.redoSeamFix);
  assert.equal(seamFixed.length, 27);
  assert.deepEqual([seamFixed.filter(clip => clip.path.endsWith('_v2.mp4')).length, seamFixed.filter(clip => clip.path.endsWith('_v3.mp4')).length], [21, 6]);
  assert.ok(robot.clips.filter(clip => clip.role !== 'variant').every(clip => clip.role === 'standard'), 'alla övriga klipp är standard');
  assert.deepEqual(robot.clips.filter(clip => clip.role === 'variant' && clip.slot !== 'idle.ready/').map(clip => clip.slot), ['transition.scene/enter', 'transition.scene/exit']);
  assert.equal(gestures.length, 10);
  assert.equal(new Set(gestures.map(clip => clip.slot)).size, 10);
  assert.ok(gestures.every(clip => slotById(clip.slot).speech && !clip.hasAudio && clip.path === 'dealers/robot/clips/robot_gest_mun_01.mp4'));
  assert.ok(robot.clips.every(clip => clip.confirmed));
  const needed = SLOTS.filter(slot => !slot.fullScene && (!slot.speech || slot.requiredSpeech)).map(slot => slot.id);
  assert.deepEqual(needed.filter(slot => !robot.clips.some(clip => clip.slot === slot)), []);
  const orbit = scenes.find(row => row.doc.id === 'robot-orbit').doc;
  assert.deepEqual(orbit.idle, { variants: true });
  const timeline = buildTimeline(orbit, robot);
  const idleVariants = timeline.items.filter(item => item.role === 'variant' && item.slot === 'idle.ready/');
  assert.deepEqual(idleVariants.map(item => item.path.split('/').at(-1)), ['robot_vila_kliar-huvud_01_v2.mp4', 'robot_vila_ror-handerna_01.mp4']);
  // Olivscenen väljer olivbordets helscensklipp (_full_01); T2-scenen spelar standardklippen (_full_02).
  assert.deepEqual([timeline.items[0].path, timeline.items.at(-1).path].map(path => path.split('/').at(-1)), ['robot_scen_enter_full_01.mp4', 'robot_scen_exit_full_01.mp4']);
  const t2 = buildTimeline(scenes.find(row => row.doc.id === 'robot-orbit-t2').doc, robot);
  assert.deepEqual(t2.warnings, []);
  assert.deepEqual([t2.items[0].path, t2.items.at(-1).path].map(path => path.split('/').at(-1)), ['robot_scen_enter_full_02.mp4', 'robot_scen_exit_full_02.mp4']);
  assert.ok(idleVariants.every(item => item.itemFrames === item.frames), 'varianterna spelas hela');
});

test('dealerfilerna godkänns av studions validering (lib/coordinates/validate.mjs)', () => {
  for (const { name, doc } of dealers) assert.doesNotThrow(() => validateDealer(doc), name);
});

test('scenerna: README:s fält, befintliga id, 30–60 s och inga varningar i tidslinjen', () => {
  const exists = (kind, id) => existsSync(join(APP, 'coordinates', KINDS[kind], `${id}.json`));
  const byId = Object.fromEntries(dealers.map(({ doc }) => [doc.id, doc]));
  for (const { name, doc } of scenes) {
    assert.equal(doc.kind, 'scene', name);
    assert.doesNotThrow(() => validateScene(doc, { exists }), name);
    assert.deepEqual(doc.export, { width: 1920, height: 1080, fps: 24 }, name);
    const dealer = byId[doc.dealer];
    assert.ok(dealer, `${name}: dealern ${doc.dealer}`);
    for (const step of doc.sequence) {
      if (typeof step.clip === 'string') assert.ok(dealer.clips.some(clip => clip.slot === step.slot && clip.path === step.clip), `${name}: ${step.clip}`);
      if (typeof step.variant === 'string') assert.ok(dealer.clips.some(clip => clip.slot === step.slot && clip.path === step.variant && clip.role === 'variant'), `${name}: variant ${step.variant}`);
    }
    const timeline = buildTimeline(doc, dealer);
    assert.deepEqual(timeline.warnings, [], name);
    assert.ok(timeline.durationMs >= 30000 && timeline.durationMs <= 60000, `${name}: ${timeline.durationMs} ms`);
  }
  const scene = id => scenes.find(row => row.doc.id === id)?.doc;
  assert.deepEqual(['palma-man-boden', 'kevin-v3-3d-rummet', 'mannen-i-blatt-lounge'].map(id => scene(id)?.dealer), ['palma-man', 'kevin-v3', 'mannen-i-blatt']);
  const kevin = scene('kevin-v3-3d-rummet').sequence;
  assert.equal(kevin[0].slot, 'transition.scene/enter');
  assert.equal(kevin.at(-1).slot, 'transition.scene/exit');
});

const INDEX = join(APP, 'workspace', 'media', 'index.json');
test('importerade filer stämmer mot sha256 (bara lokalt, när workspace/media/index.json finns)', { skip: !existsSync(INDEX) && 'workspace/media/index.json saknas' }, () => {
  const index = JSON.parse(readFileSync(INDEX, 'utf8'));
  for (const { name, doc } of dealers) {
    for (const entry of [doc.reference, doc.redoReference, ...doc.clips].filter(Boolean)) {
      const row = index.files[entry.path];
      assert.ok(row, `${name}: ${entry.path} saknas i index.json`);
      assert.equal(row.status, 'ok', `${name}: ${entry.path}`);
      assert.equal(row.sha256, entry.sha256, `${name}: ${entry.path}`);
    }
  }
});
