// "Använd" för ett hämtat dealerklipp (lib/clipmap/use-clip.mjs): klippet hamnar i dealerfilen under
// jobbets fack med variant och poser, kopian heter som klippkartan och sha256 och rutor mäts.
// Allt i en tillfällig app-rot; inga nätverksanrop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clipPlanFor, useDealerClip } from '../lib/clipmap/use-clip.mjs';
import { readTools } from '../lib/runway/tools.mjs';
import { sha256File } from '../lib/v3/measure.mjs';
import { validateDealer } from '../lib/coordinates/validate.mjs';

const TOOLS = readTools(fileURLToPath(new URL('../studio.local.json', import.meta.url)));
const HAS_TOOLS = Boolean(TOOLS.ffmpeg && TOOLS.ffprobe);
const DEALER = {
  schemaVersion: 1, kind: 'dealer', id: 'prov-dealer', label: 'Provdealer', plane: { width: 1080, height: 1920, fps: 24 },
  chroma: { color: '#00FF00', threshold: .23, softness: .15 }, body: { crownY: 165, handY: 915, waistY: 814, cropHeight: 990 },
  card: { width: 78, height: 106 }, positions: { 3: { cx: 396, cy: 1105 } }, reference: null, clips: [],
};
let counter = 0;
const jobId = recipe => `20261105-120000-${recipe}-${String(++counter).padStart(6, '0')}`;

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), 'video-studio-use-'));
  await mkdir(join(root, 'coordinates', 'dealers'), { recursive: true });
  await writeFile(join(root, 'coordinates', 'dealers', 'prov-dealer.json'), JSON.stringify(DEALER, null, 2));
  await mkdir(join(root, 'workspace', 'media', 'generated', 'dealer-video'), { recursive: true });
  await writeFile(join(root, 'workspace', 'media', 'index.json'), JSON.stringify({ schemaVersion: 1, generatedAt: 'x', files: {} }));
  return root;
}
async function job(root, { recipe = 'dealer-clip-i2v', slot = 'deal.player.centre/box2', fields = { variant: 'iv', dealer: 'prov-dealer' }, bytes = 'klipp-1', file = null } = {}) {
  const id = jobId(recipe), dir = join(root, 'workspace', 'runway', '2026-11-05', id);
  await mkdir(dir, { recursive: true });
  const media = join(root, 'workspace', 'media', 'generated', 'dealer-video', `${id}.mp4`);
  if (file) await copyFile(file, media); else await writeFile(media, bytes);
  await writeFile(join(dir, 'request.json'), JSON.stringify({ schemaVersion: 1, jobId: id, recipe: { id: recipe, version: 1 }, slot: slot ? { id: slot, label: slot } : null, input: { fields } }));
  await writeFile(join(dir, 'download.json'), JSON.stringify({ media: { path: `generated/dealer-video/${id}.mp4`, sha256: await sha256File(media) } }));
  return id;
}
// Mätningen utan ffprobe: riktig sha256, påhittat antal rutor.
const fakeMeasure = frames => async file => ({ sha256: await sha256File(file), size: 7, width: 1080, height: 1920, video: { fps: 24, frames, durationMs: frames * 1000 / 24, hasAudio: false } });

test('Använd lägger klippet i dealerfilen under facket, med variant, poser, sha256 och rutor', async t => {
  const root = await workspace();
  t.after(() => rm(root, { recursive: true, force: true }));
  const id = await job(root);
  const used = await useDealerClip(id, { root, measure: fakeMeasure(40), now: () => new Date('2026-11-05T12:00:00Z') });
  assert.deepEqual([used.id, used.file, used.kind, used.slot, used.variant, used.frames, used.added, used.clipIndex],
    ['prov-dealer', 'coordinates/dealers/prov-dealer.json', 'dealer', 'deal.player.centre/box2', 'iv', 40, true, 0]);
  assert.deepEqual(used.poses, { start: 'VILA', end: 'VILA' });
  assert.equal(used.path, 'dealers/prov-dealer/clips/prov-dealer_pos3-iv.mp4');
  const copy = join(root, 'workspace', 'media', ...used.path.split('/'));
  assert.equal(await readFile(copy, 'utf8'), 'klipp-1');
  assert.equal(used.sha256, await sha256File(copy));
  const doc = JSON.parse(await readFile(join(root, 'coordinates', 'dealers', 'prov-dealer.json'), 'utf8'));
  assert.doesNotThrow(() => validateDealer(doc));
  assert.equal(doc.clips.length, 1);
  const [clip] = doc.clips;
  assert.deepEqual([clip.slot, clip.path, clip.sha256, clip.frames, clip.fps, clip.variant, clip.confirmed, clip.hasAudio], ['deal.player.centre/box2', used.path, used.sha256, 40, 24, 'iv', false, false]);
  assert.deepEqual(clip.poses, { start: 'VILA', end: 'VILA' });
  assert.equal(clip.runway.jobId, id);
  const index = JSON.parse(await readFile(join(root, 'workspace', 'media', 'index.json'), 'utf8'));
  assert.deepEqual([index.files[used.path].status, index.files[used.path].sha256, index.files[used.path].frames], ['ok', used.sha256, 40]);
  // Samma jobb igen: ingen dubblett.
  const again = await useDealerClip(id, { root, measure: fakeMeasure(40) });
  assert.equal(again.added, false);
  assert.equal(JSON.parse(await readFile(join(root, 'coordinates', 'dealers', 'prov-dealer.json'), 'utf8')).clips.length, 1);
  // Ett nytt klipp i samma fack och variant blir en ny tagning, utan att skriva över det första.
  const second = await useDealerClip(await job(root, { bytes: 'klipp-2' }), { root, measure: fakeMeasure(41) });
  assert.equal(second.path, 'dealers/prov-dealer/clips/prov-dealer_pos3-iv_2.mp4');
  assert.equal(await readFile(copy, 'utf8'), 'klipp-1');
  // Dolt kort i bas (REDO → VILA) och vila utan variant.
  const hole = await useDealerClip(await job(root, { slot: 'deal.dealer/dealer-hole', fields: { variant: 'base', dealer: 'prov-dealer' }, bytes: 'hole' }), { root, measure: fakeMeasure(28) });
  assert.deepEqual([hole.path, hole.variant, hole.poses], ['dealers/prov-dealer/clips/prov-dealer_hole.mp4', 'base', { start: 'REDO', end: 'VILA' }]);
  const rest = await useDealerClip(await job(root, { recipe: 'dealer-clip-v2v', slot: 'idle.ready/', fields: { variant: 'base', dealer: 'prov-dealer', extra: '' }, bytes: 'vila' }), { root, measure: fakeMeasure(39) });
  assert.deepEqual([rest.path, rest.variant, rest.poses], ['dealers/prov-dealer/clips/prov-dealer_idle.mp4', null, { start: 'VILA', end: 'VILA' }]);
  assert.equal(Object.hasOwn(rest, 'role'), false, 'en vanlig vila får ingen roll (standard)');
  // En reaktion i vilan är ett beteende: variant med behaviour, aldrig standardvila.
  const reaction = await useDealerClip(await job(root, { slot: 'idle.ready/', fields: { variant: 'base', dealer: 'prov-dealer', reaction: 'settle.win' }, bytes: 'reaktion' }), { root, measure: fakeMeasure(48) });
  assert.deepEqual([reaction.role, reaction.behaviour, reaction.path], ['variant', true, 'dealers/prov-dealer/clips/prov-dealer_idle_2.mp4']);
  const saved = JSON.parse(await readFile(join(root, 'coordinates', 'dealers', 'prov-dealer.json'), 'utf8'));
  assert.doesNotThrow(() => validateDealer(saved));
  assert.deepEqual(saved.clips.filter(row => row.slot === 'idle.ready/').map(row => [row.path.split('/').at(-1), row.role ?? null, row.behaviour ?? null]),
    [['prov-dealer_idle.mp4', null, null], ['prov-dealer_idle_2.mp4', 'variant', true]]);
});

test('Använd vägrar block, saknad dealer, fel variant, andra recept och omätta klipp', async t => {
  const root = await workspace();
  t.after(() => rm(root, { recursive: true, force: true }));
  await assert.rejects(useDealerClip(await job(root, { recipe: 'dealer-clip-v2v', slot: 'block' }), { root, measure: fakeMeasure(10) }), { code: 'use_clip_block' });
  await assert.rejects(useDealerClip(await job(root, { fields: { variant: 'iv', dealer: '' } }), { root, measure: fakeMeasure(10) }), { code: 'use_clip_dealer' });
  await assert.rejects(useDealerClip(await job(root, { slot: 'reveal.dealer/dealer-hole', fields: { variant: 'i', dealer: 'prov-dealer' } }), { root, measure: fakeMeasure(10) }), { code: 'use_clip_variant' });
  await assert.rejects(useDealerClip(await job(root, { recipe: 'background-image', slot: null }), { root, measure: fakeMeasure(10) }), { code: 'use_clip_kind' });
  await assert.rejects(useDealerClip(await job(root, { fields: { variant: 'base', dealer: 'finns-inte' } }), { root, measure: fakeMeasure(10) }), { code: 'use_clip_coordinate', statusCode: 404 });
  await assert.rejects(useDealerClip(await job(root), { root, measure: fakeMeasure(0) }), { code: 'use_clip_frames' });
  await assert.rejects(readFile(join(root, 'workspace', 'media', 'dealers', 'prov-dealer', 'clips', 'prov-dealer_pos3-iv.mp4')), { code: 'ENOENT' }, 'kopian tas bort när mätningen misslyckas');
  await assert.rejects(useDealerClip('../x', { root }), { code: 'studio_job_id_invalid' });
  assert.throws(() => clipPlanFor({ request: { recipe: { id: 'dealer-clip-i2v' }, slot: { id: 'idle.ready/' }, input: { fields: { dealer: 'x' } } } }), { code: 'use_not_ready' });
  // Dealerfilen är orörd efter alla vägranden.
  assert.equal(JSON.parse(await readFile(join(root, 'coordinates', 'dealers', 'prov-dealer.json'), 'utf8')).clips.length, 0);
});

test('Använd mäter rutor med ffprobe på riktigt klipp (needs ffmpeg/ffprobe)', { skip: !HAS_TOOLS && 'ffmpeg/ffprobe saknas i studio.local.json' }, async t => {
  const root = await workspace();
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'studio.local.json'), JSON.stringify({ roots: {}, tools: TOOLS }));
  const mp4 = join(root, 'prov.mp4');
  execFileSync(TOOLS.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=green:s=108x192:r=24:d=1.25', '-pix_fmt', 'yuv420p', mp4]);
  const used = await useDealerClip(await job(root, { file: mp4 }), { root });
  assert.equal(used.frames, 30);
  assert.equal(used.sha256, await sha256File(mp4));
  const [clip] = JSON.parse(await readFile(join(root, 'coordinates', 'dealers', 'prov-dealer.json'), 'utf8')).clips;
  assert.deepEqual([clip.frames, clip.fps, clip.width, clip.height], [30, 24, 108, 192]);
});

test('clipPlanFor: en reaktion i vilan blir variant med behaviour på båda vägarna; vanlig vila och giv får ingen roll', () => {
  const planned = (slot, fields) => clipPlanFor({ request: { recipe: { id: 'dealer-clip-i2v' }, slot: { id: slot }, input: { fields: { dealer: 'prov-dealer', ...fields } } },
    download: { media: { path: 'generated/dealer-video/x.mp4' } } });
  const reaction = planned('idle.ready/', { reaction: 'turn.player' });
  assert.deepEqual([reaction.role, reaction.behaviour, reaction.name], ['variant', true, 'prov-dealer_idle']);
  for (const plain of [planned('idle.ready/', { reaction: '' }), planned('idle.ready/', {}), planned('deal.player.centre/box2', { variant: 'iv' })]) {
    assert.equal(Object.hasOwn(plain, 'role'), false); assert.equal(Object.hasOwn(plain, 'behaviour'), false);
  }
});
