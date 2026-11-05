// The Runway journal end to end against a fake fetch in a temporary workspace.
// No real Runway call is ever made: every request goes to fakeRunway() below.
// Tests that need ffmpeg/ffprobe use the paths in studio.local.json and are skipped without them.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { validateMediaStandardV3 } from '../../../packages/presentation/contracts/media-standard-v3.mjs';
import { createRunwayStudio } from '../lib/runway/jobs.mjs';
import { readTools } from '../lib/runway/tools.mjs';

const KEY = `key_test_${'f00d'.repeat(10)}`;
const TOOLS = readTools(fileURLToPath(new URL('../studio.local.json', import.meta.url)));
const HAS_TOOLS = Boolean(TOOLS.ffmpeg && TOOLS.ffprobe);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function png(width, height, pixel) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const [r, g, b] = pixel(x, y), at = y * (width * 3 + 1) + 1 + x * 3;
    raw[at] = r; raw[at + 1] = g; raw[at + 2] = b;
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const GREEN_PNG = png(32, 18, () => [20, 90, 40]);

function fakeRunway({ submit, task, download } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const target = new URL(url);
    const call = { url: target.href, path: target.pathname, method: init.method ?? 'GET', headers: { ...(init.headers ?? {}) }, body: typeof init.body === 'string' ? init.body : null, signal: init.signal };
    calls.push(call);
    if (target.host === 'api.dev.runwayml.com') {
      if (call.method === 'POST' && call.path === '/v1/uploads') return Response.json({ uploadUrl: 'https://upload.example.test/put', fields: { key: 'k' }, runwayUri: 'runway://upload-1' });
      if (call.method === 'POST') return submit ? submit(call) : Response.json({ id: 'task-0001', estimatedCost: { credits: 8 } });
      if (call.method === 'GET' && call.path.startsWith('/v1/tasks/')) {
        const id = decodeURIComponent(call.path.split('/').pop());
        return Response.json(task ? task(id) : { id, status: 'SUCCEEDED', output: ['https://cdn.example.test/out.png'], cost: { credits: 8 } });
      }
    }
    if (target.host === 'upload.example.test') return new Response(null, { status: 204 });
    if (target.host === 'cdn.example.test') return download ? download(call) : new Response(GREEN_PNG, { headers: { 'content-type': 'image/png' } });
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetchImpl, calls };
}

async function setup(t, { fake = {}, tools = TOOLS, timeoutMs = 2000 } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'video-studio-runway-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const media = join(root, 'workspace', 'media');
  await mkdir(join(media, 'backgrounds'), { recursive: true });
  await writeFile(join(media, 'backgrounds', 'layout.png'), GREEN_PNG);
  const runway = fakeRunway(fake);
  let clock = Date.parse('2026-11-05T10:00:00Z');
  const studio = createRunwayStudio({ root, fetchImpl: runway.fetchImpl, keyProvider: () => ({ key: KEY, source: 'env' }), tools, timeoutMs, minPollMs: 0,
    now: () => new Date(clock += 1000) });
  return { root, media, studio, ...runway };
}

async function filesUnder(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) if (entry.isFile()) out.push(join(entry.parentPath ?? entry.path, entry.name));
  return out;
}
async function assertNoKey(root) {
  for (const file of await filesUnder(root)) {
    const text = (await readFile(file)).toString('latin1');
    assert.equal(text.includes(KEY), false, `key found in ${file}`);
  }
}
const planBackground = studio => studio.plan({ recipe: 'background-image', references: { layout: ['backgrounds/layout.png'] }, seed: 11 });

test('plan writes request.json with $ref placeholders and calls nothing', async t => {
  const { studio, calls, root } = await setup(t);
  const planned = await planBackground(studio);
  assert.equal(calls.length, 0);
  const file = join(root, 'workspace', 'runway', '2026-11-05', planned.jobId, 'request.json');
  const text = await readFile(file, 'utf8');
  assert.equal(text, planned.requestText);
  assert.equal(planned.requestSha256, sha(Buffer.from(text)));
  const request = JSON.parse(text);
  for (const key of ['recipe', 'endpoint', 'model', 'body', 'estimate', 'createdAt']) assert.ok(key in request, key);
  assert.deepEqual(request.body.referenceImages[0].uri, { $ref: { path: 'backgrounds/layout.png', sha256: sha(GREEN_PNG), contentType: 'image/png', bytes: GREEN_PNG.length } });
  assert.equal(request.body.seed, 11);
  assert.equal(request.estimate.credits, 8);
  const listed = await studio.list();
  assert.deepEqual(listed.map(job => [job.jobId, job.status, job.canSubmit]), [[planned.jobId, 'planned', true]]);
});

test('submit needs confirm and the exact requestSha256, then sends once with a data URI', async t => {
  const { studio, calls } = await setup(t);
  const planned = await planBackground(studio);
  await assert.rejects(studio.submit(planned.jobId, { requestSha256: planned.requestSha256 }), { code: 'submit_unconfirmed' });
  await assert.rejects(studio.submit(planned.jobId, { confirm: true, requestSha256: 'b'.repeat(64) }), { code: 'submit_sha_mismatch', statusCode: 409 });
  await assert.rejects(studio.submit(planned.jobId, { confirm: true }), { code: 'submit_sha_missing' });
  assert.equal(calls.length, 0);
  const sent = await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
  assert.equal(sent.status, 'submitted');
  assert.equal(sent.submit.taskId, 'task-0001');
  const posts = calls.filter(call => call.method === 'POST');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].path, '/v1/text_to_image');
  assert.equal(posts[0].headers.Authorization, `Bearer ${KEY}`);
  assert.equal(posts[0].headers['X-Runway-Version'], '2024-11-06');
  const body = JSON.parse(posts[0].body);
  assert.equal(body.referenceImages[0].uri, `data:image/png;base64,${GREEN_PNG.toString('base64')}`);
  assert.equal(body.seed, 11);
  await assert.rejects(studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 }), { code: 'submit_locked' });
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
});

test('a reference changed after planning is refused before any call', async t => {
  const { studio, calls, media } = await setup(t);
  const planned = await planBackground(studio);
  await writeFile(join(media, 'backgrounds', 'layout.png'), png(32, 18, () => [1, 2, 3]));
  await assert.rejects(studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 }), { code: 'submit_reference_changed' });
  assert.equal(calls.length, 0);
  assert.equal((await studio.get(planned.jobId, { poll: false })).status, 'planned');
});

for (const [name, submit] of [
  ['HTTP 502', () => new Response('bad gateway', { status: 502 })],
  ['HTTP 408', () => new Response('', { status: 408 })],
  ['2xx without task id', () => Response.json({ ok: true })],
  ['unreadable 2xx', () => new Response('{not json', { status: 200 })],
  ['network error', () => { throw new TypeError('fetch failed'); }],
]) {
  test(`${name}: outcome unknown, no retry, never resent, link-task ties it`, async t => {
    const { studio, calls } = await setup(t, { fake: { submit } });
    const planned = await planBackground(studio);
    const result = await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
    assert.equal(result.status, 'unknown');
    assert.equal(result.canLink, true);
    assert.equal(result.submit.error.code, 'runway_submit_unknown');
    assert.equal(calls.filter(call => call.method === 'POST').length, 1);
    await assert.rejects(studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 }), { code: 'submit_locked' });
    assert.equal(calls.filter(call => call.method === 'POST').length, 1);
    await assert.rejects(studio.linkTask(planned.jobId, { taskId: '../../x y' }), { code: 'link_task_invalid' });
    const linked = await studio.linkTask(planned.jobId, { taskId: 'task-from-portal' });
    assert.equal(linked.status, 'submitted');
    assert.equal(linked.submit.taskId, 'task-from-portal');
    await assert.rejects(studio.linkTask(planned.jobId, { taskId: 'task-other' }), { code: 'link_task_state' });
  });
}

test('a timeout counts as unknown and is not retried', async t => {
  const submit = call => new Promise((_, reject) => call.signal.addEventListener('abort', () => reject(call.signal.reason)));
  const { studio, calls } = await setup(t, { fake: { submit }, timeoutMs: 60 });
  const planned = await planBackground(studio);
  const result = await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
  assert.equal(result.status, 'unknown');
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
});

test('a definite 4xx is rejected, may be sent again, and the key never reaches the journal', async t => {
  let attempt = 0;
  const submit = () => (attempt++ === 0 ? Response.json({ error: `invalid header Bearer ${KEY} and ${KEY}` }, { status: 400 }) : Response.json({ id: 'task-0002' }));
  const { studio, calls, root } = await setup(t, { fake: { submit } });
  const planned = await planBackground(studio);
  const rejected = await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.submit.error.httpStatus, 400);
  assert.equal(rejected.submit.error.message.includes(KEY), false);
  assert.equal(rejected.canSubmit, true);
  const sent = await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
  assert.equal(sent.status, 'submitted');
  assert.equal(sent.submit.attempts, 1);
  assert.equal(calls.filter(call => call.method === 'POST').length, 2);
  await assertNoKey(root);
});

test('job ids, references and coordinate ids cannot leave the workspace', async t => {
  const { studio, root } = await setup(t);
  await writeFile(join(root, 'secret.json'), '{}');
  for (const id of ['..', '../..', '20261105-100000-background-image-abcdef/..', '20261105-100000-background-image-abcdef\\..\\..', '..%2f..', 'C:\\Windows', '20261105-100000-x-abcdef']) {
    await assert.rejects(studio.get(id), { code: 'studio_job_id_invalid' }, id);
    await assert.rejects(studio.submit(id, { confirm: true, requestSha256: 'a'.repeat(64) }), { code: 'studio_job_id_invalid' }, id);
  }
  for (const path of ['../../secret.json', '..\\..\\secret.json', '/etc/passwd', 'C:/Windows/win.ini', 'backgrounds/../../../secret.json', './backgrounds/layout.png', 'backgrounds//layout.png']) {
    await assert.rejects(studio.plan({ recipe: 'background-image', references: { layout: [path] } }), error => ['studio_ref_invalid', 'studio_path_outside'].includes(error.code), path);
  }
  await assert.rejects(studio.plan({ recipe: 'background-image', references: { layout: ['backgrounds/missing.png'] } }), { code: 'studio_ref_missing' });
  await assert.rejects(studio.plan({ recipe: 'table-image', fields: { table: '../secret' } }), { code: 'plan_coordinate_id' });
  await assert.rejects(studio.use('../x'), { code: 'studio_job_id_invalid' });
  const runway = join(root, 'workspace', 'runway');
  assert.deepEqual(await readdir(runway).catch(() => []), []);
});

test('poll, download, V3 manifest and "Använd" (needs ffmpeg/ffprobe)', { skip: !HAS_TOOLS && 'ffmpeg/ffprobe saknas i studio.local.json' }, async t => {
  const { studio, calls, root, media } = await setup(t);
  const planned = await planBackground(studio);
  await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
  const done = await studio.get(planned.jobId);
  assert.equal(done.pollError, null);
  assert.equal(done.status, 'done');
  const download = calls.find(call => call.url.startsWith('https://cdn.example.test/'));
  assert.equal(download.headers.Authorization, undefined);
  const dir = join(root, 'workspace', 'runway', '2026-11-05', planned.jobId);
  const names = await readdir(dir);
  for (const name of ['request.json', 'submit.json', 'task.json', 'output.png', 'output.sha256', 'output.fit.png', 'manifest.v3.json', 'download.json']) assert.ok(names.includes(name), name);
  assert.equal((await readFile(join(dir, 'output.sha256'), 'utf8')).trim(), `${sha(GREEN_PNG)}  output.png`);
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.v3.json'), 'utf8'));
  validateMediaStandardV3(manifest);
  assert.equal(manifest.kind, 'background');
  assert.deepEqual([manifest.width, manifest.height], [1920, 1080]);
  assert.deepEqual(manifest.binding, { sceneCanvas: { width: 1920, height: 1080 } });
  assert.deepEqual(manifest.provenance, { recipeId: 'background-image', recipeVersion: 1, sourceSha256: planned.requestSha256 });
  const mediaBytes = await readFile(join(media, done.result.path));
  assert.equal(sha(mediaBytes), manifest.sha256);
  assert.equal(done.result.path, `generated/background/${manifest.sha256}.png`);
  assert.equal(done.result.v3.status, 'passed');
  const used = await studio.use(planned.jobId, { label: 'Prov' });
  const draft = JSON.parse(await readFile(join(root, used.file), 'utf8'));
  assert.equal(draft.kind, 'background');
  assert.equal(draft.media.path, done.result.path);
  assert.equal('source' in draft.media, false);
  assert.deepEqual(draft.frame, { width: 1920, height: 1080 });
  await assert.rejects(studio.use(planned.jobId), { code: 'use_exists' });
  await assertNoKey(root);
});

test('table graphic: card-target guide at plan, masked to alpha at download', { skip: !HAS_TOOLS && 'ffmpeg/ffprobe saknas' }, async t => {
  const magenta = png(64, 24, (x, y) => (x > 16 && x < 48 && y > 6 && y < 18 ? [20, 80, 30] : [255, 0, 255]));
  const { studio, root } = await setup(t, { fake: { download: () => new Response(magenta) } });
  await mkdir(join(root, 'coordinates', 'tables'), { recursive: true });
  await writeFile(join(root, 'coordinates', 'tables', 'prov-v1.json'), JSON.stringify({ schemaVersion: 1, kind: 'table', id: 'prov-v1',
    media: { path: 'tables/prov-v1.png', width: 2048, height: 768 },
    layouts: { desktop: { anchors: { cardWidth: 0.04, dealer: { x: 0.5, y: 0.3 }, seats: [{ card: { x: 0.2, y: 0.4 } }, { card: { x: 0.8, y: 0.4 } }] } } } }));
  const planned = await studio.plan({ recipe: 'table-image', fields: { table: 'prov-v1' } });
  const request = planned.request;
  assert.equal(request.derived.length, 1);
  assert.equal(request.derived[0].kind, 'table-guide');
  assert.deepEqual(request.derived[0].size, { width: 1920, height: 720 });
  assert.match(request.body.referenceImages[0].uri.$ref.path, /^generated\/guides\/[a-f0-9]{64}\.png$/);
  const guide = join(root, 'workspace', 'media', request.body.referenceImages[0].uri.$ref.path);
  // A pixel on a card box outline (seat 1 at x=0.2: left edge of a 77 px box) is the guide colour; the canvas is magenta.
  const pixel = (x, y) => [...execFileSync(TOOLS.ffmpeg, ['-v', 'error', '-i', guide, '-vf', `crop=1:1:${x}:${y},format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-'])];
  assert.deepEqual(pixel(5, 5), [255, 0, 255]);
  assert.deepEqual(pixel(Math.round(0.2 * 1920 - 38), Math.round(0.4 * 720)), [0xee, 0xd3, 0x92]);
  await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
  const done = await studio.get(planned.jobId);
  assert.equal(done.status, 'done', done.pollError ?? '');
  assert.equal(done.result.path.startsWith('generated/table/'), true);
  const mask = done.result.steps.find(step => step.step === 'mask');
  assert.equal(mask.sampled, true);
  assert.equal(mask.key, '#FF00FF');
  const out = join(root, 'workspace', 'media', done.result.path);
  const alpha = [...execFileSync(TOOLS.ffmpeg, ['-v', 'error', '-i', out, '-vf', 'crop=1:1:2:2,format=rgba', '-frames:v', '1', '-f', 'rawvideo', '-'])];
  assert.equal(alpha[3], 0);
  const inner = [...execFileSync(TOOLS.ffmpeg, ['-v', 'error', '-i', out, '-vf', 'crop=1:1:32:12,format=rgba', '-frames:v', '1', '-f', 'rawvideo', '-'])];
  assert.equal(inner[3], 255);
  assert.equal(done.result.v3.kind, 'table');
  assert.equal(done.result.v3.status, 'unverified'); // placement always needs review
  const used = await studio.use(planned.jobId);
  const draft = JSON.parse(await readFile(join(root, used.file), 'utf8'));
  assert.equal(draft.layouts.desktop.anchors.seats.length, 2);
  assert.deepEqual(draft.calibration, { status: 'uncalibrated' });
});

test('dealer clip via wan3: the last keyframe carries the card target', { skip: !HAS_TOOLS && 'ffmpeg/ffprobe saknas' }, async t => {
  const { studio, root, media, calls } = await setup(t);
  await mkdir(join(media, 'dealers', 'x'), { recursive: true });
  await writeFile(join(media, 'dealers', 'x', 'redo.png'), png(108, 192, () => [0, 255, 0]));
  const planned = await studio.plan({ recipe: 'dealer-clip-i2v', model: 'wan3', ratio: 'auto_720p', duration: 2, slot: 'deal.player.left/box0', references: { first: ['dealers/x/redo.png'] } });
  const [first, last] = planned.request.body.promptImage;
  assert.equal(first.uri.$ref.path, 'dealers/x/redo.png');
  assert.match(last.uri.$ref.path, /^generated\/guides\//);
  assert.equal(planned.request.derived[0].note, 'kortmål plats 1 i sista bildrutan');
  // Seat 1 is at (110, 1025) on the 1080x1920 plane: (11, 102) on this 108x192 pose; the card is white.
  const guide = join(media, last.uri.$ref.path);
  const rgb = [...execFileSync(TOOLS.ffmpeg, ['-v', 'error', '-i', guide, '-vf', 'crop=1:1:11:102,format=rgb24', '-frames:v', '1', '-f', 'rawvideo', '-'])];
  assert.deepEqual(rgb, [255, 255, 255]);
  assert.equal(calls.length, 0);
  assert.ok(await readFile(join(root, 'workspace', 'runway', '2026-11-05', planned.jobId, 'guide-last.png')));
});

test('aleph2: at most three running jobs (needs ffmpeg/ffprobe)', { skip: !HAS_TOOLS && 'ffmpeg/ffprobe saknas' }, async t => {
  const { studio, media, calls } = await setup(t, { fake: { submit: () => Response.json({ id: `task-${calls.length}` }), task: id => ({ id, status: 'RUNNING', progress: 0.2 }) } });
  await mkdir(join(media, 'bank'), { recursive: true });
  execFileSync(TOOLS.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=green:s=108x192:r=24:d=1', '-pix_fmt', 'yuv420p', join(media, 'bank', 'block.mp4')]);
  const jobs = [];
  for (let i = 0; i < 4; i += 1) jobs.push(await studio.plan({ recipe: 'dealer-clip-v2v', references: { video: ['bank/block.mp4'], keyframe: ['backgrounds/layout.png'] } }));
  assert.equal(jobs[0].request.estimate.credits, 28);
  for (const job of jobs.slice(0, 3)) assert.equal((await studio.submit(job.jobId, { confirm: true, requestSha256: job.requestSha256 })).status, 'submitted');
  await assert.rejects(studio.submit(jobs[3].jobId, { confirm: true, requestSha256: jobs[3].requestSha256 }), { code: 'submit_parallel_limit' });
  const running = await studio.get(jobs[0].jobId);
  assert.equal(running.status, 'running');
  const post = JSON.parse(calls.find(call => call.path === '/v1/video_to_video').body);
  assert.match(post.videoUri, /^data:video\/mp4;base64,/);
  assert.match(post.keyframes[0].uri, /^data:image\/png;base64,/);
});
