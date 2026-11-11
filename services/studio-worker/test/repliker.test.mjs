// Jobbtypen repliker (kinds/repliker.mjs) mot en falsk Admin, ett falskt ElevenLabs, en falsk endpoint och ett falskt lager:
// rösten ur talprofilen, ett betalt anrop per replik som aldrig skickas om, bakjobbet bundet till banken med kortlivade
// läsadresser, klippen i dealerns mediamapp och listan till Admin. Talbasens port jämförs med Python-förlagan och
// textkällan med speech.py. Inget nät, ingen GPU och ingen nyckel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReplikerKind, verifyBakeResult } from '../kinds/repliker.mjs';
import { createWorkerKinds } from '../kinds/index.mjs';
import { readWorkerConfig } from '../lib/config.mjs';
import { LEAD_SAMPLES, MAX_FRAMES, SAMPLES_PER_FRAME, TRAIL_SAMPLES, expandRows, pcmFrames, talbasRows } from '../lib/talbas.mjs';
import { presignBankDownload } from '../tools/moving-bank-blob.mjs';
import { createMovingSpeechSourceSet } from '../../game/speech/moving/moving-speech-bank.mjs';
import { STUDIO_DEALER_TAL_KINDS, STUDIO_JOB_KINDS, validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { replikMediaId, replikMediaPath, validateReplikerDelivery } from '../../../packages/studio-registry/server/repliker-contract.mjs';
import { RECORDED_LINE_IDS, RECORDED_LINE_TEXTS, recordedLines } from '../../../packages/presentation/contracts/recorded-line-texts.mjs';
import { NATIVE_ROOM_SPEECH_SLOTS } from '../../../packages/presentation/contracts/native-room-game-budget.mjs';
import { SPEECH_LINES } from '../../../packages/presentation/contracts/speech-lines.mjs';
import { BUDGET_LINE_ID, BUDGET_LINE_TEXTS } from '../../../packages/presentation/contracts/budget-line.mjs';
import { fixtureDatabaseUrl } from '../../../test/fixtures/database-url.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = path => readFileSync(resolve(root, path), 'utf8').replace(/\r\n/g, '\n');
const TOKEN = 'vercel_blob_rw_AbCdEf123456_secretpart', STORE = 'https://abcdef123456.private.blob.vercel-storage.com';
const DEALER = 'maud', JOB = '6f1c2b3a-4d5e-4f60-8a71-000000000b01', BANK_JOB = '6f1c2b3a-4d5e-4f60-8a71-000000000b02', ENDPOINT = 'abcd1234efgh';
const VILA = '11111111-1111-4111-8111-111111111111', GIV = '22222222-2222-4222-8222-222222222222';
const VOICE = { provider: 'elevenlabs', voiceId: 'MaudsEgnaRost00000001', modelId: 'eleven_multilingual_v2', settings: { stability: 0.6, similarity_boost: 0.8 } };
const env = { STUDIO_WORKER_ADMIN_TOKEN: 'k'.repeat(40), CROUPIER_PUBLIC_ORIGIN: 'https://admin.example.invalid', STUDIO_WORKER_RUNPOD_API_KEY: 'rp_fixture',
  ELEVENLABS_API_KEY: 'el_fixture' };
const pcmFor = text => Buffer.alloc(24000 + text.length * 400, 7);

// Banken i lagret som talbankjobbet lämnar den: manifest, arkiv och kvitto under dealerns moving-bank/.
function bankIn(objects, restFrames = 96) {
  const clip = (videoId, frameCount) => ({ videoId, sha256: sha(Buffer.from(videoId)), bytes: 4096, fps: 24, frameCount, width: 1080, height: 1920 });
  const sourceSet = createMovingSpeechSourceSet({ dealerId: DEALER, clips: [clip(VILA, restFrames), clip(GIV, 48)], rest: { videoId: VILA, frame: 0 } });
  const folder = `croupier/media/dealers/${DEALER}/runtime/moving-bank/33333333-3333-4333-8333-333333333333/`;
  const archive = Buffer.from('prepared-bank-tar'), receipt = Buffer.from(JSON.stringify({ status: 'prepared', dealerId: DEALER }));
  const file = (bytes, ext, contentType) => ({ provider: 'vercel-blob', pathname: `${folder}${sha(bytes)}.${ext}`, contentType, size: bytes.length, sha256: sha(bytes) });
  const manifest = Buffer.from(JSON.stringify({ schemaVersion: 1, sourceSet, archive: file(archive, 'bin', 'application/octet-stream'), receipt: file(receipt, 'json', 'application/json') }));
  objects.set(file(manifest, 'json', 'application/json').pathname, manifest);
  return { record: file(manifest, 'json', 'application/json'), bankHash: sha(archive), sourceSetSha256: sourceSet.sourceSetSha256, sourceSet, archive: file(archive, 'bin', 'application/octet-stream'), receipt: file(receipt, 'json', 'application/json') };
}

// runpod[replik]: 'throw' eller ett tal på /run, 'FAILED' eller {status?, output} som endpointens slutliga svar. failPut: den
// n:te uppladdningen av ett klipp nekas av lagret.
function fixture({ brief = null, eleven = {}, runpod = {}, restFrames = 96, admin = null, payload = {}, lines = [...RECORDED_LINE_IDS], failPut = 0 } = {}) {
  const objects = new Map(), blobCalls = [], calls = [], runs = [], posted = [];
  const bank = bankIn(objects, restFrames);
  let puts = 0;
  const blob = {
    async get(pathname) { const bytes = objects.get(pathname); return bytes ? { statusCode: 200, stream: [bytes] } : null; },
    async put(pathname, body, options) {
      blobCalls.push(['put', pathname, options]); puts += 1;
      if (puts === failPut) throw Error('BlobServiceNotAvailable');
      if (objects.has(pathname)) throw Error('exists'); objects.set(pathname, Buffer.from(body)); return { pathname };
    },
    async del(pathnames) { blobCalls.push(['del', ...pathnames]); for (const p of pathnames) objects.delete(p); },
    async issueSignedToken(options) { blobCalls.push(['token', options.pathname, options.operations, options.validUntil]); return { delegationToken: 'd', clientSigningToken: 'c' }; },
    async presignUrl(_token, options) { return { presignedUrl: `${STORE}/${options.pathname}?vercel-blob-signature=fixture` }; },
  };
  let frames = 0;
  const lineOf = url => RECORDED_LINE_IDS.concat(Object.keys(SPEECH_LINES)).find(id => runs.at(-1)?.input.binding.requestId.includes(`-${id}-`)) ?? url;
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push([method, url]);
    if (url.startsWith('https://admin.example.invalid/')) {
      assert.equal(init.headers.authorization, `Bearer ${env.STUDIO_WORKER_ADMIN_TOKEN}`);
      assert.equal(url, `https://admin.example.invalid/admin-app/api/jobs/${JOB}/repliker`);
      if (method === 'GET') return brief ? Response.json(brief[1], { status: brief[0] })
        : Response.json({ dealerId: DEALER, namn: 'Maud', sprak: 'sv', rost: VOICE, repliker: lines, endpointId: ENDPOINT, bank: { record: bank.record, bankHash: bank.bankHash, sourceSetSha256: bank.sourceSetSha256 } });
      const body = JSON.parse(init.body); posted.push(body);
      if (admin) return admin(body, posted.length);
      return Response.json({ done: true, halls: {}, tagningar: body.tagningar.map(row => ({ replik: row.replik, id: replikMediaId(DEALER, row.sha256), status: 'ny', rutor: row.rutor, granskning: 'approved', standard: 'satt' })) });
    }
    if (url.startsWith('https://api.elevenlabs.io/')) {
      assert.equal(init.headers['xi-api-key'], 'el_fixture');
      const body = JSON.parse(init.body), id = Object.keys(RECORDED_LINE_TEXTS.sv).find(key => RECORDED_LINE_TEXTS.sv[key] === body.text);
      const reply = eleven[id];
      if (reply === 'throw') throw new TypeError('fetch failed');
      if (typeof reply === 'number') return new Response('nej', { status: reply });
      return new Response(pcmFor(body.text), { status: 200 });
    }
    assert.equal(init.headers.authorization, 'Bearer rp_fixture');
    if (url.endsWith('/run')) {
      const sent = JSON.parse(init.body); runs.push(sent);
      const reply = runpod[lineOf(url)];
      if (reply === 'throw') throw new TypeError('fetch failed');
      if (typeof reply === 'number') return new Response('nej', { status: reply });
      return Response.json({ id: `rp-${runs.length}`, status: 'IN_QUEUE' });
    }
    if (url.includes('/status/')) {
      const sent = runs.at(-1), id = url.split('/').at(-1);
      if (runpod[lineOf(url)] === 'FAILED') return Response.json({ status: 'FAILED', executionTime: 9000, output: { status: 'failed', code: 'bake_render_failed' } });
      const given = runpod[lineOf(url)];
      if (given && typeof given === 'object') return Response.json({ status: given.status ?? 'COMPLETED', executionTime: 9000, ...(given.output ? { output: given.output } : {}) });
      const total = sent.input.karta.reduce((sum, row) => sum + row[2], 0), data = Buffer.from(`mp4 ${sent.input.binding.requestId}`.padEnd(64, '.'));
      frames = total;
      return Response.json({ status: 'COMPLETED', executionTime: 41_000, output: { status: 'complete',
        attestation: { ...sent.input.binding, jobId: id, pcmSha256: sent.input.audio.sha256, planSha256: sha(JSON.stringify(sent.input.karta)), frameCount: total },
        video: { schemaVersion: 1, frameCount: total, fps: 24, width: 1080, height: 1920, videoTrackId: 1, audioTrackId: 2, audioSampleRate: 48000, sha256: sha(data), bytes: data.length, base64: data.toString('base64') } } });
    }
    if (url.includes('/cancel/')) return Response.json({});
    throw Error(`unexpected ${url}`);
  };
  const kind = createReplikerKind({ blobEnv: { BLOB_READ_WRITE_TOKEN: TOKEN }, client: async () => blob, fetchImpl, workRoot: null, release: () => 'f'.repeat(64), sleep: async () => {},
    trim: async ({ pcm }) => pcm, normalize: async ({ bytes, dir }) => ({ file: join(dir, 'take.mp4'), bytes: Buffer.concat([bytes, Buffer.from(' normaliserad')]) }),
    probe: async () => ({ width: 1080, height: 1920, fps: 24, frameCount: frames }) });
  const journal = { entries: [], steps: [], artifacts: new Map(),
    async step(id, label, work) { this.steps.push(id); return work(); },
    async plan(entry) { this.entries.push(['PLAN', entry]); }, async paid(entry) { this.entries.push(['BETALT', entry]); }, async note(text) { this.entries.push(['NOTE', text]); },
    async artifact(name, bytes) { this.artifacts.set(name, JSON.parse(bytes)); } };
  const request = validateStudioJobRequest({ kind: 'repliker', payload: { dealerId: DEALER, sprak: 'sv', endpointId: null, efter: null, ...payload } });
  const run = async ({ overrides = {}, signal = new AbortController().signal } = {}) => {
    const workDir = await mkdtemp(join(tmpdir(), 'repliker-'));
    try { return await kind({ job: { id: JOB, kind: 'repliker', payload: request.payload }, journal, signal, workDir, env: { ...env, ...overrides } }); }
    finally { await rm(workDir, { recursive: true, force: true }); }
  };
  const money = () => journal.entries.filter(([type]) => type !== 'NOTE').map(([type, entry]) => [type, entry.step, entry.model, ...(entry.error ? [entry.error] : [])]);
  const paidTo = host => calls.filter(([method, url]) => method === 'POST' && url.startsWith(host) && !url.includes('/cancel/')).length;
  return { objects, blobCalls, calls, runs, posted, journal, bank, run, money, paidTo };
}

test('the contract takes dealerId, one language, an endpoint or null and the job to wait for or null: paid, one attempt, not direct, never a voice', () => {
  const base = { dealerId: DEALER, sprak: 'sv', endpointId: null, efter: null };
  assert.deepEqual(validateStudioJobRequest({ kind: 'repliker', payload: { ...base, efter: BANK_JOB, endpointId: ENDPOINT } }),
    { kind: 'repliker', payload: { dealerId: DEALER, efter: BANK_JOB, endpointId: ENDPOINT, sprak: 'sv' }, maxAttempts: 1, leaseSeconds: 900 });
  for (const payload of [{ ...base, sprak: 'de' }, { ...base, sprak: ['sv'] }, { ...base, rost: VOICE.voiceId }, { ...base, endpointId: 'Bad id' }, { ...base, efter: 'not-a-job' },
    { ...base, dealerId: 'Maud' }, { dealerId: DEALER, sprak: 'sv', endpointId: null }, { ...base, repliker: ['win'] }]) {
    assert.throws(() => validateStudioJobRequest({ kind: 'repliker', payload }), error => error.code === 'studio_job_invalid', JSON.stringify(payload));
  }
  const kind = STUDIO_JOB_KINDS.repliker;
  assert.deepEqual([kind.direct, kind.paid, kind.maxAttempts, kind.gpu], [false, true, 1, undefined]);
  assert.deepEqual([...STUDIO_DEALER_TAL_KINDS].sort(), ['repliker', 'talbank', 'talplats']);
  // Leveransens form: en tagning per replik, aldrig en sökväg, en annan leverantör eller ett klipp över endpointens tak.
  const take = { replik: 'win', text: 'Bra spelat! Njut av din vinst.', sha256: 'a'.repeat(64), size: 4096, rutor: 72 };
  assert.deepEqual(validateReplikerDelivery({ rost: { provider: 'elevenlabs', voiceId: VOICE.voiceId, modelId: VOICE.modelId }, tagningar: [take] }).tagningar, [take]);
  for (const body of [{ rost: VOICE, tagningar: [take] }, { rost: { provider: 'elevenlabs', voiceId: VOICE.voiceId, modelId: VOICE.modelId }, tagningar: [take, take] },
    { rost: { provider: 'elevenlabs', voiceId: VOICE.voiceId, modelId: VOICE.modelId }, tagningar: [{ ...take, size: 11 * 1024 * 1024 }] }]) assert.throws(() => validateReplikerDelivery(body), error => error.code === 'studio_repliker_invalid');
  assert.match(replikMediaPath(DEALER, 'a'.repeat(64)), new RegExp(`^croupier/media/dealers/${DEALER}/review/uploads/${replikMediaId(DEALER, 'a'.repeat(64))}/a{64}\\.mp4$`));
  assert.notEqual(replikMediaId('vera', 'a'.repeat(64)), replikMediaId(DEALER, 'a'.repeat(64)));
});

test('a job makes every line with the dealer\'s own voice: one ElevenLabs call and one bake each, PLAN before and BETALT after, the list to Admin', async () => {
  const f = fixture();
  const result = await f.run();
  assert.match(result.summary, /^10 av 10 repliker för maud ligger i Admin med dealerns röst \(MaudsEgnaRost00000001\): 10 godkända, 10 standard i talfacken\./);
  assert.deepEqual(f.journal.steps, ['underlag', 'bank', ...RECORDED_LINE_IDS.map(id => `replik-${id}`), 'admin']);
  // Rösten: talprofilens röst, modell och inställningar i varje anrop; rå PCM 24 kHz; aldrig ett annat röst-id.
  const tts = f.calls.filter(([, url]) => url.startsWith('https://api.elevenlabs.io/'));
  assert.equal(tts.length, 10);
  assert.ok(tts.every(([method, url]) => method === 'POST' && url === `https://api.elevenlabs.io/v1/text-to-speech/${VOICE.voiceId}?output_format=pcm_24000`));
  // Bakjobbet: op bake bundet till releasen, banken och dealern, kartan börjar och slutar i vilorutan och har exakt ljudets rutor.
  assert.equal(f.runs.length, 10);
  for (const run of f.runs) {
    const { input, policy } = run, pcm = Buffer.from(input.audio.base64, 'base64'), plan = expandRows(f.bank.sourceSet, input.karta);
    assert.deepEqual(Object.keys(input).sort(), ['audio', 'bankDownload', 'binding', 'karta', 'op', 'schemaVersion', 'ttlSeconds']);
    assert.deepEqual([input.op, input.schemaVersion, input.ttlSeconds, policy.executionTimeout], ['bake', 1, 600, 720_000]);
    assert.deepEqual({ ...input.binding, requestId: null }, { schemaVersion: 1, releaseSha256: 'f'.repeat(64), dealerId: DEALER, workerAvatar: DEALER, sourceSetSha256: f.bank.sourceSetSha256,
      avatarSha256: f.bank.bankHash, bankReceiptSha256: f.bank.receipt.sha256, requestId: null });
    assert.match(input.binding.requestId, /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);
    assert.deepEqual([input.audio.encoding, input.audio.rate, input.audio.channels, input.audio.sha256], ['s16le', 24000, 1, sha(pcm)]);
    assert.equal(plan.length, pcmFrames(pcm.length));
    assert.deepEqual([plan[0], plan.at(-1)], [[`clip-${VILA}`, 0], [`clip-${VILA}`, 0]]);
    // Kortlivade läsadresser för exakt bankens arkiv och kvitto, i dealerns egen moving-bank-mapp.
    assert.deepEqual(input.bankDownload, { schemaVersion: 1,
      archive: { url: `${STORE}/${f.bank.archive.pathname}?vercel-blob-signature=fixture`, sha256: f.bank.archive.sha256, bytes: f.bank.archive.size },
      receipt: { url: `${STORE}/${f.bank.receipt.pathname}?vercel-blob-signature=fixture`, sha256: f.bank.receipt.sha256, bytes: f.bank.receipt.size } });
  }
  assert.ok(f.calls.some(([method, url]) => method === 'POST' && url === `https://api.runpod.ai/v2/${ENDPOINT}/run`));
  // Pengar: två PLAN-rader före första betalda anropet, sedan ElevenLabs och RunPod per replik.
  const money = f.money();
  assert.deepEqual(money.slice(0, 2), [['PLAN', 'repliker', 'elevenlabs'], ['PLAN', 'repliker', 'runpod-bake']]);
  assert.deepEqual(money.slice(2), RECORDED_LINE_IDS.flatMap(id => [['BETALT', `replik-${id}`, 'elevenlabs'], ['BETALT', `replik-${id}`, 'runpod-bake']]));
  const characters = recordedLines('sv').reduce((sum, line) => sum + line.text.length, 0);
  assert.match(f.journal.entries.find(([type]) => type === 'PLAN')[1].note, new RegExp(`^${characters} ElevenLabs-tecken för 10 repliker`));
  assert.equal(f.journal.entries.find(([type, entry]) => type === 'BETALT' && entry.model === 'runpod-bake')[1].credits, Math.round(41 * 0.0004 * 1000) / 1000);
  assert.ok(f.journal.entries.findIndex(([type]) => type === 'PLAN') < f.journal.entries.findIndex(([type]) => type === 'BETALT'));
  // Klippen: de omskrivna bytes privat i dealerns mediamapp, på sökvägen som Admin räknar ut, och exakt de i listan.
  assert.equal(f.posted.length, 1);
  assert.deepEqual(f.posted[0].rost, { provider: 'elevenlabs', voiceId: VOICE.voiceId, modelId: VOICE.modelId });
  assert.deepEqual(f.posted[0].tagningar.map(row => [row.replik, row.text]), recordedLines('sv').map(line => [line.id, line.text]));
  for (const row of f.posted[0].tagningar) {
    const stored = f.objects.get(replikMediaPath(DEALER, row.sha256));
    assert.deepEqual([sha(stored), stored.length, stored.toString().endsWith(' normaliserad')], [row.sha256, row.size, true]);
  }
  const puts = f.blobCalls.filter(([op]) => op === 'put');
  assert.ok(puts.every(([, pathname, options]) => pathname.startsWith(`croupier/media/dealers/${DEALER}/review/uploads/`) && options.access === 'private' && options.allowOverwrite === false && options.addRandomSuffix === false));
  assert.equal(f.blobCalls.filter(([op]) => op === 'del').length, 0);
  assert.equal(f.journal.artifacts.get('repliker-resultat.json').rost.kalla, 'talprofilen');
  assert.ok(!JSON.stringify([f.journal.entries, [...f.journal.artifacts]]).includes('el_fixture'), 'no key in the journal');
});

test('without the dealer\'s voice or a key the job stops with a sentence before anything is paid; no voice ever comes from the job or a default', async () => {
  const refused = fixture({ brief: [409, { error: 'studio_repliker_nekad', detail: 'Dealern har ingen röst. Välj en röst för dealern först.' }] });
  await assert.rejects(refused.run(), error => error.code === 'repliker_nekad' && error.detail === 'Dealern har ingen röst. Välj en röst för dealern först.');
  assert.deepEqual([refused.paidTo('https://api.elevenlabs.io/'), refused.paidTo('https://api.runpod.ai/'), refused.money()], [0, 0, []]);
  // Ett underlag med en annan leverantör, utan röst-id eller på ett annat språk än jobbets godtas aldrig av workern heller.
  for (const rost of [{ ...VOICE, provider: 'cartesia' }, { ...VOICE, voiceId: undefined }, { ...VOICE, language: 'en' }, { ...VOICE, settings: { stability: 3 } }]) {
    const f = fixture(); const bank = f.bank;
    const bad = fixture({ brief: [200, { dealerId: DEALER, sprak: 'sv', rost, repliker: [...RECORDED_LINE_IDS], endpointId: ENDPOINT, bank: { record: bank.record, bankHash: bank.bankHash, sourceSetSha256: bank.sourceSetSha256 } }] });
    await assert.rejects(bad.run(), error => error.code === 'repliker_underlag_ogiltigt');
    assert.equal(bad.paidTo('https://api.elevenlabs.io/'), 0);
  }
  for (const [name, pattern] of [['ELEVENLABS_API_KEY', /röstnyckeln \(ELEVENLABS_API_KEY\)/], ['STUDIO_WORKER_RUNPOD_API_KEY', /RunPod-nyckeln/], ['STUDIO_WORKER_ADMIN_TOKEN', /Admin/]]) {
    const f = fixture();
    await assert.rejects(f.run({ overrides: { [name]: undefined } }), error => error.code === 'repliker_nyckel_saknas' && pattern.test(error.detail));
    assert.equal(f.calls.length, 0);
  }
  // 11 Nov 2026: the bake runs on the dealer's GPU-plats as Admin answers it when the job runs, never on the endpoint in the
  // job (from when it was queued) and never on a default left in the worker's environment.
  const own = fixture({ payload: { endpointId: 'queuedplace01' }, lines: ['win'] });
  await own.run({ overrides: { STUDIO_WORKER_MOVING_PREP_ENDPOINT_ID: 'endpointmaud01' } });
  assert.ok(own.calls.some(([, url]) => url === `https://api.runpod.ai/v2/${ENDPOINT}/run`));
  assert.ok(!own.calls.some(([, url]) => /queuedplace01|endpointmaud01/.test(url)));
  // Without a place Admin refuses in words, and nothing is paid; a brief without a place is never baked anywhere.
  const sentence = 'Dealern har ingen GPU-plats. Tryck Sätt upp tal på kortet Tal.';
  const homeless = fixture({ brief: [409, { error: 'studio_repliker_nekad', detail: sentence }] });
  await assert.rejects(homeless.run(), error => error.code === 'repliker_nekad' && error.detail === sentence);
  assert.deepEqual([homeless.paidTo('https://api.elevenlabs.io/'), homeless.paidTo('https://api.runpod.ai/')], [0, 0]);
  const { bank: placeless } = fixture();
  const silent = fixture({ brief: [200, { dealerId: DEALER, sprak: 'sv', rost: VOICE, repliker: [...RECORDED_LINE_IDS], endpointId: null, bank: { record: placeless.record, bankHash: placeless.bankHash, sourceSetSha256: placeless.sourceSetSha256 } }] });
  await assert.rejects(silent.run({ overrides: { STUDIO_WORKER_MOVING_PREP_ENDPOINT_ID: 'endpointmaud01' } }), error => error.code === 'repliker_underlag_ogiltigt');
  assert.deepEqual([silent.paidTo('https://api.elevenlabs.io/'), silent.paidTo('https://api.runpod.ai/')], [0, 0]);
  // En bank som inte är dealerns eller har andra bytes stoppar före betalningen.
  const forged = fixture(); forged.objects.set(forged.bank.record.pathname, Buffer.from('{}'));
  await assert.rejects(forged.run(), error => error.code === 'repliker_bank_ogiltig');
  assert.equal(forged.paidTo('https://api.elevenlabs.io/'), 0);
});

test('a paid call with an unknown outcome is never sent again: the line is left, the job names it and the others are delivered', async () => {
  const f = fixture({ eleven: { goodluck: 'throw', push: 503 }, runpod: { win: 'throw' } });
  await assert.rejects(f.run(), error => error.code === 'repliker_delvis' && /goodluck repliker_elevenlabs_osakert/.test(error.detail) && /push repliker_elevenlabs_osakert/.test(error.detail)
    && /win repliker_runpod_osakert/.test(error.detail));
  // Exakt ett anrop per replik hos ElevenLabs, och för win exakt ett /run: inget skickades om.
  assert.equal(f.paidTo('https://api.elevenlabs.io/'), 10);
  assert.equal(f.runs.length, 8);
  assert.equal(f.runs.filter(run => run.input.binding.requestId.includes('-win-')).length, 1);
  const uncertain = f.money().filter(row => row[0] === 'BETALT' && row.length === 4);
  assert.deepEqual(uncertain, [['BETALT', 'replik-goodluck', 'elevenlabs', 'ElevenLabs svarade inte'], ['BETALT', 'replik-push', 'elevenlabs', 'HTTP 503'], ['BETALT', 'replik-win', 'runpod-bake', 'RunPod svarade inte på /run']]);
  // De sju klara lämnades ändå; sammanfattningen säger vilka som inte gjordes.
  assert.deepEqual(f.posted[0].tagningar.map(row => row.replik), RECORDED_LINE_IDS.filter(id => !['goodluck', 'push', 'win'].includes(id)));
  const summary = f.journal.entries.filter(([type]) => type === 'NOTE').map(([, text]) => text).find(text => text.startsWith('7 av 10'));
  assert.match(summary, /Inte gjorda: .*goodluck \(betalt anrop med okänt utfall, skickas inte om\)/);
  // Två okända utfall i rad: inga fler anrop alls.
  const down = fixture({ eleven: Object.fromEntries(RECORDED_LINE_IDS.map(id => [id, 'throw'])) });
  await assert.rejects(down.run(), error => error.code === 'repliker_delvis');
  assert.deepEqual([down.paidTo('https://api.elevenlabs.io/'), down.paidTo('https://api.runpod.ai/'), down.posted.length], [2, 0, 0]);
  // En nekad nyckel eller röst (401/404) stoppar resten utan fler anrop; det som redan är klart lämnas.
  const denied = fixture({ eleven: { [RECORDED_LINE_IDS[2]]: 404 } });
  await assert.rejects(denied.run(), error => error.code === 'repliker_delvis' && /dealerns röst ska finnas i jobbtjänstens ElevenLabs-konto/.test(error.detail));
  assert.deepEqual([denied.paidTo('https://api.elevenlabs.io/'), denied.posted[0].tagningar.length], [3, 2]);
});

test('one failed line leaves the old standards: the others are delivered, Admin holds the new takes and the job fails with the line', async () => {
  const halls = { sv: [{ replik: 'lose', rost: 'GammalRost0000000001' }] };
  const f = fixture({ runpod: { lose: 'FAILED' }, admin: body => Response.json({ done: true, halls,
    tagningar: body.tagningar.map(row => ({ replik: row.replik, id: replikMediaId(DEALER, row.sha256), status: 'ny', rutor: row.rutor, granskning: 'approved', standard: 'hålls' })) }) });
  await assert.rejects(f.run(), error => error.code === 'repliker_delvis' && /lose repliker_bakning_misslyckades.*bake_render_failed/.test(error.detail));
  assert.equal(f.posted[0].tagningar.length, 9);
  const summary = f.journal.entries.filter(([type]) => type === 'NOTE').map(([, text]) => text).find(text => text.startsWith('9 av 10'));
  assert.match(summary, /9 godkända, 0 standard i talfacken\. De nya tagningarna är inte standard: standarden på sv står kvar tills lose \(GammalRost0000000001\) också har dealerns röst/);
  assert.deepEqual(f.journal.artifacts.get('repliker-resultat.json').standardHalls, halls);
  // Den misslyckade bakningen är journalförd med sin körtid; ElevenLabs-anropet för den skickades en gång.
  assert.ok(f.money().some(row => row[1] === 'replik-lose' && row[2] === 'runpod-bake' && /^FAILED: bake_render_failed/.test(row[3])));
  // En replik som är längre än viloklippet räcker nekas utan loop eller fryst ruta, efter att ljudet gjorts.
  const short = fixture({ restFrames: 10, lines: ['win'] });
  await assert.rejects(short.run(), error => error.code === 'repliker_delvis' && /win repliker_talbas: repliken är \d+ rutor och viloklippet räcker inte/.test(error.detail));
  assert.deepEqual([short.runs.length, short.posted.length], [0, 0]);
  // Ett svar som inte gäller exakt det skickade jobbet (ett annat ljud) blir aldrig ett klipp.
  const g = fixture({ lines: ['win'] }); await g.run();
  const input = g.runs[0].input, total = input.karta.reduce((sum, row) => sum + row[2], 0), data = Buffer.from('x'.repeat(64));
  const output = { status: 'complete', attestation: { ...input.binding, jobId: 'rp-1', pcmSha256: input.audio.sha256, planSha256: sha(JSON.stringify(input.karta)), frameCount: total },
    video: { schemaVersion: 1, frameCount: total, fps: 24, width: 1080, height: 1920, videoTrackId: 1, audioTrackId: 2, audioSampleRate: 48000, sha256: sha(data), bytes: data.length, base64: data.toString('base64') } };
  assert.deepEqual(verifyBakeResult(output, input, 'rp-1'), data);
  for (const change of [o => { o.attestation.pcmSha256 = 'e'.repeat(64); }, o => { o.attestation.dealerId = 'vera'; }, o => { o.video.sha256 = 'e'.repeat(64); }, o => { o.video.frameCount += 1; }, o => { o.status = 'failed'; }]) {
    const changed = structuredClone(output); change(changed);
    assert.throws(() => verifyBakeResult(changed, input, 'rp-1'), error => error.replik === true && /^repliker_bakning_/.test(error.code));
  }
  assert.throws(() => verifyBakeResult(output, input, 'rp-2'), error => error.code === 'repliker_bakning_ogiltig');
});

test('an endpoint answer that waits for every line stops the job after the first line, and a storage error costs only its own line', async () => {
  const [first, second, third] = RECORDED_LINE_IDS;
  // Endpointen nekar releasen, bindningen eller banken: samma svar väntar varje replik, så ett ElevenLabs-anrop och en
  // bakning, sedan inget mer (annars betalades ljud och kallstart för alla tio).
  for (const given of [{ output: { status: 'failed', code: 'release_mismatch' } }, { output: { status: 'failed', code: 'invalid_bank_origin' } },
    { output: { status: 'failed', code: 'bank_binding_mismatch' } }, { output: { status: 'failed', code: 'bake_edges_not_rest' } },
    { status: 'TIMED_OUT' }, { output: { status: 'complete', attestation: {}, video: {} } }]) {
    const f = fixture({ runpod: { [first]: given } });
    await assert.rejects(f.run(), error => error.code === 'repliker_delvis' && error.detail.includes(`inga fler anrop efter ${first}`), JSON.stringify(given));
    assert.deepEqual([f.paidTo('https://api.elevenlabs.io/'), f.runs.length, f.posted.length], [1, 1, 0], JSON.stringify(given));
  }
  // En repliks egen renderingsfel låter nästa bakas; två bakjobb i rad utan klipp stoppar resten.
  const render = { output: { status: 'failed', code: 'bake_render_failed' } };
  const once = fixture({ runpod: { [first]: render } });
  await assert.rejects(once.run(), error => error.code === 'repliker_delvis');
  assert.deepEqual([once.paidTo('https://api.elevenlabs.io/'), once.runs.length, once.posted[0].tagningar.length], [10, 10, 9]);
  const twice = fixture({ runpod: { [first]: render, [second]: render } });
  await assert.rejects(twice.run(), error => error.code === 'repliker_delvis' && error.detail.includes('två betalda anrop i rad gav inget klipp'));
  assert.deepEqual([twice.paidTo('https://api.elevenlabs.io/'), twice.runs.length, twice.posted.length], [2, 2, 0]);
  // Lagret nekar ett klipp: bara den repliken går förlorad, de andra lämnas till Admin och inget raderas.
  const store = fixture({ failPut: 3 });
  await assert.rejects(store.run(), error => error.code === 'repliker_delvis' && error.detail.includes(`${third} repliker_lager`));
  assert.deepEqual([store.paidTo('https://api.elevenlabs.io/'), store.posted[0].tagningar.length, store.blobCalls.filter(([op]) => op === 'del').length], [10, 9, 0]);
  assert.ok(!store.posted[0].tagningar.some(row => row.replik === third));
});

test('cleanup: a cancelled job deletes the clips it never handed to Admin; after the hand-over nothing is deleted, and Admin is asked again until done', async () => {
  const controller = new AbortController();
  const f = fixture();
  const original = f.journal.note;
  f.journal.note = async function note(text) { if (text.startsWith(`Repliken ${RECORDED_LINE_IDS[2]}`)) controller.abort(); return original.call(this, text); };
  await assert.rejects(f.run({ signal: controller.signal }), error => error.name === 'AbortError');
  const uploads = f.blobCalls.filter(([op]) => op === 'put').map(([, pathname]) => pathname);
  assert.equal(uploads.length, 3);
  assert.deepEqual(f.blobCalls.filter(([op]) => op === 'del'), [['del', ...uploads]]);
  assert.ok(uploads.every(pathname => !f.objects.has(pathname)) && f.objects.has(f.bank.record.pathname), 'only the job\'s own clips are deleted');
  assert.equal(f.posted.length, 0);
  // Admin gör en del per anrop (done false) och svarar tillfälligt 503: samma lista skickas tills allt är gjort.
  const slow = fixture({ lines: ['win', 'push'], admin: (body, n) => (n === 1 ? Response.json({ error: 'studio_repliker_retry' }, { status: 503 }) : n === 2 ? Response.json({ done: false })
    : Response.json({ done: true, halls: {}, tagningar: body.tagningar.map(row => ({ replik: row.replik, id: replikMediaId(DEALER, row.sha256), status: 'fanns', rutor: row.rutor, granskning: 'approved', standard: 'redan' })) })) });
  assert.match((await slow.run()).summary, /^2 av 2 repliker/);
  assert.equal(slow.posted.length, 3); assert.deepEqual(slow.posted[0], slow.posted[2]);
  // Admin nås inte efter inlämningen: jobbet misslyckas, men klippen ligger kvar (Admin kan ha registrerat dem).
  const lost = fixture({ lines: ['win'], admin: () => Response.json({ error: 'studio_repliker_failed' }, { status: 422 }) });
  await assert.rejects(lost.run(), error => error.code === 'repliker_admin_misslyckades');
  assert.equal(lost.blobCalls.filter(([op]) => op === 'del').length, 0);
});

test('the worker registers repliker, keeps the voice key in its own process environment only, and presigns only the dealer\'s own bank files', async () => {
  assert.equal(typeof createWorkerKinds().repliker, 'function');
  const base = { STUDIO_WORKER_DATABASE_URL: fixtureDatabaseUrl('postgresql://ep-x.eu-central-1.aws.neon.tech/db?sslmode=verify-full', 'db_worker'), CROUPIER_STUDIO_ENVIRONMENT_ID: 'production',
    CROUPIER_STUDIO_WORKSPACE_ID: 'croupier', BLOB_READ_WRITE_TOKEN: TOKEN, STUDIO_WORKER_TOKEN: 't'.repeat(40) };
  assert.deepEqual(readWorkerConfig({ ...base, ELEVENLABS_API_KEY: ' el_x ' }).kindEnv, { ELEVENLABS_API_KEY: 'el_x' });
  assert.deepEqual(readWorkerConfig(base).kindEnv, {});
  assert.throws(() => readWorkerConfig({ ...base, ELEVENLABS_API_KEY: 'el x' }), error => error.code === 'studio_worker_elevenlabs_key_invalid');
  const f = fixture(), blob = { issueSignedToken: async options => options, presignUrl: async (token, options) => ({ presignedUrl: `${STORE}/${options.pathname}?vercel-blob-signature=${token.validUntil}` }) };
  const input = { env: { BLOB_READ_WRITE_TOKEN: TOKEN }, dealerId: DEALER, archive: f.bank.archive, receipt: f.bank.receipt, ttlSeconds: 600 };
  const signed = await presignBankDownload(input, { blob, now: () => 1_000_000 });
  assert.equal(signed.archive.url, `${STORE}/${f.bank.archive.pathname}?vercel-blob-signature=${1_000_000 + 4200_000}`, 'valid for the job\'s lifetime plus queue time');
  for (const change of [{ dealerId: 'vera' }, { archive: { ...f.bank.archive, pathname: 'croupier/jobs/x/journal.json' } }, { receipt: { ...f.bank.receipt, pathname: `${f.bank.receipt.pathname}/../../x` } }, { ttlSeconds: 86_400 }]) {
    await assert.rejects(presignBankDownload({ ...input, ...change }, { blob }), error => error.code === 'bank_download_input_invalid');
  }
});

// --- Talbasens port mot förlagan ---------------------------------------------------------------------------------------------
const sourcesOf = (frame, frameCount) => ({ clips: [{ videoId: GIV, frameCount: 48 }, { videoId: VILA, frameCount }], rest: { videoId: VILA, frame } });
const CASES = [[0, 96, 1], [0, 96, 2], [0, 96, 42], [0, 96, 191], [0, 96, 192], [95, 96, 60], [40, 96, 100], [40, 96, 83], [10, 24, 30], [0, 600, 600], [5, 6, 3]];

test('the talbas port follows the worker frame contract: exact frame count, rest frame first and last, there and back with no loop', () => {
  const contract = read('services/moving-gpu-worker/frame_contract.py');
  assert.deepEqual([LEAD_SAMPLES, TRAIL_SAMPLES, SAMPLES_PER_FRAME], ['LEAD_SAMPLES', 'TRAIL_SAMPLES'].map(name => Number(new RegExp(`^${name} = (\\d+)$`, 'm').exec(contract)[1])).concat(1000));
  assert.equal(MAX_FRAMES, Number(/^MAX_FRAMES = (\d+)$/m.exec(read('services/moving-gpu-worker/contracts.py'))[1]));
  for (const [bytes, frames] of [[2, 18], [1998, 18], [2000, 19], [48000, 42], [1_200_000, 618]]) assert.equal(pcmFrames(bytes), frames, `(${bytes}/2 + 18000) // 1000`);
  for (const bad of [0, 3, -2, 1.5, '48000']) assert.throws(() => pcmFrames(bad), error => error.code === 'invalid_pcm');
  for (const [frame, count, total] of CASES) {
    let rows;
    try { rows = talbasRows(sourcesOf(frame, count), total); } catch (error) { assert.equal(error.code, 'talbas_too_short'); assert.ok(frame + Math.floor((total - 1) / 2) >= count && frame - Math.floor((total - 1) / 2) < 0); continue; }
    const plan = expandRows(sourcesOf(frame, count), rows);
    assert.equal(plan.length, total); assert.equal(rows.reduce((sum, row) => sum + row[2], 0), total);
    assert.deepEqual([plan[0], plan.at(-1)], [[`clip-${VILA}`, frame], [`clip-${VILA}`, frame]], 'the bank\'s rest frame at both ends');
    assert.ok(plan.every(([take, at]) => take === `clip-${VILA}` && at >= 0 && at < count), 'only frames of the rest clip');
    assert.ok(plan.every(([, at], k) => at === plan[total - 1 - k][1]), 'the same way back');
    assert.ok(plan.slice(1).every(([, at], k) => Math.abs(at - plan[k][1]) <= 1), 'no jump');
  }
  // 10 Nov 2026: the bank also holds the shoe transitions, the hole card and the flip (talbank-sources.mjs). The rest clip is
  // the one the bank names (rest.videoId), wherever it sorts: here a to-shoe clip of 24 frames comes first, and a line of 60
  // frames reaches 29 frames ahead, further than that clip is long.
  const TO = '00000000-0000-4000-8000-000000000001', FROM = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  const wide = createMovingSpeechSourceSet({ dealerId: DEALER, rest: { videoId: VILA, frame: 3 },
    clips: [[FROM, 30], [GIV, 39], [VILA, 96], [TO, 24]].map(([videoId, frameCount]) => ({ videoId, sha256: sha(Buffer.from(videoId)), bytes: 4096, fps: 24, frameCount, width: 1080, height: 1920 })) });
  assert.deepEqual(wide.clips.map(row => row.videoId), [TO, VILA, GIV, FROM], 'the source set sorts by id: a transition comes first');
  const wideLine = expandRows(wide, talbasRows(wide, 60));
  assert.deepEqual([wideLine.length, wideLine[0], wideLine.at(-1)], [60, [`clip-${VILA}`, 3], [`clip-${VILA}`, 3]]);
  assert.ok(wideLine.every(([take, at]) => take === `clip-${VILA}` && at >= 3 && at <= 32), 'only the rest clip, never a transition');
  assert.throws(() => talbasRows(sourcesOf(0, 96), 601), error => error.code === 'talbas_too_long');
  assert.throws(() => talbasRows({ clips: [], rest: { videoId: VILA, frame: 0 } }, 10), error => error.code === 'talbas_rest_clip_missing');
});

function findPython() {
  for (const command of ['python3', 'python']) {
    const probe = spawnSync(command, ['-c', 'import sys; print(sys.version_info >= (3, 11))'], { encoding: 'utf8' });
    if (probe.status === 0 && probe.stdout.trim() === 'True') return command;
  }
  return null;
}
const python = findPython();

test('the talbas port equals Dealer Factory (runpod_bake.py pcm_frames and talbas_rows pingpong) case by case', { skip: python ? false : 'Python 3.11 eller senare saknas' }, () => {
  const script = `import json, sys
sys.path.insert(0, 'services/studio-worker/dealer-factory')
from dealer_factory import runpod_bake as rb
out = []
for frame, count, total in json.load(sys.stdin):
    sources = {'clips': [{'videoId': '${GIV}', 'frameCount': 48}, {'videoId': '${VILA}', 'frameCount': count}], 'rest': {'videoId': '${VILA}', 'frame': frame}}
    try:
        out.append(rb.talbas_rows(sources, total, 'pingpong'))
    except ValueError as error:
        out.append(str(error))
print(json.dumps({'rows': out, 'frames': [rb.pcm_frames(n) for n in (2, 2000, 48000, 1200000)], 'lead': rb.LEAD_SAMPLES, 'trail': rb.TRAIL_SAMPLES, 'max': rb.MAX_PCM_BYTES}))`;
  const run = spawnSync(python, ['-B', '-c', script], { cwd: root, encoding: 'utf8', input: JSON.stringify(CASES), timeout: 60_000 });
  assert.equal(run.status, 0, run.stderr);
  const theirs = JSON.parse(run.stdout);
  const ours = CASES.map(([frame, count, total]) => { try { return talbasRows(sourcesOf(frame, count), total); } catch (error) { return error.code; } });
  assert.deepEqual(ours, theirs.rows);
  assert.deepEqual([2, 2000, 48000, 1_200_000].map(pcmFrames), theirs.frames);
  assert.deepEqual([LEAD_SAMPLES, TRAIL_SAMPLES, 24000 * 2 * 25], [theirs.lead, theirs.trail, theirs.max]);
});

// --- Textkällan mot speech.py ------------------------------------------------------------------------------------------------
test('the line texts have one source: Swedish equals Dealer Factory\'s SWEDISH_LINES word for word, English is speech-lines.mjs, the ten are the room\'s slots', () => {
  const source = read('services/studio-worker/dealer-factory/dealer_factory/speech.py');
  const block = /^SWEDISH_LINES = \{\n([\s\S]*?)^\}/m.exec(source)[1];
  const swedish = Object.fromEntries([...block.matchAll(/^\s*"([a-z0-9]+)":\s*("(?:\\.|[^"\\])*"),\s*$/gm)].map(([, id, text]) => [id, JSON.parse(text)]));
  assert.equal(Object.keys(swedish).length, 17, 'every line of speech.py is read');
  // The line for a spent speech budget is the shared table's own (budget-line.mjs): Dealer Factory never makes it.
  const { [BUDGET_LINE_ID]: sv, ...catalogueSv } = RECORDED_LINE_TEXTS.sv, { [BUDGET_LINE_ID]: en, ...catalogueEn } = RECORDED_LINE_TEXTS.en;
  assert.deepEqual(catalogueSv, swedish);
  assert.deepEqual(catalogueEn, { ...SPEECH_LINES });
  assert.deepEqual([sv, en], [BUDGET_LINE_TEXTS.sv, BUDGET_LINE_TEXTS.en]);
  const required = JSON.parse(/^REQUIRED_SPEECH_LINES = (\[[\s\S]*?\])/m.exec(source)[1]);
  assert.deepEqual([...RECORDED_LINE_IDS].sort(), required.sort());
  assert.deepEqual(RECORDED_LINE_IDS, NATIVE_ROOM_SPEECH_SLOTS);
  assert.deepEqual(recordedLines('sv').map(line => line.id), [...RECORDED_LINE_IDS]);
  assert.ok(['sv', 'en'].every(language => recordedLines(language).every(line => typeof line.text === 'string' && line.text.length > 5)));
  assert.equal(recordedLines('de'), null);
});

// --- Tystnadsklippningen (ren, utan ffmpeg) --------------------------------------------------------------------------------------
// Produktionen 10 november 2026: jobbtjänstens ffmpeg 5.1 gav tomt ljud ur silenceremove+areverse för sex av Mauds tio
// repliker, efter att ElevenLabs fått betalt. Klippningen räknas därför på samplen i processen.
test('silence is cut from both ends of the PCM in the process, 20 ms kept, and speech that starts at once is never emptied', async () => {
  const { trimPcm, TRIM_KEEP_SAMPLES } = await import('../kinds/repliker.mjs');
  const tone = Buffer.alloc(48000);
  for (let i = 0; i < 24000; i += 1) tone.writeInt16LE(Math.round(12000 * Math.sin(2 * Math.PI * 440 * i / 24000)), i * 2);
  assert.equal(TRIM_KEEP_SAMPLES, 480);
  // 0,5 s tystnad, 1 s ton, 0,5 s tystnad (24 kHz mono s16le): tonen och 20 ms i var ände blir kvar.
  const padded = trimPcm({ pcm: Buffer.concat([Buffer.alloc(24000), tone, Buffer.alloc(24000)]) });
  assert.equal(padded.length % 2, 0);
  assert.ok(padded.length >= 49900 && padded.length <= 49920, `the tone and 20 ms at each end: ${padded.length} bytes`);
  // Svagt brus under −60 dB (högst 32 av 32768) räknas som tystnad.
  const hiss = Buffer.alloc(24000); for (let i = 0; i < 12000; i += 1) hiss.writeInt16LE(i % 2 ? 30 : -30, i * 2);
  assert.equal(trimPcm({ pcm: Buffer.concat([hiss, tone, hiss]) }).length, padded.length);
  // Tal som börjar på första samplet och slutar på det sista (så såg ElevenLabs-ljudet ut som ffmpeg 5.1 tömde): orört.
  const loud = Buffer.alloc(20000); for (let i = 0; i < 10000; i += 1) loud.writeInt16LE(i % 2 ? 9000 : -9000, i * 2);
  assert.deepEqual(trimPcm({ pcm: loud }), loud);
  // 18 ms svag svans efter talet: allt behålls (under 20 ms).
  const tail = Buffer.concat([loud, Buffer.alloc(432 * 2)]);
  assert.equal(trimPcm({ pcm: tail }).length, tail.length);
  // Helt tyst ljud ger en tom buffert (jobbet säger då att ljudet var tyst), och en udda sista byte räknas inte.
  assert.equal(trimPcm({ pcm: Buffer.alloc(48000) }).length, 0);
  assert.equal(trimPcm({ pcm: hiss }).length, 0);
  assert.equal(trimPcm({ pcm: Buffer.concat([loud, Buffer.from([7])]) }).length, loud.length);
  // Resultatet är en egen kopia, inte en vy i indatan.
  const copy = trimPcm({ pcm: loud }); copy[0] ^= 0xff; assert.notEqual(copy[0], loud[0]);
});

// --- ffmpeg-steget på riktiga filer ----------------------------------------------------------------------------------------------
const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;
test('the ffmpeg step on real files: the rewritten take passes Admin speech timing', { skip: ffmpeg ? false : 'ffmpeg saknas' }, async () => {
  const { normalizeTake } = await import('../kinds/repliker.mjs');
  const { ffprobeVideo } = await import('../kinds/talbank.mjs');
  const { inspectMp4Timing } = await import('../../../apps/admin/lib/mp4-media-timing.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'repliker-ffmpeg-'));
  try {
    // Ett klipp som endpointen skriver det (H.264 spår 1, AAC 48 kHz spår 2, 49 rutor) och samma klipp omskrivet.
    const source = join(dir, 'endpoint.mp4');
    const made = spawnSync('ffmpeg', ['-y', '-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc=size=1080x1920:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=24000',
      '-frames:v', '49', '-t', String(49 / 24), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '1', '-movflags', '+faststart', source]);
    assert.equal(made.status, 0, String(made.stderr));
    const take = await normalizeTake({ bytes: readFileSync(source), dir, signal: new AbortController().signal });
    assert.deepEqual(readFileSync(take.file), take.bytes);
    const timing = inspectMp4Timing((start, end) => take.bytes.subarray(start, end), take.bytes.length);
    assert.deepEqual([timing.video.trackId, timing.video.frameCount, timing.video.fps, timing.audio.map(track => track.trackId)], [1, 49, 24, [2]]);
    assert.deepEqual(await ffprobeVideo(take.file), { width: 1080, height: 1920, fps: 24, frameCount: 49 });
  } finally { await rm(dir, { recursive: true, force: true }); }
});
