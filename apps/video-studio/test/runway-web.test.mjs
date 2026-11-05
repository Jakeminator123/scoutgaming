// Runway på webben (/skapa) från plan till Använd, med lagret i minnet (test/fixtures/memory-storage.mjs) och
// en fejkad fetch: inget anrop når Runway, Blob eller Neon. Mätningen är serverns egen (sharp för bilder,
// mediabunny för video); inget här kräver ffmpeg.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } from 'mediabunny';
import { validateMediaStandardV3 } from '../../../packages/presentation/contracts/media-standard-v3.mjs';
import { createRunwayStudio } from '../lib/runway/jobs.mjs';
import { useDealerClip } from '../lib/clipmap/use-clip.mjs';
import { createBudget, dailyCreditLimit, usageKey } from '../lib/runway/budget.mjs';
import { isJsonKey, mediaKey, parseKey, runwayKey } from '../lib/storage/keys.mjs';
import { validateDealer } from '../lib/coordinates/validate.mjs';
import { everything, memoryStorage, seedMedia } from './fixtures/memory-storage.mjs';

const KEY = `key_test_${'beef'.repeat(10)}`;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const png = (width, height, background) => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
const pixel = async (bytes, x, y) => {
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * 4;
  return [...data.subarray(i, i + 4)];
};

/** En MP4 (VP9) utan avkodbart innehåll: rätt behållare, mått, 24 fps och antal rutor. */
async function mp4({ width = 108, height = 192, frames = 30, fps = 24 } = {}) {
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const source = new EncodedVideoPacketSource('vp9');
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  for (let i = 0; i < frames; i += 1) {
    await source.add(new EncodedPacket(new Uint8Array([0x82, 0x49, 0x83, 0x42, i & 255]), i === 0 ? 'key' : 'delta', i / fps, 1 / fps),
      i === 0 ? { decoderConfig: { codec: 'vp09.00.10.08', codedWidth: width, codedHeight: height } } : undefined);
  }
  await output.finalize();
  return Buffer.from(output.target.buffer);
}

function fakeRunway({ submit, task, download } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const target = new URL(url);
    const call = { url: target.href, path: target.pathname, method: init.method ?? 'GET', headers: { ...(init.headers ?? {}) }, body: typeof init.body === 'string' ? init.body : null, signal: init.signal };
    calls.push(call);
    if (target.host === 'api.dev.runwayml.com') {
      if (call.method === 'POST' && call.path === '/v1/uploads') return Response.json({ uploadUrl: 'https://upload.example.test/put', fields: { key: 'k' }, runwayUri: 'runway://upload-1' });
      if (call.method === 'POST') return submit ? submit(call) : Response.json({ id: `task-${calls.length}`, estimatedCost: { credits: 8 } });
      if (call.method === 'GET' && call.path.startsWith('/v1/tasks/')) {
        const id = decodeURIComponent(call.path.split('/').pop());
        return Response.json(task ? task(id) : { id, status: 'SUCCEEDED', output: ['https://cdn.example.test/out'], cost: { credits: 8 } });
      }
    }
    if (target.host === 'upload.example.test') return new Response(null, { status: 204 });
    if (target.host === 'cdn.example.test') return new Response(await download(call));
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetchImpl, calls };
}

let LAYOUT = null;
async function setup(t, { fake = {}, env = {}, timeoutMs = 2000 } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'video-studio-web-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'package.json'), '{"name":"scoutgaming-video-studio"}');
  const storage = memoryStorage();
  LAYOUT ??= await png(32, 18, '#145a28');
  await seedMedia(storage, 'backgrounds/layout.png', LAYOUT);
  const runway = fakeRunway({ download: () => png(1920, 1080, '#203040'), ...fake });
  let clock = Date.parse('2026-11-05T10:00:00Z');
  const now = () => new Date(clock += 1000);
  const options = { root, storage, env: { VERCEL: '1', ...env }, fetchImpl: runway.fetchImpl, keyProvider: () => ({ key: KEY, source: 'env' }), timeoutMs, minPollMs: 0, now };
  const studio = createRunwayStudio(options);
  return { root, storage, studio, options, now, advance: ms => { clock += ms; }, ...runway };
}
const planBackground = (studio, extra = {}) => studio.plan({ recipe: 'background-image', references: { layout: ['backgrounds/layout.png'] }, seed: 11, ...extra });
const posts = calls => calls.filter(call => call.method === 'POST' && call.url.startsWith('https://api.dev.runwayml.com/v1/') && call.path !== '/v1/uploads');
const json = (storage, key) => JSON.parse(storage.objects.get(key).text);

test('nycklarna: dagens förbrukning ligger direkt under datumet, journalens filer under jobbet', () => {
  assert.deepEqual(parseKey('croupier/skapa/runway/2026-11-05/usage.json'), { type: 'runway-usage', date: '2026-11-05' });
  assert.equal(isJsonKey('croupier/skapa/runway/2026-11-05/usage.json'), true);
  assert.equal(usageKey('2026-11-05'), 'croupier/skapa/runway/2026-11-05/usage.json');
  for (const key of ['croupier/skapa/runway/2026-11-05/other.json', 'croupier/skapa/runway/2026-11-05/usage.json/x', 'croupier/skapa/runway/usage.json']) assert.equal(parseKey(key), null, key);
  assert.equal(parseKey(runwayKey('20261105-100000-background-image-abcdef', 'submit.json')).type, 'runway');
  assert.throws(() => usageKey('../x'), { code: 'budget_date' });
});

test('taket är av som förval; satt blir det ett heltal, ogiltigt stoppar', () => {
  assert.deepEqual(dailyCreditLimit({}), { limit: null, source: 'unset' });
  assert.deepEqual(dailyCreditLimit({ SKAPA_RUNWAY_DAILY_CREDITS: '' }), { limit: null, source: 'unset' });
  assert.deepEqual(dailyCreditLimit({ SKAPA_RUNWAY_DAILY_CREDITS: ' 1500 ' }), { limit: 1500, source: 'env' });
  assert.deepEqual(dailyCreditLimit({ SKAPA_RUNWAY_DAILY_CREDITS: '0' }), { limit: 0, source: 'env' });
  for (const raw of ['abc', '-1', '1.5', '99999999']) assert.deepEqual(dailyCreditLimit({ SKAPA_RUNWAY_DAILY_CREDITS: raw }), { limit: null, source: 'invalid' }, raw);
});

test('plan skriver request.json i lagret exklusivt, med $ref-platshållare, och anropar ingenting', async t => {
  const { studio, storage, calls, root } = await setup(t);
  const planned = await planBackground(studio);
  assert.equal(calls.length, 0);
  const key = runwayKey(planned.jobId, 'request.json');
  assert.equal(storage.objects.get(key).text, planned.requestText);
  assert.equal(planned.requestSha256, sha(Buffer.from(planned.requestText)));
  assert.deepEqual(planned.request.body.referenceImages[0].uri, { $ref: { path: 'backgrounds/layout.png', sha256: sha(LAYOUT), contentType: 'image/png', bytes: LAYOUT.length } });
  const [listed] = await studio.list();
  assert.deepEqual([listed.jobId, listed.status, listed.canSubmit, listed.journal], [planned.jobId, 'planned', true, `croupier/skapa/runway/2026-11-05/${planned.jobId}/`]);
  assert.equal(existsSync(join(root, 'workspace')), false, 'inget skrivs på disk');
  await assert.rejects(studio.plan({ recipe: 'background-image', references: { layout: ['backgrounds/finns-inte.png'] } }), { code: 'studio_ref_missing', statusCode: 404 });
  await assert.rejects(studio.plan({ recipe: 'background-image', references: { layout: ['../x.png'] } }), { code: 'studio_ref_invalid' });
  const status = await studio.status();
  assert.deepEqual([status.mode, status.configured, status.tools, status.budget.used, status.budget.limit], ['web', true, null, 0, null]);
});

test('submit kräver bekräftelse och exakt sha256, skickar en gång och journalför dagens förbrukning', async t => {
  const { studio, storage, calls } = await setup(t);
  const planned = await planBackground(studio);
  await assert.rejects(studio.submit(planned.jobId, { requestSha256: planned.requestSha256 }), { code: 'submit_unconfirmed' });
  await assert.rejects(studio.submit(planned.jobId, { confirm: true, requestSha256: 'b'.repeat(64) }), { code: 'submit_sha_mismatch', statusCode: 409 });
  assert.equal(calls.length, 0);
  const sent = await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
  assert.equal(sent.status, 'submitted');
  const [post] = posts(calls);
  assert.equal(post.headers.Authorization, `Bearer ${KEY}`);
  assert.equal(JSON.parse(post.body).referenceImages[0].uri, `data:image/png;base64,${LAYOUT.toString('base64')}`);
  const submitted = json(storage, runwayKey(planned.jobId, 'submit.json'));
  assert.deepEqual([submitted.status, submitted.taskId, submitted.requestSha256], ['submitted', sent.submit.taskId, planned.requestSha256]);
  const usage = json(storage, usageKey('2026-11-05'));
  assert.deepEqual([usage.used, usage.jobs[planned.jobId].status, usage.jobs[planned.jobId].credits], [8, 'submitted', 8]);
  await assert.rejects(studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 }), { code: 'submit_locked' });
  assert.equal(posts(calls).length, 1);
  assert.deepEqual((await studio.status()).budget, { date: '2026-11-05', limit: null, limitSource: 'unset', used: 8, remaining: null });
  for (const [key, text] of everything(storage)) assert.equal(text.includes(KEY), false, `nyckeln finns i ${key}`);
});

test('submit.json skapas exklusivt: en annan instans som hinner först stoppar anropet och släpper reservationen', async t => {
  const { studio, storage, calls } = await setup(t);
  const planned = await planBackground(studio);
  const submitKey = runwayKey(planned.jobId, 'submit.json');
  storage.hooks.beforeWrite = async (key, store) => {
    if (key !== submitKey || store.objects.has(key)) return;
    store.objects.set(key, { text: `${JSON.stringify({ status: 'sending', claimId: 'annan', startedAt: '2026-11-05T10:00:00Z' })}\n`, etag: 'annan-instans' });
  };
  await assert.rejects(studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 }), { code: 'submit_changed', statusCode: 409 });
  assert.equal(posts(calls).length, 0, 'inget betalt anrop');
  assert.equal(json(storage, submitKey).claimId, 'annan', 'den andras submit.json skrivs inte över');
  const usage = json(storage, usageKey('2026-11-05'));
  assert.deepEqual([usage.used, usage.jobs[planned.jobId].status], [0, 'released']);
});

test('dagligt tak: 429 runway_daily_budget före anropet, en avvisning räknas inte, ogiltigt tak stoppar', async t => {
  const { studio, calls } = await setup(t, { env: { SKAPA_RUNWAY_DAILY_CREDITS: '10' } });
  const first = await planBackground(studio), second = await planBackground(studio);
  assert.equal((await studio.submit(first.jobId, { confirm: true, requestSha256: first.requestSha256 })).status, 'submitted');
  await assert.rejects(studio.submit(second.jobId, { confirm: true, requestSha256: second.requestSha256 }), error => {
    assert.equal(error.code, 'runway_daily_budget'); assert.equal(error.statusCode, 429); assert.match(error.message, /8 av 10 credits/);
    return true;
  });
  assert.equal(posts(calls).length, 1);
  assert.equal((await studio.get(second.jobId, { poll: false })).status, 'planned', 'jobbet kan skickas en annan dag');
  assert.deepEqual((await studio.status()).budget, { date: '2026-11-05', limit: 10, limitSource: 'env', used: 8, remaining: 2 });

  let attempt = 0;
  const rejecting = await setup(t, { env: { SKAPA_RUNWAY_DAILY_CREDITS: '10' },
    fake: { submit: () => (attempt++ === 0 ? Response.json({ error: 'bad' }, { status: 400 }) : Response.json({ id: 'task-ok' })) } });
  const job = await planBackground(rejecting.studio);
  assert.equal((await rejecting.studio.submit(job.jobId, { confirm: true, requestSha256: job.requestSha256 })).status, 'rejected');
  assert.equal((await rejecting.studio.status()).budget.used, 0, 'en säker avvisning är obetald');
  assert.equal((await rejecting.studio.submit(job.jobId, { confirm: true, requestSha256: job.requestSha256 })).status, 'submitted');
  assert.equal((await rejecting.studio.status()).budget.used, 8, 'samma jobb räknas en gång');

  const invalid = await setup(t, { env: { SKAPA_RUNWAY_DAILY_CREDITS: 'femton' } });
  const blocked = await planBackground(invalid.studio);
  await assert.rejects(invalid.studio.submit(blocked.jobId, { confirm: true, requestSha256: blocked.requestSha256 }), { code: 'runway_budget_invalid', statusCode: 503 });
  assert.equal(posts(invalid.calls).length, 0);
});

test('parallella reservationer krockar på etag men räknas en gång var och aldrig dubbelt', async t => {
  const storage = memoryStorage();
  const budget = createBudget({ storage, env: { SKAPA_RUNWAY_DAILY_CREDITS: '20' }, now: () => new Date('2026-11-05T10:00:00Z') });
  let raced = false;
  storage.hooks.beforeWrite = async (key, store) => {
    if (raced || key !== usageKey('2026-11-05')) return;
    raced = true;
    // En annan instans hinner skriva sin reservation mellan läsning och skrivning.
    await createBudget({ storage: store, env: { SKAPA_RUNWAY_DAILY_CREDITS: '20' }, now: () => new Date('2026-11-05T10:00:00Z') }).reserve('20261105-100000-background-image-000001', 8);
  };
  const ours = await budget.reserve('20261105-100000-background-image-000002', 8);
  assert.equal(raced, true);
  const usage = json(storage, usageKey('2026-11-05'));
  assert.deepEqual([usage.used, Object.keys(usage.jobs).length], [16, 2]);
  await assert.rejects(budget.reserve('20261105-100000-background-image-000002', 8), { code: 'job_busy' });
  await assert.rejects(budget.reserve('20261105-100000-background-image-000003', 8), { code: 'runway_daily_budget' });
  await budget.settle(ours, { status: 'unknown' });
  assert.equal(json(storage, usageKey('2026-11-05')).used, 16, 'ett osäkert utfall räknas');
});

test('timeout: osäkert utfall, ingen omsändning; ett färskt "sending" från en annan instans kopplas inte', async t => {
  const submit = call => new Promise((_, reject) => call.signal.addEventListener('abort', () => reject(call.signal.reason)));
  const { studio, storage, calls, now } = await setup(t, { fake: { submit }, timeoutMs: 60 });
  const planned = await planBackground(studio);
  const result = await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
  assert.deepEqual([result.status, result.canLink, result.submit.error.code], ['unknown', true, 'runway_submit_unknown']);
  assert.equal(posts(calls).length, 1);
  await assert.rejects(studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 }), { code: 'submit_locked' });
  assert.equal(json(storage, usageKey('2026-11-05')).jobs[planned.jobId].status, 'unknown');
  const linked = await studio.linkTask(planned.jobId, { taskId: 'task-from-portal' });
  assert.deepEqual([linked.status, linked.submit.taskId], ['submitted', 'task-from-portal']);

  const other = await planBackground(studio);
  const key = runwayKey(other.jobId, 'submit.json');
  storage.objects.set(key, { text: `${JSON.stringify({ status: 'sending', startedAt: now().toISOString(), attempts: [] })}\n`, etag: 'x' });
  const busy = await studio.get(other.jobId, { poll: false });
  assert.deepEqual([busy.status, busy.canLink, busy.canSubmit], ['sending', false, false]);
  await assert.rejects(studio.linkTask(other.jobId, { taskId: 'task-x' }), { code: 'link_task_state' });
});

test('poll och hämtning: resultatet i lagret, indexposten med serverns mätning, manifest och Använd', async t => {
  const { studio, storage, calls } = await setup(t);
  const planned = await planBackground(studio);
  await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
  const done = await studio.get(planned.jobId);
  assert.equal(done.pollError, null);
  assert.equal(done.status, 'done');
  assert.equal(calls.find(call => call.url.startsWith('https://cdn.example.test/')).headers.Authorization, undefined);
  const manifest = json(storage, runwayKey(planned.jobId, 'manifest.v3.json'));
  validateMediaStandardV3(manifest);
  assert.deepEqual([manifest.kind, manifest.width, manifest.height], ['background', 1920, 1080]);
  assert.equal(done.result.path, `generated/background/${manifest.sha256}.png`);
  assert.equal(done.result.file, done.result.path);
  assert.equal(done.result.v3.status, 'passed');
  assert.deepEqual(done.result.steps, [], 'rätt mått från början: ingen passning');
  assert.ok(storage.objects.get(mediaKey(manifest.sha256, 'png')).bytes);
  const index = json(storage, 'croupier/skapa/media/index.json').files[done.result.path];
  assert.deepEqual([index.status, index.sha256, index.width, index.height, index.measuredBy, index.runway.jobId], ['ok', manifest.sha256, 1920, 1080, 'sharp', planned.jobId]);
  const download = json(storage, runwayKey(planned.jobId, 'download.json'));
  assert.equal(download.media.measuredBy, 'sharp');
  assert.equal(json(storage, runwayKey(planned.jobId, 'output.json')).sha256, manifest.sha256);
  const references = (await studio.references()).references.map(row => row.path);
  assert.ok(references.includes(done.result.path), 'resultatet blir en referens');
  const used = await studio.use(planned.jobId, { label: 'Prov' });
  const draft = json(storage, `croupier/skapa/coordinates/backgrounds/${used.id}.json`);
  assert.deepEqual([draft.kind, draft.media.path, draft.frame], ['background', done.result.path, { width: 1920, height: 1080 }]);
  await assert.rejects(studio.use(planned.jobId), { code: 'use_exists' });
  for (const [key, text] of everything(storage)) assert.equal(text.includes(KEY), false, `nyckeln finns i ${key}`);
});

test('passning utan ffmpeg: fel mått skalas och beskärs till 1920×1080; råfilen sparas', async t => {
  const { studio, storage } = await setup(t, { fake: { download: () => png(64, 36, '#405060') } });
  const planned = await planBackground(studio);
  await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
  const done = await studio.get(planned.jobId);
  assert.equal(done.status, 'done', done.pollError ?? '');
  assert.deepEqual(done.result.steps.map(step => [step.step, step.from, step.to]), [['fit', { width: 64, height: 36 }, { width: 1920, height: 1080 }]]);
  assert.deepEqual([done.result.width, done.result.height, done.result.v3.status], [1920, 1080, 'passed']);
  const raw = json(storage, runwayKey(planned.jobId, 'output.json'));
  assert.ok(storage.objects.get(mediaKey(raw.sha256, 'png')).bytes, 'det betalda originalet ligger kvar');
  assert.notEqual(raw.sha256, done.result.path.split('/').pop().split('.')[0]);
});

test('bordsgrafik: kortmålsbild med sharp vid planering, maskad till alfa vid hämtning', async t => {
  const magenta = await sharp({ create: { width: 64, height: 24, channels: 3, background: '#FF00FF' } })
    .composite([{ input: await png(30, 10, '#145028'), left: 17, top: 7 }]).png().toBuffer();
  const { studio, storage, root } = await setup(t, { fake: { download: () => magenta } });
  await mkdir(join(root, 'coordinates', 'tables'), { recursive: true });
  await writeFile(join(root, 'coordinates', 'tables', 'prov-v1.json'), JSON.stringify({ schemaVersion: 1, kind: 'table', id: 'prov-v1',
    media: { path: 'tables/prov-v1.png', width: 2048, height: 768 },
    layouts: { desktop: { anchors: { cardWidth: 0.04, dealer: { x: 0.5, y: 0.3 }, seats: [{ card: { x: 0.2, y: 0.4 } }, { card: { x: 0.8, y: 0.4 } }] } } } }));
  const planned = await studio.plan({ recipe: 'table-image', fields: { table: 'prov-v1' } });
  assert.equal(planned.request.derived.length, 1);
  assert.deepEqual(planned.request.derived[0].size, { width: 1920, height: 720 });
  const guideRef = planned.request.body.referenceImages[0].uri.$ref;
  assert.match(guideRef.path, /^generated\/guides\/[a-f0-9]{64}\.png$/);
  const guide = storage.objects.get(mediaKey(guideRef.sha256, 'png')).bytes;
  assert.deepEqual((await pixel(guide, 5, 5)).slice(0, 3), [255, 0, 255]);
  assert.deepEqual((await pixel(guide, Math.round(0.2 * 1920 - 38), Math.round(0.4 * 720))).slice(0, 3), [0xee, 0xd3, 0x92]);
  assert.equal(json(storage, 'croupier/skapa/media/index.json').files[guideRef.path].sha256, guideRef.sha256);
  await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
  const done = await studio.get(planned.jobId);
  assert.equal(done.status, 'done', done.pollError ?? '');
  const mask = done.result.steps.find(step => step.step === 'mask');
  assert.deepEqual([mask.sampled, mask.key], [true, '#FF00FF']);
  const out = storage.objects.get(mediaKey(done.result.path.split('/').pop().split('.')[0], 'png')).bytes;
  assert.equal((await pixel(out, 2, 2))[3], 0);
  assert.equal((await pixel(out, 32, 12))[3], 255);
  assert.deepEqual([done.result.v3.kind, done.result.v3.status], ['table', 'unverified']);
  const used = await studio.use(planned.jobId);
  assert.equal(json(storage, `croupier/skapa/coordinates/tables/${used.id}.json`).layouts.desktop.anchors.seats.length, 2);
});

test('dealerklipp: video mäts med mediabunny, kostnaden följer längden, och Använd lägger klippet i dealerfilen med etag', async t => {
  const bank = await mp4({ frames: 30 }), result = await mp4({ width: 1080, height: 1920, frames: 48 });
  const { studio, storage, root, options } = await setup(t, { fake: { download: () => result } });
  await seedMedia(storage, 'bank/block.mp4', bank);
  await mkdir(join(root, 'coordinates', 'dealers'), { recursive: true });
  const dealer = { schemaVersion: 1, kind: 'dealer', id: 'prov-dealer', plane: { width: 1080, height: 1920, fps: 24 }, chroma: { color: '#00FF00', threshold: 0.23, softness: 0.15 },
    body: { crownY: 165, handY: 915, waistY: 814, cropHeight: 990 }, card: { width: 78, height: 106 }, reference: null, clips: [] };
  await writeFile(join(root, 'coordinates', 'dealers', 'prov-dealer.json'), JSON.stringify(dealer));
  const planned = await studio.plan({ recipe: 'dealer-clip-v2v', slot: 'deal.player.centre/box2', fields: { dealer: 'prov-dealer' },
    references: { video: ['bank/block.mp4'], keyframe: ['backgrounds/layout.png'] } });
  assert.equal(planned.request.estimate.credits, 35, '28 credits/s × 1,25 s');
  await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
  const done = await studio.get(planned.jobId);
  assert.equal(done.status, 'done', done.pollError ?? '');
  assert.deepEqual(done.result.video, { fps: 24, frames: 48, durationMs: 2000, hasAudio: false });
  const index = json(storage, 'croupier/skapa/media/index.json').files[done.result.path];
  assert.deepEqual([index.measuredBy, index.frames, index.fps, index.width, index.height], ['mediabunny', 48, 24, 1080, 1920]);
  assert.equal(done.result.v3.checks.find(check => check.id === 'silent').status, 'passed');

  const at = () => new Date('2026-11-05T12:00:00Z');
  const used = await useDealerClip(planned.jobId, { root, storage: options.storage, now: at });
  assert.deepEqual([used.path, used.frames, used.added, used.clipIndex], ['dealers/prov-dealer/clips/prov-dealer_pos3.mp4', 48, true, 0]);
  const saved = json(storage, 'croupier/skapa/coordinates/dealers/prov-dealer.json');
  assert.doesNotThrow(() => validateDealer(saved));
  assert.deepEqual([saved.clips[0].slot, saved.clips[0].sha256, saved.clips[0].frames, saved.clips[0].runway.jobId], ['deal.player.centre/box2', used.sha256, 48, planned.jobId]);
  const clipEntry = json(storage, 'croupier/skapa/media/index.json').files[used.path];
  assert.deepEqual([clipEntry.key, clipEntry.frames], [mediaKey(used.sha256, 'mp4'), 48], 'samma objekt, ingen kopia');
  const again = await useDealerClip(planned.jobId, { root, storage: options.storage, now: at });
  assert.equal(again.added, false);
  assert.equal(json(storage, 'croupier/skapa/coordinates/dealers/prov-dealer.json').clips.length, 1);
  await assert.rejects(useDealerClip('../x', { root, storage: options.storage }), { code: 'studio_job_id_invalid' });
  await assert.rejects(useDealerClip(planBackgroundId(), { root, storage: options.storage }), { code: 'job_missing' });
});

const planBackgroundId = () => '20261105-235959-background-image-abcdef';

test('Använd på webben: sparar någon annan dealerfilen samtidigt läses den om och båda ändringarna finns kvar', async t => {
  const { studio, storage, root } = await setup(t, { fake: { download: () => mp4({ width: 1080, height: 1920, frames: 24 }) } });
  await seedMedia(storage, 'bank/block.mp4', await mp4({ frames: 24 }));
  await mkdir(join(root, 'coordinates', 'dealers'), { recursive: true });
  const dealer = { schemaVersion: 1, kind: 'dealer', id: 'prov-dealer', label: 'Repo', plane: { width: 1080, height: 1920, fps: 24 }, chroma: { color: '#00FF00', threshold: 0.23, softness: 0.15 },
    body: { crownY: 165, handY: 915, waistY: 814, cropHeight: 990 }, card: { width: 78, height: 106 }, reference: null, clips: [] };
  await writeFile(join(root, 'coordinates', 'dealers', 'prov-dealer.json'), JSON.stringify(dealer));
  const planned = await studio.plan({ recipe: 'dealer-clip-v2v', slot: 'idle.ready/', fields: { dealer: 'prov-dealer' }, references: { video: ['bank/block.mp4'], keyframe: ['backgrounds/layout.png'] } });
  await studio.submit(planned.jobId, { confirm: true, requestSha256: planned.requestSha256 });
  assert.equal((await studio.get(planned.jobId)).status, 'done');
  const key = 'croupier/skapa/coordinates/dealers/prov-dealer.json';
  storage.hooks.beforeWrite = async (target, store) => {
    if (target !== key || store.objects.has(key)) return;
    store.objects.set(key, { text: `${JSON.stringify({ ...dealer, label: 'Sparad i scenen' }, null, 2)}
`, etag: 'scenen' });
  };
  const used = await useDealerClip(planned.jobId, { root, storage });
  assert.deepEqual([used.path, used.added], ['dealers/prov-dealer/clips/prov-dealer_idle.mp4', true]);
  const saved = json(storage, key);
  assert.deepEqual([saved.label, saved.clips.length, saved.clips[0].path], ['Sparad i scenen', 1, used.path]);
});
