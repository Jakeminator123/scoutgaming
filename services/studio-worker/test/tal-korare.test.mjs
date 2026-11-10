// Talkedjans jobb (typen tal, tools/tal-jobb.mjs) utan GPU, nät eller nycklar: Dealer Factorys cli.py, Admin och Blob är
// stand-ins. Proven låser ordningen och spärrarna: källorna ur kedjans leverans prövas mot sha256 före allt annat, en dealer
// utan tal-kropp stoppas innan något körs, PLAN står i journalen före det betalda svepet, ElevenLabs-nyckeln går bara
// till det betalda svepet och talbasen är talkropp. Rösten: jobbets rost, annars dealerns sparade talprofil, och förvalet
// bara utan sparad röst; fabrikens val prövas före det betalda svepet. Uppladdningen (tal-upload.mjs) mot ett Admin i
// minnet: servern godkänner vid Mät speltid, tagningen blir talfackets standard enligt talkedjans regel och rösten står i
// postens anteckning.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STUDIO_JOB_KINDS, validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { createTalKind, lastJson, spentCharacters, talRost } from '../tools/tal-jobb.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const KEDJA = '6f1c2b3a-4d5e-4f60-8a71-000000000501', KK = '6f1c2b3a-4d5e-4f60-8a71-000000000502', IMPORT = '6f1c2b3a-4d5e-4f60-8a71-000000000503';
const JOBB = '6f1c2b3a-4d5e-4f60-8a71-000000000504';
const IDLE_ID = '11111111-2222-4333-8444-555555555555', BODY_ID = '99999999-2222-4333-8444-555555555555';

const MAUD_VOICE = { provider: 'elevenlabs', voiceId: 'OuqzbdxpeelDZlzGEh8w', modelId: 'eleven_multilingual_v2', language: 'sv' };
const OLD_VOICE = 'aSLKtNoVBZlxQEMsnGL2';
const profile = voice => ({ schemaVersion: 2, state: 'enabled', voice, reference: { kind: 'motion-video', videoId: IDLE_ID, sha256: 'd'.repeat(64), offsetMs: 0 } });

// Fabrikens röstval (dealer_factory/voice.py) i stand-in: --voice-id, annars --voice-profile, annars ELEVENLABS_VOICE_ID.
function factoryVoice(args, env = {}) {
  const at = flag => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
  const settings = { stability: 0.6, similarity_boost: 0.8, style: 0, use_speaker_boost: true };
  if (at('--voice-id')) return { voice: { provider: 'elevenlabs', voiceId: at('--voice-id'), modelId: 'eleven_multilingual_v2', settings }, voiceSource: 'flag' };
  if (at('--voice-profile')) return { voice: { settings, ...JSON.parse(at('--voice-profile')) }, voiceSource: 'profile' };
  if (env.ELEVENLABS_VOICE_ID) return { voice: { provider: 'elevenlabs', voiceId: env.ELEVENLABS_VOICE_ID, modelId: 'eleven_multilingual_v2', settings }, voiceSource: 'default' };
  return {};
}

function fixture({ talkropp = true, uncertain = [], rost = 'AbCdEf0123456789', dealer = { id: 'bo', label: 'Bo' }, forval = null, factory = factoryVoice, oldTake = false } = {}) {
  const grund = Buffer.from('grundloop-bytes'), kropp = Buffer.from('talkropp-bytes');
  const files = new Map();
  const put = (job, name, body) => files.set(`croupier/jobs/${job}/artifacts/${name}`, Buffer.from(body));
  put(KK, 'klippkarta.json', JSON.stringify({ vila: ['bo_vila_andning_01.mp4'] }));
  const klipp = [{ rel: 'vila/bo_vila_andning_01.mp4', sha256: sha(grund), size: grund.length, artifact: `${sha(grund)}.mp4` }];
  if (talkropp) klipp.push({ rel: 'vila/bo_vila_talkropp_01.mp4', sha256: sha(kropp), size: kropp.length, artifact: `${sha(kropp)}.mp4` });
  put(KK, 'leverans.json', JSON.stringify({ schema: 'snabb-leverans/1', namn: 'bo', prov: false, json: [{ rel: 'klippkarta.json', artifact: 'klippkarta.json' }], klipp }));
  put(KK, `${sha(grund)}.mp4`, grund); put(KK, `${sha(kropp)}.mp4`, kropp);
  const jobBlob = { async get(key) { const body = files.get(key); return body ? { stream: new Blob([body]).stream(), size: body.length, contentType: 'x' } : null; } };
  const order = [], runs = [], uploads = [];
  const journal = {
    steps: [], entries: [], artifacts: new Map(),
    async step(id, label, work) { this.steps.push(id); order.push(`step:${id}`); return work(); },
    async plan(row) { this.entries.push({ type: 'PLAN', ...row }); order.push(`PLAN:${row.step}`); },
    async paid(row) { this.entries.push({ type: 'BETALT', ...row }); order.push(`BETALT:${row.step}`); },
    async note(text) { this.entries.push({ type: 'NOTERING', note: text }); order.push('NOTERING'); },
    async artifact(name, bytes) { this.artifacts.set(name, Buffer.from(bytes)); },
  };
  const client = { apply: true, async signIn() { order.push('signIn'); return { username: 'jakob', role: 'superadmin' }; },
    async dealer(id) { order.push(`dealer:${id}`); return dealer; },
    async videos() { return [{ id: IDLE_ID, sha256: sha(grund), classification: { dealerId: 'bo', eventId: 'idle.ready' } },
      { id: BODY_ID, sha256: sha(kropp), classification: { dealerId: 'bo', eventId: 'idle.ready' } }]; } };
  let workRoot;
  const run = async ({ args, env }) => {
    runs.push({ args, env }); order.push(`run:${args[1]}${args.includes('--pay-elevenlabs') ? ':paid' : ''}`);
    if (args[1] === 'speech-bank') return { code: 0, stdout: 'Banken klar', stderr: '' };
    const sprak = args[args.indexOf('--language') + 1], chosen = factory(args, env);
    if (!args.includes('--pay-elevenlabs')) return { code: 0, stdout: `plan\n${JSON.stringify({ lines: 2, done: 0, blocked: [], elevenlabsCharacters: 54, bakes: 2, baker: 'local-docker', status: 'plan', reason: 'x', ...chosen })}\n`, stderr: '' };
    const out = join(workRoot, 'dealer_outputs', 'bo', 'generated', 'speech-runpod');
    fs.mkdirSync(out, { recursive: true });
    const decl = {}, bakes = [];
    const at = new Date(Date.now() + 1000).toISOString().replace(/\.\d{3}Z$/, '+00:00');
    for (const [line, chars] of [['placebets', 24], ['win', 30]]) {
      const status = uncertain.includes(line) ? 'uncertain' : 'ok';
      fs.appendFileSync(join(out, 'series_journal.jsonl'), `${JSON.stringify({ at, step: 'tts', line, language: sprak, status, characters: chars })}\n`);
      if (status !== 'ok') continue;
      const name = `bo_${line}-${sprak}-1.mp4`;
      fs.writeFileSync(join(out, name), `take ${line}`);
      decl[name] = { dealerId: 'bo', lineId: line, language: sprak, videoSha256: sha(`take ${line}`), source: { status: 'pending' }, review: { status: 'pending' } };
      bakes.push({ file: name, sha256: sha(`take ${line}`), voice: chosen.voice });
    }
    // En äldre körnings tagning med en annan röst (en replik som den här körningen inte gjorde om).
    if (oldTake) {
      const name = `bo_push-${sprak}-1.mp4`;
      fs.writeFileSync(join(out, name), 'old take push');
      decl[name] = { dealerId: 'bo', lineId: 'push', language: sprak, videoSha256: sha('old take push'), source: { status: 'pending' }, review: { status: 'pending' } };
      bakes.unshift({ file: name, sha256: sha('old take push'), voice: { provider: 'elevenlabs', voiceId: OLD_VOICE, modelId: 'eleven_multilingual_v2' } });
    }
    fs.writeFileSync(join(out, 'speech_declarations.json'), JSON.stringify(decl));
    fs.writeFileSync(join(out, 'bake_journal.json'), JSON.stringify(bakes));
    const results = Object.fromEntries([['placebets'], ['win']].map(([line]) => [line, uncertain.includes(line) ? 'osäkert: ElevenLabs svarade inte' : `bo_${line}-${sprak}-1.mp4`]));
    return { code: uncertain.length ? 1 : 0, stdout: `${JSON.stringify({ status: uncertain.length ? 'delvis' : 'klar', results })}\n`, stderr: '' };
  };
  const make = async () => {
    workRoot = await mkdtemp(join(tmpdir(), 'tal-korare-'));
    return createTalKind({ jobBlob, chainJobs: async (kind, kedja) => { assert.deepEqual([kind, kedja], ['snabb', KEDJA]); return [{ id: KK, steg: 'klippkarta', status: 'succeeded' }, { id: IMPORT, steg: 'import', status: 'succeeded' }]; },
      client, contracts: {}, python: 'python', dealerFactory: 'df', workRoot, rost: forval, elevenlabsKey: 'el-secret', run,
      check: async ({ file, declaration, voice }) => ({ file, sha256: sha(fs.readFileSync(file)), local: { frames: 42 }, declaration, voice }),
      upload: async ({ take }) => { uploads.push(take); order.push('upload'); return { id: `id-${take.declaration.lineId}`, status: 'uppladdad', frames: 42, source: 'verified-embedded-av', review: 'approved', standard: 'satt' }; } });
  };
  const job = { id: JOBB, kind: 'tal', payload: validateStudioJobRequest({ kind: 'tal', payload: { kedja: KEDJA, efter: IMPORT, namn: 'bo', sprak: ['sv'], ...(rost ? { rost } : {}) } }).payload };
  return { make, job, journal, order, runs, uploads, cleanup: () => (workRoot ? rm(workRoot, { recursive: true, force: true }) : null) };
}

test('the tal kind is paid, one attempt, GPU only and queued only by its chain route', () => {
  const tal = STUDIO_JOB_KINDS.tal;
  assert.deepEqual([tal.paid, tal.maxAttempts, tal.gpu, tal.direct], [true, 1, true, false]);
  assert.throws(() => validateStudioJobRequest({ kind: 'tal', payload: { kedja: KEDJA, efter: IMPORT, namn: 'bo', sprak: ['de'] } }), /studio_job_invalid/);
  assert.throws(() => validateStudioJobRequest({ kind: 'tal', payload: { kedja: KEDJA, efter: IMPORT, namn: 'bo', sprak: ['sv'], godkann: true } }), /studio_job_invalid/);
});

test('a tal job bakes on the speaking body and uploads its takes; PLAN comes before the paid sweep, the key only to it', async t => {
  const f = fixture();
  t.after(f.cleanup);
  const runTal = await f.make();
  const result = await runTal({ job: f.job, journal: f.journal, signal: new AbortController().signal });
  assert.deepEqual(f.journal.steps, ['kalla', 'admin', 'bank', 'tal-sv', 'uppladdning']);
  const bank = f.runs.find(r => r.args[1] === 'speech-bank').args;
  assert.deepEqual([bank[bank.indexOf('--idle-video-id') + 1], bank[bank.indexOf('--talkropp-video-id') + 1], bank[bank.indexOf('--admin-id') + 1]], [IDLE_ID, BODY_ID, 'bo']);
  const [plan, paid] = f.runs.filter(r => r.args[1] === 'speech-series');
  for (const r of [plan, paid]) assert.equal(r.args[r.args.indexOf('--talbas') + 1], 'talkropp');
  assert.equal(plan.args.includes('--pay-elevenlabs'), false);
  assert.equal(plan.env.ELEVENLABS_API_KEY, undefined, 'the free plan never gets the key');
  assert.equal(paid.env.ELEVENLABS_API_KEY, 'el-secret');
  assert.equal(paid.args[paid.args.indexOf('--voice-id') + 1], 'AbCdEf0123456789');
  assert.ok(f.order.indexOf('PLAN:tal-sv') < f.order.indexOf('run:speech-series:paid'), f.order.join(' '));
  assert.ok(f.order.indexOf('run:speech-series:paid') < f.order.indexOf('BETALT:tal-sv'));
  assert.match(f.journal.entries.find(e => e.type === 'BETALT').note, /^54 ElevenLabs-tecken skickade \(2 repliker\)/);
  assert.deepEqual(f.uploads.map(take => take.declaration.lineId).sort(), ['placebets', 'win']);
  assert.ok(f.uploads.every(take => take.declaration.review.status === 'pending'));
  const kvitto = JSON.parse(f.journal.artifacts.get('tal-resultat.json'));
  assert.deepEqual([kvitto.talbas, kvitto.kallor.talkropp.videoId, kvitto.tagningar.map(row => [row.review, row.standard])], ['talkropp', BODY_ID, [['approved', 'satt'], ['approved', 'satt']]]);
  assert.deepEqual([kvitto.rost.voiceId, kvitto.rost.kalla], ['AbCdEf0123456789', 'jobbet']);
  assert.equal(f.order.includes('dealer:bo'), false, 'an explicit job voice needs no profile');
  assert.match(result.summary, /^2 tagningar för bo ligger i Admin: 2 godkända automatiskt, 2 standard i talfacken\. Spelborden får dem när spelbordet publiceras\.$/);
});

test('the voice: the job\'s explicit rost, else the dealer\'s saved profile, else the runner\'s default only without a saved voice', () => {
  const maud = { id: 'maud', speechProfile: profile(MAUD_VOICE) };
  const explicit = talRost({ rost: OLD_VOICE, dealer: maud, forval: 'Forval00000000000000' });
  assert.deepEqual([explicit.kalla, explicit.args, explicit.env], ['jobbet', ['--voice-id', OLD_VOICE], {}]);
  const saved = talRost({ dealer: maud, forval: 'Forval00000000000000' });
  assert.deepEqual([saved.kalla, saved.voice, saved.env], ['talprofilen', MAUD_VOICE, {}]);
  assert.deepEqual([saved.args[0], JSON.parse(saved.args[1])], ['--voice-profile', MAUD_VOICE]);
  for (const dealer of [{ id: 'bo' }, { id: 'bo', speechProfile: { schemaVersion: 2, state: 'preparation', voice: null, reference: null } }, null]) {
    const fallback = talRost({ dealer, forval: 'Forval00000000000000' });
    assert.deepEqual([fallback.kalla, fallback.args, fallback.env], ['forvalet', [], { ELEVENLABS_VOICE_ID: 'Forval00000000000000' }]);
  }
  assert.throws(() => talRost({ dealer: { id: 'bo' } }), error => error.code === 'tal_rost_saknas');
  // En röst hos en annan leverantör blir aldrig förvalet (det vore en annan röst än det rörliga talet).
  const cartesia = { id: 'astrid-6', speechProfile: profile({ provider: 'cartesia', voiceId: 'dc30854e-e398-4579-9dc8-16f6cb2c19b9', modelId: 'sonic-3.5' }) };
  assert.throws(() => talRost({ dealer: cartesia, forval: 'Forval00000000000000' }), error => error.code === 'tal_rost_leverantor');
  assert.equal(talRost({ rost: OLD_VOICE, dealer: cartesia }).kalla, 'jobbet');
  assert.throws(() => talRost({ dealer: { id: 'bo', speechProfile: { voice: 'trasig' } }, forval: 'Forval00000000000000' }), error => error.code === 'tal_talprofil_ogiltig');
});

test('a job without rost bakes with the dealer\'s saved voice, says so in the log and the journal, and records it on the takes', async t => {
  const f = fixture({ rost: null, dealer: { id: 'bo', speechProfile: profile(MAUD_VOICE) }, forval: 'Forval00000000000000' });
  t.after(f.cleanup);
  const runTal = await f.make();
  await runTal({ job: f.job, journal: f.journal, signal: new AbortController().signal });
  const [plan, paid] = f.runs.filter(r => r.args[1] === 'speech-series');
  for (const r of [plan, paid]) {
    assert.equal(r.args.includes('--voice-id'), false);
    assert.deepEqual(JSON.parse(r.args[r.args.indexOf('--voice-profile') + 1]), MAUD_VOICE);
    assert.equal(r.env.ELEVENLABS_VOICE_ID, undefined, 'the default is never handed to the factory when the dealer has a voice');
  }
  assert.ok(f.order.indexOf('dealer:bo') < f.order.indexOf('run:speech-bank'), 'the voice is known before anything runs');
  const note = f.journal.entries.find(e => e.type === 'NOTERING');
  assert.equal(note.note, 'Röst: elevenlabs OuqzbdxpeelDZlzGEh8w · eleven_multilingual_v2 · språk sv · ur dealerns talprofil i Admin');
  assert.match(f.journal.entries.find(e => e.type === 'PLAN').note, /röst OuqzbdxpeelDZlzGEh8w eleven_multilingual_v2, dealerns talprofil/);
  const kvitto = JSON.parse(f.journal.artifacts.get('tal-resultat.json'));
  assert.deepEqual([kvitto.rost.voiceId, kvitto.rost.modelId, kvitto.rost.language, kvitto.rost.kalla], ['OuqzbdxpeelDZlzGEh8w', 'eleven_multilingual_v2', 'sv', 'talprofilen']);
  assert.ok(kvitto.tagningar.every(row => row.rost === 'OuqzbdxpeelDZlzGEh8w'));
  assert.ok(f.uploads.every(take => take.voice?.voiceId === 'OuqzbdxpeelDZlzGEh8w'), 'the bake journal\'s voice reaches the upload');
});

test('without a saved voice the runner\'s default is used, named as the default', async t => {
  const f = fixture({ rost: null, dealer: { id: 'bo' }, forval: 'Forval00000000000000' });
  t.after(f.cleanup);
  const runTal = await f.make();
  await runTal({ job: f.job, journal: f.journal, signal: new AbortController().signal });
  const paid = f.runs.find(r => r.args.includes('--pay-elevenlabs'));
  assert.deepEqual([paid.args.includes('--voice-id'), paid.args.includes('--voice-profile'), paid.env.ELEVENLABS_VOICE_ID], [false, false, 'Forval00000000000000']);
  assert.match(f.journal.entries.find(e => e.type === 'NOTERING').note, /^Röst: elevenlabs Forval00000000000000 · talkörarens förval .*ingen sparad röst$/);
});

test('a dealer without any voice, or a factory that picks another voice, stops before anything is paid', async t => {
  const none = fixture({ rost: null, dealer: { id: 'bo' } });
  t.after(none.cleanup);
  await assert.rejects((await none.make())({ job: none.job, journal: none.journal, signal: new AbortController().signal }), error => error.code === 'tal_rost_saknas');
  assert.deepEqual([none.runs.length, none.journal.entries.length], [0, 0]);
  const lying = fixture({ rost: null, dealer: { id: 'bo', speechProfile: profile(MAUD_VOICE) },
    factory: () => ({ voice: { provider: 'elevenlabs', voiceId: OLD_VOICE, modelId: 'eleven_multilingual_v2' }, voiceSource: 'default' }) });
  t.after(lying.cleanup);
  await assert.rejects((await lying.make())({ job: lying.job, journal: lying.journal, signal: new AbortController().signal }), error => error.code === 'tal_rost_avviker');
  assert.equal(lying.runs.some(r => r.args.includes('--pay-elevenlabs')), false);
  assert.equal(lying.journal.entries.some(e => e.type === 'PLAN' || e.type === 'BETALT'), false);
});

test('an older take with another voice in the working folder is never uploaded', async t => {
  const f = fixture({ rost: null, dealer: { id: 'bo', speechProfile: profile(MAUD_VOICE) }, oldTake: true });
  t.after(f.cleanup);
  const result = await (await f.make())({ job: f.job, journal: f.journal, signal: new AbortController().signal });
  assert.deepEqual(f.uploads.map(take => take.declaration.lineId).sort(), ['placebets', 'win']);
  const kvitto = JSON.parse(f.journal.artifacts.get('tal-resultat.json'));
  assert.deepEqual(kvitto.tagningar.find(row => row.replik === 'push'), { fil: 'bo_push-sv-1.mp4', replik: 'push', sprak: 'sv', status: 'annan-rost', rost: OLD_VOICE });
  assert.match(result.summary, /^2 tagningar för bo .* 1 äldre tagningar med en annan röst laddades inte upp\./);
});

// Admin i minnet: registret, projektet och servern som godkänner vid Mät speltid (approve: false = Admin före deployen).
async function adminInMemory({ approve = true, videos = [], standard = null } = {}) {
  const { addDealer, createEmptyProject } = await import('../../../packages/presentation/contracts/studio-model.mjs');
  const { bindSpeechSlotStandard } = await import('../../../packages/presentation/contracts/speech-slot-bindings.mjs');
  const { loadUploadContracts } = await import('../tools/tal-upload.mjs');
  const contracts = { ...await loadUploadContracts(), blobClient: () => ({ put: async pathname => ({ pathname }) }) };
  let project = { ...addDealer(createEmptyProject(), 'bo', 'Bo'), revision: 'rev-1' }, revision = 1, n = 0;
  if (standard) project = bindSpeechSlotStandard(project, { dealerId: 'bo', eventId: 'speak.other', situation: 'greeting', videoId: standard });
  const state = { videos: structuredClone(videos), puts: [], grants: new Map() };
  const client = { apply: true,
    async dealer(id) { return project.dealers.find(row => row.id === id) ?? null; },
    async videos() { return structuredClone(state.videos); },
    async get(p) { assert.equal(p, '/admin-app/api/project'); return { project: structuredClone(project) }; },
    async put(p, body) {
      assert.equal(p, '/admin-app/api/project');
      if (body.expectedRevision !== project.revision) throw Object.assign(Error('409'), { status: 409 });
      state.puts.push(body); project = { ...body.project, revision: `rev-${++revision}` }; return { project };
    },
    async post(p, body) {
      if (p === '/admin-app/api/videos/upload' && body.operation === 'prepare') {
        const id = `7${String(++n).padStart(7, '0')}-0000-4000-8000-000000000000`, pathname = `croupier/media/dealers/bo/review/uploads/${id}/${body.sha256}.mp4`;
        state.grants.set(id, { id, sha256: body.sha256, size: body.size, contentType: 'video/mp4', available: true, revision: 'm1', classification: body.classification });
        return { id, pathname, clientToken: 'token', ticket: id };
      }
      if (p === '/admin-app/api/videos/upload' && body.operation === 'commit') { state.videos.push(state.grants.get(body.ticket)); return { id: body.ticket }; }
      if (p === '/admin-app/api/videos/measure-timing') {
        const record = state.videos.find(row => row.id === body.id), speech = record.classification.recordedSpeech;
        const identity = Object.fromEntries(Object.entries(speech).filter(([key]) => !['schemaVersion', 'source', 'review'].includes(key)));
        const at = new Date().toISOString();
        record.mediaTiming = { schemaVersion: 1, mediaId: record.id, sha256: record.sha256, size: record.size, recordedSpeechIdentitySha256: 'f'.repeat(64),
          video: { trackId: 1, frameCount: 72, fps: 24, firstPtsUs: 0, lastPtsUs: 2958333, endUs: 3000000 }, audio: [{ trackId: 2, firstPtsUs: 0, endUs: 3200000 }], endUs: 3200000, audioTailUs: 200000 };
        speech.source = { status: 'verified-embedded-av', by: 'jakob', at, identity };
        if (approve) speech.review = { status: 'approved', by: 'Talkedjan', at, identity };
        record.revision = 'm2';
        return { media: structuredClone(record) };
      }
      throw Error(`oväntat anrop ${p}`);
    } };
  return { contracts, client, state, project: () => project };
}
function bakedTake(sha, takeId = 'take-1', voice = undefined) {
  const declaration = { schemaVersion: 2, sourceKind: 'embedded-mp4-av', dealerId: 'bo', lineId: 'greeting', takeId, language: 'sv', exactText: 'Välkommen till bordet.',
    videoSha256: sha, fps: 24, frameCount: 72, videoTrackId: 1, audioTrackId: 2, entryPose: 'VILA', exitPose: 'VILA', source: { status: 'pending' }, review: { status: 'pending' } };
  return { file: `bo_greeting-sv-${sha.slice(0, 4)}.mp4`, bytes: Buffer.alloc(4096), sha256: sha, declaration, speech: structuredClone(declaration), dealerId: 'bo', lineId: 'greeting',
    eventId: 'speak.other', local: { frames: 72 }, ...(voice ? { voice } : {}) };
}

test('the voice is the origin note on the new take\'s media record, read from the bake journal', async () => {
  const { takeNotes, takeVoice, takesInDir, uploadTake } = await import('../tools/tal-upload.mjs');
  const admin = await adminInMemory();
  const result = await uploadTake({ client: admin.client, contracts: admin.contracts, take: bakedTake('9'.repeat(64), 'take-1', MAUD_VOICE) });
  const record = admin.state.videos.find(row => row.id === result.id);
  assert.equal(record.classification.notes, 'Bakat tal (ElevenLabs + MuseTalk, moving-gpu-worker) · röst elevenlabs OuqzbdxpeelDZlzGEh8w eleven_multilingual_v2: "Välkommen till bordet."');
  assert.equal(takeNotes('Hej.'), 'Bakat tal (ElevenLabs + MuseTalk, moving-gpu-worker): "Hej."', 'without a known voice the note is as before');
  const dir = await mkdtemp(join(tmpdir(), 'tal-rost-'));
  try {
    fs.writeFileSync(join(dir, 'bo_win-sv-1.mp4'), 'x');
    fs.writeFileSync(join(dir, 'speech_declarations.json'), JSON.stringify({ 'bo_win-sv-1.mp4': { videoSha256: 'b'.repeat(64) } }));
    fs.writeFileSync(join(dir, 'bake_journal.json'), JSON.stringify([{ file: 'bo_win-sv-1.mp4', sha256: 'a'.repeat(64), voice: { voiceId: OLD_VOICE } },
      { file: 'bo_win-sv-1.mp4', sha256: 'b'.repeat(64), voice: MAUD_VOICE }]));
    assert.deepEqual(takesInDir(dir).map(entry => entry.voice), [MAUD_VOICE], 'the voice of exactly these bytes');
    assert.equal(takeVoice(dir, 'bo_win-sv-1.mp4', 'c'.repeat(64)), null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a new take is approved by the server and takes the silent gesture slot; a newer run gets the next take number and replaces the older take', async () => {
  const { speechSlotStandard } = await import('../../../packages/presentation/contracts/speech-slot-bindings.mjs');
  const { uploadTake } = await import('../tools/tal-upload.mjs');
  const GEST = '60000000-0000-4000-8000-000000000001';
  const gesture = { id: GEST, sha256: 'e'.repeat(64), size: 4096, available: true, contentType: 'video/mp4', revision: 'g1',
    classification: { dealerId: 'bo', eventId: 'speak.other', kind: 'speech', situation: 'greeting', role: 'standard', label: 'gest', notes: '', playback: 'once', silentGesture: true } };
  const admin = await adminInMemory({ videos: [gesture], standard: GEST });
  const first = await uploadTake({ client: admin.client, contracts: admin.contracts, take: bakedTake('a'.repeat(64)) });
  assert.deepEqual([first.status, first.review, first.standard], ['uppladdad', 'approved', 'satt']);
  const standardId = () => speechSlotStandard(admin.project(), 'bo', 'speak.other', 'greeting').videoGenerationId;
  assert.equal(standardId(), first.id, 'the take replaces the chain\'s silent gesture');
  // Samma bytes igen (en omkörning): ingen ny post, standarden står.
  const again = await uploadTake({ client: admin.client, contracts: admin.contracts, take: bakedTake('a'.repeat(64)) });
  assert.deepEqual([again.status, again.id, again.standard], ['fanns', first.id, 'redan']);
  // En nyare körning med nya bytes och samma takeId: take-2, godkänd och standard i stället för den äldre.
  await new Promise(resolve => setTimeout(resolve, 5));
  const newer = await uploadTake({ client: admin.client, contracts: admin.contracts, take: bakedTake('b'.repeat(64)) });
  assert.deepEqual([newer.status, newer.review, newer.standard], ['uppladdad', 'approved', 'satt']);
  assert.equal(admin.state.videos.find(row => row.id === newer.id).classification.recordedSpeech.takeId, 'take-2');
  assert.equal(standardId(), newer.id);
  assert.equal(admin.state.videos.find(row => row.id === first.id).classification.recordedSpeech.review.status, 'approved', 'the older take keeps its approval');
  assert.equal(admin.state.puts.length, 2);
});

test('before the Admin deploy a take stays waiting and is never made standard', async () => {
  const { uploadTake } = await import('../tools/tal-upload.mjs');
  const admin = await adminInMemory({ approve: false });
  const result = await uploadTake({ client: admin.client, contracts: admin.contracts, take: bakedTake('c'.repeat(64)) });
  assert.deepEqual([result.status, result.review, result.standard], ['uppladdad', 'pending', null]);
  assert.equal(admin.state.puts.length, 0);
});

test('a dealer without a speaking body stops before any process runs or anything is paid', async t => {
  const f = fixture({ talkropp: false });
  t.after(f.cleanup);
  const runTal = await f.make();
  await assert.rejects(runTal({ job: f.job, journal: f.journal, signal: new AbortController().signal }), error => error.code === 'tal_talkropp_saknas');
  assert.deepEqual([f.runs.length, f.journal.entries.length, f.uploads.length], [0, 0, 0]);
});

test('an uncertain ElevenLabs call is journaled as uncertain, the rest is uploaded, and the job ends partial', async t => {
  const f = fixture({ uncertain: ['win'] });
  t.after(f.cleanup);
  const runTal = await f.make();
  await assert.rejects(runTal({ job: f.job, journal: f.journal, signal: new AbortController().signal }), error => error.code === 'tal_delvis' && /win/.test(error.message));
  const paid = f.journal.entries.find(e => e.type === 'BETALT');
  assert.match(paid.note, /^24 ElevenLabs-tecken skickade \(1 repliker\); okänt utfall, skickas inte om: win/);
  assert.deepEqual(f.uploads.map(take => take.declaration.lineId), ['placebets']);
});

test('the result line and the spent characters are read exactly', () => {
  assert.deepEqual(lastJson('rad\n{"status":"plan","elevenlabsCharacters":434}\nBara plan: x.\n'), { status: 'plan', elevenlabsCharacters: 434 });
  assert.equal(lastJson('ingen json'), null);
  assert.deepEqual(spentCharacters(join(tmpdir(), 'finns-inte.jsonl'), { language: 'sv', since: '2026-11-07T00:00:00+00:00' }), { characters: 0, ok: [], uncertain: [] });
});

test('the Admin client of tal-upload and tal-korare picks its address once from the /admin-app/api/health probe', async t => {
  const { createAdminClient } = await import('../tools/tal-upload.mjs');
  const seen = [], original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  // Före Vercel-deployen: webbens 404 utan JSON på sondvägen; Admin svarar på den gamla adressen.
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname;
    seen.push({ path, redirect: init.redirect, method: init.method });
    if (path.startsWith('/admin-app/')) return new Response('<!doctype html>', { status: 404 });
    if (path === '/studio/api/videos/missing') return new Response('<!doctype html>', { status: 404 });
    return new Response(JSON.stringify({ videos: [{ id: 'a' }] }), { status: 200 });
  };
  const client = createAdminClient({ origin: 'https://www.example.invalid', apply: false, env: {} });
  assert.deepEqual(await client.videos(), [{ id: 'a' }]);
  assert.deepEqual(await client.get('/admin-app/api/videos'), { videos: [{ id: 'a' }] });
  // En 404 utanför sonden är ett fel, också utan JSON, och byter aldrig adress igen.
  await assert.rejects(client.get('/admin-app/api/videos/missing'), error => error.status === 404);
  assert.deepEqual(seen.map(row => row.path), ['/admin-app/api/health', '/studio/api/videos', '/studio/api/videos', '/studio/api/videos/missing']);
  assert.ok(seen.every(row => row.redirect === 'manual' && row.method === 'GET'));
  // Efter deployen svarar sonden med Admins JSON (också ett avslag), och /admin-app används; en 404 i ett anrop
  // efteråt (utan JSON) byter inte till den gamla adressen.
  seen.length = 0;
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname;
    seen.push({ path, redirect: init.redirect });
    if (path === '/admin-app/api/health') return new Response(JSON.stringify({ error: 'Begäran måste komma från labbet.' }), { status: 403 });
    if (path === '/admin-app/api/videos/missing') return new Response('<!doctype html>', { status: 404 });
    return new Response(JSON.stringify({ videos: [] }), { status: 200 });
  };
  const after = createAdminClient({ origin: 'https://www.example.invalid', env: {} });
  assert.deepEqual(await after.videos(), []);
  await assert.rejects(after.get('/admin-app/api/videos/missing'), error => error.status === 404);
  assert.deepEqual(seen.map(row => row.path), ['/admin-app/api/health', '/admin-app/api/videos', '/admin-app/api/videos/missing']);
});

test('--origin is exactly one origin: https, or http only on this machine; credentials in the address are refused', async () => {
  const { httpsOrigin } = await import('../tools/tal-upload.mjs');
  for (const ok of ['https://www.scoutgaming.tech', 'https://preview.example.invalid:8443', 'http://localhost:3000', 'http://127.0.0.1:3100', 'http://[::1]:3000'])
    assert.equal(httpsOrigin(ok), ok);
  for (const refused of ['http://www.scoutgaming.tech', 'http://localhost.example.invalid', 'http://192.168.1.10:3000', 'https://user:pass@www.scoutgaming.tech',
    'https://user@www.scoutgaming.tech', 'http://user:pass@localhost:3000', 'https://www.scoutgaming.tech/', 'https://www.scoutgaming.tech/admin-app', 'ftp://localhost', 'inte en adress'])
    assert.throws(() => httpsOrigin(refused), error => error.code === 'usage', refused);
});
