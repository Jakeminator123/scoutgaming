// Payload shape per recipe, with placeholder references. Pure: no files, no network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_POSITIONS, RECIPES, buildPlan, derivationsFor, normalizePlanInput, publicRecipes } from '../lib/runway/recipes.mjs';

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
