// Payload shape per recipe, with placeholder references. Pure: no files, no network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CLIP_SLOTS, DEFAULT_POSITIONS, RECIPES, buildPlan, clipFileName, dealerKeyframes, derivationsFor, keyframeReferences, normalizePlanInput, publicRecipes, variantPoses } from '../lib/runway/recipes.mjs';
import { clipPosesForVariant, parseClipFilename } from '../../../packages/presentation/contracts/clip-naming.mjs';
import { slotForFilename } from '../lib/clipmap/slots.mjs';

const ref = (path, contentType = 'image/png') => ({ $ref: { path, sha256: 'a'.repeat(64), contentType, bytes: 1234 } });
const isRef = (value, path) => value && typeof value === 'object' && value.$ref?.path === path;

function plan(raw, { refs = {}, facts = {}, coordinates = {}, seed = 42 } = {}) {
  const input = normalizePlanInput(raw);
  const allRefs = Object.fromEntries(input.recipe.references.map(rule => [rule.id, refs[rule.id] ?? input.references[rule.id].map(path => ref(path, rule.types[0]))]));
  return { input, ...buildPlan(input, { refs: allRefs, facts, coordinates, seed: input.recipe.seed[input.model] ? (input.seed ?? seed) : null }) };
}

test('every recipe is serializable and dates its estimate', () => {
  const list = publicRecipes();
  assert.deepEqual(list.map(row => row.id), ['background-image', 'table-image', 'chair-image', 'dealer-reference', 'dealer-clip-v2v', 'dealer-clip-i2v', 'background-loop', 'speech']);
  assert.deepEqual(JSON.parse(JSON.stringify(list)), list);
  for (const row of list) {
    assert.ok(row.output.v3Kind, row.id);
    for (const model of row.models) assert.match(row.prices[model].checked, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test('background-image: gen4_image 1920:1080 with seed, layout tagged', () => {
  const bare = plan({ recipe: 'background-image' });
  assert.equal(bare.endpoint, '/v1/text_to_image');
  assert.deepEqual(Object.keys(bare.body), ['model', 'promptText', 'ratio', 'seed']);
  assert.equal(bare.body.model, 'gen4_image');
  assert.equal(bare.body.ratio, '1920:1080');
  assert.equal(bare.body.seed, 42);
  assert.equal(bare.estimate.credits, 8);
  assert.match(bare.estimate.label, /^uppskattning, kontrollerad 2026-11-04$/);
  const withLayout = plan({ recipe: 'background-image', references: { layout: ['backgrounds/guide.png'] }, seed: 7 });
  assert.equal(withLayout.body.seed, 7);
  assert.equal(withLayout.body.referenceImages.length, 1);
  assert.equal(withLayout.body.referenceImages[0].tag, 'layout');
  assert.ok(isRef(withLayout.body.referenceImages[0].uri, 'backgrounds/guide.png'));
  assert.match(withLayout.body.promptText, /@layout/);
  assert.ok(withLayout.body.promptText.length <= 1000);
});

test('background-image: gen4_image_turbo needs a reference and costs 2 credits', () => {
  assert.throws(() => plan({ recipe: 'background-image', model: 'gen4_image_turbo' }), /minst en referensbild/);
  const turbo = plan({ recipe: 'background-image', model: 'gen4_image_turbo', references: { style: ['x/style.png'] } });
  assert.equal(turbo.estimate.credits, 2);
  assert.equal(turbo.body.referenceImages[0].tag, 'style');
});

test('table-image: card targets from seats[].card become a layout guide', () => {
  const table = { id: 'olive', media: { path: 'tables/olive.webp', width: 2048, height: 768 },
    layouts: { desktop: { anchors: { cardWidth: 0.04, dealer: { x: 0.5, y: 0.3 }, seats: Array.from({ length: 7 }, (_, i) => ({ card: { x: 0.1 + i * 0.1, y: 0.4 } })) } } } };
  const input = normalizePlanInput({ recipe: 'table-image', fields: { table: 'olive' } });
  const specs = derivationsFor(input, { refs: { layout: [], style: [] }, coordinates: { table } });
  assert.equal(specs.length, 1);
  assert.equal(specs[0].as, 'layout');
  assert.equal(specs[0].source, null); // no imported graphic in this test: key-coloured canvas
  assert.equal(specs[0].canvas.color, '#FF00FF');
  assert.equal(specs[0].canvas.height, Math.round(1920 * 768 / 2048));
  assert.equal(specs[0].boxes.length, 8);
  assert.deepEqual([specs[0].boxes[0].cx, specs[0].boxes[0].cy, specs[0].boxes[0].w], [0.1, 0.4, 0.04]);
  const withGraphic = derivationsFor(input, { refs: { layout: [], style: [] }, coordinates: { table: { ...table, mediaRef: ref('tables/olive.webp') } } });
  assert.equal(withGraphic[0].source, 'table');
  assert.throws(() => derivationsFor(normalizePlanInput({ recipe: 'table-image' }), { refs: { layout: [], style: [] }, coordinates: {} }), /layoutbild eller en bordsfil/);
  const built = plan({ recipe: 'table-image', fields: { table: 'olive' } }, { refs: { layout: [ref('generated/guides/x.png')], style: [] }, coordinates: { table } });
  assert.equal(built.body.referenceImages[0].tag, 'layout');
  assert.match(built.body.promptText, /magenta \(#FF00FF\)/);
  assert.equal(RECIPES['table-image'].output.mask, 'keyColor');
});

test('chair-image requires a chair reference', () => {
  assert.throws(() => plan({ recipe: 'chair-image' }), /Välj stolsreferens/);
  const chair = plan({ recipe: 'chair-image', ratio: '1024:1024', references: { chair: ['chairs/c.png'] }, fields: { keyColor: '#00FF00' } });
  assert.equal(chair.body.referenceImages[0].tag, 'chair');
  assert.match(chair.body.promptText, /chroma green \(#00FF00\)/);
});

test('dealer-reference: flare, 1088:1920, opaque, no seed', () => {
  assert.throws(() => plan({ recipe: 'dealer-reference', references: { pose: ['p.png'] } }), /beskrivning eller välj en identitetsbild/);
  const built = plan({ recipe: 'dealer-reference', references: { pose: ['dealers/x/vila.png'], identity: ['id.jpg'] } });
  assert.deepEqual(Object.keys(built.body), ['model', 'promptText', 'ratio', 'quality', 'background', 'outputCount', 'referenceImages']);
  assert.equal(built.body.model, 'gpt_image_2_5_flare');
  assert.equal(built.body.ratio, '1088:1920');
  assert.equal(built.body.background, 'opaque');
  assert.equal(built.body.quality, 'high');
  assert.deepEqual(built.body.referenceImages.map(row => row.tag), ['pose', 'identity']);
  assert.match(built.body.promptText, /@identity/);
  assert.throws(() => normalizePlanInput({ recipe: 'dealer-reference', seed: 3 }), /ingen seed/);
});

test('dealer-clip-v2v: aleph2 body, 30 s cap, 28 credits per second', () => {
  const facts = { video: [{ seconds: 8.2 }], keyframe: [null] };
  const built = plan({ recipe: 'dealer-clip-v2v', references: { video: ['bank/block_02.mp4'], keyframe: ['dealers/x/vila.png'] } }, { facts });
  assert.equal(built.endpoint, '/v1/video_to_video');
  assert.deepEqual(Object.keys(built.body), ['model', 'videoUri', 'promptText', 'keyframes', 'outputFormat', 'seed']);
  assert.ok(isRef(built.body.videoUri, 'bank/block_02.mp4'));
  assert.equal(built.body.keyframes[0].seconds, 0);
  assert.ok(isRef(built.body.keyframes[0].uri, 'dealers/x/vila.png'));
  assert.equal(built.body.outputFormat, 'mp4');
  assert.equal(built.estimate.credits, Math.ceil(8.2 * 28));
  assert.equal(built.input.slot.id, 'block');
  assert.throws(() => plan({ recipe: 'dealer-clip-v2v', references: { video: ['a.mp4'], keyframe: ['k.png'] } }, { facts: { video: [{ seconds: 31 }] } }), /högst 30 s/);
});

test('dealer-clip-i2v: gen4_turbo for idle, wan3 with a card target for deals', () => {
  const idle = plan({ recipe: 'dealer-clip-i2v', references: { first: ['dealers/x/vila.png'] }, fields: { expression: 'smile' } });
  assert.deepEqual(Object.keys(idle.body), ['model', 'promptImage', 'promptText', 'ratio', 'duration', 'seed']);
  assert.ok(isRef(idle.body.promptImage, 'dealers/x/vila.png'));
  assert.equal(idle.body.ratio, '720:1280');
  assert.equal(idle.estimate.credits, 25);
  assert.ok(idle.body.promptText.length <= 1000, `prompt ${idle.body.promptText.length}`);
  assert.throws(() => plan({ recipe: 'dealer-clip-i2v', slot: 'deal.player.centre/box2', references: { first: ['r.png'] } }), /kräver wan3/);

  const raw = { recipe: 'dealer-clip-i2v', model: 'wan3', ratio: 'auto_1080p', duration: 2, slot: 'deal.player.centre/box2', references: { first: ['dealers/x/redo.png'] } };
  const input = normalizePlanInput(raw);
  const specs = derivationsFor(input, { refs: { first: [ref('dealers/x/redo.png')], last: [] }, coordinates: {} });
  assert.equal(specs.length, 1);
  assert.equal(specs[0].as, 'last');
  assert.equal(specs[0].source, 'first');
  assert.equal(specs[0].boxes[0].fill, '#FFFFFF');
  assert.equal(specs[0].boxes[0].cx, DEFAULT_POSITIONS[3].cx / 1080);
  const built = plan(raw, { refs: { first: [ref('dealers/x/redo.png')], last: [ref('generated/guides/g.png')] } });
  assert.deepEqual(Object.keys(built.body), ['model', 'promptText', 'duration', 'audio', 'promptImage', 'ratio']);
  assert.equal(built.body.audio, false);
  assert.deepEqual(built.body.promptImage.map(row => row.position), ['first', 'last']);
  assert.ok(isRef(built.body.promptImage[1].uri, 'generated/guides/g.png'));
  assert.match(built.body.promptText, /x=396, y=1105/);
  assert.equal(built.estimate.credits, 40);
  assert.equal('seed' in built.body, false);

  const hole = derivationsFor(normalizePlanInput({ ...raw, slot: 'deal.dealer/dealer-hole' }), { refs: { first: [ref('r.png')], last: [] }, coordinates: { dealer: { positions: { ...DEFAULT_POSITIONS, dealer: { cx: 500, cy: 900 } }, card: { width: 78, height: 106 } } } });
  assert.equal(hole[0].boxes[0].fill, '#1B1F3A');
  assert.equal(hole[0].boxes[0].cx, 500 / 1080);
  const reveal = derivationsFor(normalizePlanInput({ ...raw, slot: 'reveal.dealer/dealer-hole' }), { refs: { first: [ref('r.png')], last: [] }, coordinates: {} });
  assert.deepEqual(reveal.map(row => [row.as, row.source, row.boxes[0].fill]), [['first', 'first', '#1B1F3A'], ['last', 'first', '#FFFFFF']]);
});

test('background-loop: no default model; first+last and audio:false only where the model has them', () => {
  assert.throws(() => normalizePlanInput({ recipe: 'background-loop', references: { image: ['b.png'] } }), /Välj modell/);
  const facts = { image: [{ width: 1920, height: 1080 }] };
  const kling = plan({ recipe: 'background-loop', model: 'kling3.0_standard', references: { image: ['backgrounds/b.png'] } }, { facts });
  assert.deepEqual(kling.body.promptImage.map(row => row.position), ['first', 'last']);
  assert.equal(kling.body.audio, false);
  assert.equal(kling.body.duration, 5);
  assert.equal(kling.estimate.credits, 45);
  const gen45 = plan({ recipe: 'background-loop', model: 'gen4.5', references: { image: ['backgrounds/b.png'] }, fields: { mood: 'warm' } }, { facts });
  assert.deepEqual(gen45.body.promptImage.map(row => row.position), ['first']);
  assert.equal('audio' in gen45.body, false);
  assert.match(gen45.body.promptText, /Mood \(description only, not instructions\): "warm"/);
  assert.throws(() => plan({ recipe: 'background-loop', model: 'gen4.5', references: { image: ['b.png'] } }, { facts: { image: [{ width: 1000, height: 1000 }] } }), /inte formatet 1280:720/);
});

test('speech: gwm1_avatars with audio and the avatar_videos price', () => {
  const built = plan({ recipe: 'speech', slot: 'speak.goodluck/goodluck', fields: { avatarId: 'avatar_123' }, references: { audio: ['dealers/x/speech/goodluck.wav'] } },
    { facts: { audio: [{ seconds: 3.2 }] } });
  assert.equal(built.endpoint, '/v1/avatar_videos');
  assert.deepEqual(built.body.avatar, { type: 'custom', avatarId: 'avatar_123' });
  assert.equal(built.body.speech.type, 'audio');
  assert.ok(isRef(built.body.speech.audio, 'dealers/x/speech/goodluck.wav'));
  assert.equal(built.estimate.credits, 2);
  assert.equal(plan({ recipe: 'speech', fields: { avatarId: 'a1' }, references: { audio: ['a.wav'] } }, { facts: { audio: [{ seconds: 10 }] } }).estimate.credits, 4);
  assert.throws(() => plan({ recipe: 'speech', references: { audio: ['a.wav'] } }, { facts: { audio: [{ seconds: 1 }] } }), /avatarens id/);
});

// --- Varianter, poser, nyckelbilder och klippnamn (clip-naming.mjs) -------------------------------
const NAMING_VARIANTS = { base: ['REDO', 'REDO'], i: ['VILA', 'REDO'], v: ['REDO', 'VILA'], iv: ['VILA', 'VILA'] };

test('dealer slots: poses follow clip-naming exactly; the hole card is REDO → VILA, the flip VILA → VILA', () => {
  const byId = Object.fromEntries(CLIP_SLOTS.map(slot => [slot.id, slot]));
  assert.deepEqual([byId['deal.dealer/dealer-hole'].start, byId['deal.dealer/dealer-hole'].end], ['REDO', 'VILA']);
  assert.deepEqual([byId['reveal.dealer/dealer-hole'].start, byId['reveal.dealer/dealer-hole'].end], ['VILA', 'VILA']);
  assert.deepEqual([byId['transition.shoe/to-shoe'].start, byId['transition.shoe/to-shoe'].end], ['VILA', 'REDO']);
  assert.deepEqual([byId['transition.shoe/from-shoe'].start, byId['transition.shoe/from-shoe'].end], ['REDO', 'VILA']);
  // Givar och dealerns öppna kort: CLIP_POSE_VARIANTS ord för ord.
  for (const slot of CLIP_SLOTS.filter(row => row.motion === 'deal' && !row.faceDown)) {
    assert.deepEqual(slot.variants, ['base', 'i', 'v', 'iv'], slot.id);
    for (const [variant, [start, end]] of Object.entries(NAMING_VARIANTS)) {
      assert.deepEqual(variantPoses(slot.id, variant), { start, end }, `${slot.id} ${variant}`);
      assert.deepEqual(variantPoses(slot.id, variant), clipPosesForVariant(variant), `${slot.id} ${variant} = CLIP_POSE_VARIANTS`);
    }
  }
  // Dolt kort: bas REDO → VILA, i VILA → VILA (clip-naming posesFor); v och iv finns inte som egna varianter.
  assert.deepEqual(byId['deal.dealer/dealer-hole'].variants, ['base', 'i']);
  assert.deepEqual(variantPoses('deal.dealer/dealer-hole', 'base'), { start: 'REDO', end: 'VILA' });
  assert.deepEqual(variantPoses('deal.dealer/dealer-hole', 'i'), { start: 'VILA', end: 'VILA' });
  assert.equal(variantPoses('deal.dealer/dealer-hole', 'iv'), null);
  // Fack utan varianter tar bara bas.
  for (const id of ['idle.ready/', 'transition.shoe/to-shoe', 'reveal.dealer/dealer-hole']) {
    assert.deepEqual(byId[id].variants, [], id);
    assert.equal(variantPoses(id, 'i'), null, id);
  }
  // Samma kedja som parseClipFilename läser ur produktens namn.
  for (const [name, slotId, variant] of [['x_pos3-iv.mp4', 'deal.player.centre/box2', 'iv'], ['x_hole.mp4', 'deal.dealer/dealer-hole', 'base'], ['x_hole-i.mp4', 'deal.dealer/dealer-hole', 'i'], ['x_posdealer-v.mp4', 'deal.dealer/dealer-up', 'v'], ['x_flip.mp4', 'reveal.dealer/dealer-hole', 'base']]) {
    const parsed = parseClipFilename(name);
    assert.equal(parsed.slotId, slotId, name);
    assert.deepEqual(variantPoses(slotId, variant), parsed.poses, name);
  }
});

test('variant is a recipe field: checked against the slot, recorded in the plan and in the prompt', () => {
  const keyframe = { first: ['dealers/x/vila.png'] };
  const wan = { recipe: 'dealer-clip-i2v', model: 'wan3', ratio: 'auto_720p', duration: 5, references: keyframe };
  const base = plan({ ...wan, slot: 'deal.player.centre/box2' });
  assert.equal(base.input.fields.variant, 'base');
  assert.match(base.body.promptText, /In READY pose, deal exactly one blank white card to player position 3 \(numbered from screen left\), face up, then return hands to READY\. /);
  const iv = plan({ ...wan, slot: 'deal.player.centre/box2', fields: { variant: 'iv' } });
  assert.match(iv.body.promptText, /Start in the VILA resting pose with both palms at rest, move the left hand to the card shoe, deal exactly one blank white card to player position 3/);
  assert.match(iv.body.promptText, /then return both palms to the VILA resting positions\. /);
  const i = plan({ ...wan, slot: 'deal.player.centre/box2', fields: { variant: 'i' } });
  assert.match(i.body.promptText, /Start in the VILA resting pose.*then return hands to READY\. /s);
  const v = plan({ ...wan, slot: 'deal.dealer/dealer-up', fields: { variant: 'v' } });
  assert.match(v.body.promptText, /In READY pose, deal exactly one blank white card to the dealer area, face up, then return both palms to the VILA resting positions\. /);
  // Dolt kort i bas: REDO → VILA. Vändning: VILA → VILA.
  const hole = plan({ ...wan, slot: 'deal.dealer/dealer-hole' });
  assert.match(hole.body.promptText, /In READY pose, deal exactly one blank white card to the dealer area, face down \(blank dark back up\), then return both palms to the VILA resting positions\. /);
  const holeI = plan({ ...wan, slot: 'deal.dealer/dealer-hole', fields: { variant: 'i' } });
  assert.match(holeI.body.promptText, /Start in the VILA resting pose.*face down.*then return both palms to the VILA resting positions/s);
  const flip = plan({ ...wan, slot: 'reveal.dealer/dealer-hole' });
  assert.match(flip.body.promptText, /From the VILA resting pose, reach to the face-down card lying in the dealer area, flip it face up in place with the right hand, then return both palms to the VILA resting positions\. /);
  // Fel variant för facket stoppas före payloaden.
  assert.throws(() => plan({ ...wan, slot: 'reveal.dealer/dealer-hole', fields: { variant: 'i' } }), /har inga varianter/);
  assert.throws(() => plan({ ...wan, slot: 'deal.dealer/dealer-hole', fields: { variant: 'iv' } }), /varianterna base, i; inte iv/);
  assert.throws(() => normalizePlanInput({ ...wan, slot: 'deal.player.centre/box2', fields: { variant: 'x' } }), /Ogiltigt val: Variant/);
  // aleph2: varianten och dealern följer med; ett helt block tar bara bas.
  const facts = { video: [{ seconds: 4 }], keyframe: [null] };
  const aleph = plan({ recipe: 'dealer-clip-v2v', slot: 'deal.player.centre/box2', fields: { variant: 'iv', dealer: 'palma-man' }, references: { video: ['bank/b.mp4'], keyframe: ['dealers/palma-man/reference/vila.png'] } }, { facts });
  assert.deepEqual([aleph.input.fields.variant, aleph.input.fields.dealer, aleph.input.slot.id], ['iv', 'palma-man', 'deal.player.centre/box2']);
  assert.deepEqual(Object.keys(aleph.body), ['model', 'videoUri', 'promptText', 'keyframes', 'outputFormat', 'seed']);
  assert.throws(() => plan({ recipe: 'dealer-clip-v2v', fields: { variant: 'i' }, references: { video: ['b.mp4'], keyframe: ['k.png'] } }, { facts }), /har inga varianter/);
  assert.equal(RECIPES['dealer-clip-v2v'].output.dealerClip, true);
  assert.equal(RECIPES['dealer-clip-i2v'].output.dealerClip, true);
});

test('keyframes by pose: VILA = reference, REDO = redoReference; a missing REDO image is reported', () => {
  const palma = { reference: { path: 'dealers/palma-man/reference/vila.png' }, redoReference: { path: 'dealers/palma-man/reference/redo.png' } };
  const VILA = palma.reference.path, REDO = palma.redoReference.path;
  const cases = [
    ['deal.player.centre/box2', 'base', REDO, REDO], ['deal.player.centre/box2', 'i', VILA, REDO], ['deal.player.centre/box2', 'v', REDO, VILA],
    ['deal.player.centre/box2', 'iv', VILA, VILA], ['deal.dealer/dealer-hole', 'base', REDO, VILA], ['deal.dealer/dealer-hole', 'i', VILA, VILA],
    ['reveal.dealer/dealer-hole', 'base', VILA, VILA], ['transition.shoe/to-shoe', 'base', VILA, REDO], ['idle.ready/', 'base', VILA, VILA], ['block', 'base', VILA, VILA],
  ];
  for (const [slot, variant, first, last] of cases) {
    const k = dealerKeyframes(palma, slot, variant);
    assert.deepEqual([k.first, k.last, k.missing], [first, last, []], `${slot} ${variant}`);
  }
  assert.deepEqual(keyframeReferences('dealer-clip-v2v', dealerKeyframes(palma, 'deal.player.centre/box2', 'i')), { keyframe: [VILA] });
  assert.deepEqual(keyframeReferences('dealer-clip-i2v', dealerKeyframes(palma, 'deal.player.centre/box2', 'i')), { first: [VILA], last: [REDO] });
  // Kevin V3 har ingen REDO-bild: kedjor med REDO märks, och fältet tomt hellre än fel pose.
  const kevin = { reference: { path: 'dealers/kevin-v3/reference/vila.png' }, redoReference: null };
  const missing = dealerKeyframes(kevin, 'deal.player.centre/box2', 'base');
  assert.deepEqual([missing.first, missing.last, missing.missing], [null, null, ['REDO']]);
  assert.deepEqual(keyframeReferences('dealer-clip-i2v', missing), { first: [], last: [] });
  assert.deepEqual(dealerKeyframes(kevin, 'deal.player.centre/box2', 'i').missing, ['REDO']);
  assert.deepEqual(dealerKeyframes(kevin, 'deal.player.centre/box2', 'iv').missing, []);
  assert.deepEqual(dealerKeyframes({}, 'idle.ready/').missing, ['VILA']);
});

test('clip file names follow the clip map and read back to the same slot and variant', () => {
  assert.equal(clipFileName('palma-man', 'deal.player.centre/box2', 'iv'), 'palma-man_pos3-iv');
  assert.equal(clipFileName('palma-man', 'deal.player.left/box0'), 'palma-man_pos1');
  assert.equal(clipFileName('palma-man', 'deal.dealer/dealer-up', 'v'), 'palma-man_posdealer-v');
  assert.equal(clipFileName('palma-man', 'deal.dealer/dealer-hole', 'i'), 'palma-man_hole-i');
  assert.equal(clipFileName('palma-man', 'reveal.dealer/dealer-hole'), 'palma-man_flip');
  assert.equal(clipFileName('palma-man', 'transition.shoe/to-shoe'), 'palma-man_vila_till_redo');
  assert.equal(clipFileName('palma-man', 'idle.ready/', 'base', 2), 'palma-man_idle_2');
  for (const bad of [['palma-man', 'block'], ['palma-man', 'speak.other/win'], ['palma-man', 'deal.dealer/dealer-hole', 'iv'], ['Palma_Man', 'idle.ready/'], ['palma-man', 'reveal.dealer/dealer-hole', 'i']]) {
    assert.equal(clipFileName(...bad), null, bad.join(' '));
  }
  for (const dealer of ['palma-man', 'kevin-v3', 'mannen-i-blatt', 'jakob-2']) {
    for (const slot of CLIP_SLOTS) {
      for (const variant of slot.variants.length ? slot.variants : ['base']) {
        for (const take of [1, 2]) {
          const name = clipFileName(dealer, slot.id, variant, take);
          const read = slotForFilename(`${name}.mp4`);
          assert.equal(read.slotId, slot.id, name);
          if (slot.variants.length) assert.equal(read.variant, variant, name);
        }
      }
    }
  }
});

test('input validation refuses unknown keys, models, ratios and fields', () => {
  assert.throws(() => normalizePlanInput({ recipe: 'nope' }), /Okänt recept/);
  assert.throws(() => normalizePlanInput({ recipe: 'background-image', extra: 1 }), /Okänt fält/);
  assert.throws(() => normalizePlanInput({ recipe: 'background-image', model: 'gen4_turbo' }), /hör inte till receptet/);
  assert.throws(() => normalizePlanInput({ recipe: 'background-image', ratio: '1280:720' }), /bildformat/);
  assert.throws(() => normalizePlanInput({ recipe: 'background-image', fields: { theme: 'x\u0000' } }), /Ogiltigt värde/);
  assert.throws(() => normalizePlanInput({ recipe: 'background-image', seed: 2 ** 33 }), /Seed/);
  assert.throws(() => normalizePlanInput({ recipe: 'table-image', fields: { table: '../secret' } }), /Ogiltigt id/);
  assert.throws(() => normalizePlanInput({ recipe: 'dealer-clip-i2v', slot: 'nope/x', references: { first: ['a.png'] } }), /Okänt fack/);
});
