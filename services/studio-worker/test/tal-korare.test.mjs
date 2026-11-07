// Talkedjans jobb (typen tal, tools/tal-jobb.mjs) utan GPU, nät eller nycklar: Dealer Factorys cli.py, Admin och Blob är
// stand-ins. Proven låser ordningen och spärrarna: källorna ur kedjans leverans prövas mot sha256 före allt annat, en dealer
// utan tal-kropp stoppas innan något körs, PLAN står i journalen före det betalda svepet, ElevenLabs-nyckeln går bara
// till det betalda svepet, talbasen är talkropp, och tagningarna laddas upp utan godkännande eller standard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STUDIO_JOB_KINDS, validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { createTalKind, lastJson, spentCharacters } from '../tools/tal-jobb.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const KEDJA = '6f1c2b3a-4d5e-4f60-8a71-000000000501', KK = '6f1c2b3a-4d5e-4f60-8a71-000000000502', IMPORT = '6f1c2b3a-4d5e-4f60-8a71-000000000503';
const JOBB = '6f1c2b3a-4d5e-4f60-8a71-000000000504';
const IDLE_ID = '11111111-2222-4333-8444-555555555555', BODY_ID = '99999999-2222-4333-8444-555555555555';

function fixture({ talkropp = true, uncertain = [] } = {}) {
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
    async note() {},
    async artifact(name, bytes) { this.artifacts.set(name, Buffer.from(bytes)); },
  };
  const client = { apply: true, async signIn() { order.push('signIn'); return { username: 'jakob', role: 'superadmin' }; },
    async videos() { return [{ id: IDLE_ID, sha256: sha(grund), classification: { dealerId: 'bo', eventId: 'idle.ready' } },
      { id: BODY_ID, sha256: sha(kropp), classification: { dealerId: 'bo', eventId: 'idle.ready' } }]; } };
  let workRoot;
  const run = async ({ args, env }) => {
    runs.push({ args, env }); order.push(`run:${args[1]}${args.includes('--pay-elevenlabs') ? ':paid' : ''}`);
    if (args[1] === 'speech-bank') return { code: 0, stdout: 'Banken klar', stderr: '' };
    const sprak = args[args.indexOf('--language') + 1];
    if (!args.includes('--pay-elevenlabs')) return { code: 0, stdout: `plan\n${JSON.stringify({ lines: 2, done: 0, blocked: [], elevenlabsCharacters: 54, bakes: 2, baker: 'local-docker', status: 'plan', reason: 'x' })}\n`, stderr: '' };
    const out = join(workRoot, 'dealer_outputs', 'bo', 'generated', 'speech-runpod');
    fs.mkdirSync(out, { recursive: true });
    const decl = {};
    const at = new Date(Date.now() + 1000).toISOString().replace(/\.\d{3}Z$/, '+00:00');
    for (const [line, chars] of [['placebets', 24], ['win', 30]]) {
      const status = uncertain.includes(line) ? 'uncertain' : 'ok';
      fs.appendFileSync(join(out, 'series_journal.jsonl'), `${JSON.stringify({ at, step: 'tts', line, language: sprak, status, characters: chars })}\n`);
      if (status !== 'ok') continue;
      const name = `bo_${line}-${sprak}-1.mp4`;
      fs.writeFileSync(join(out, name), `take ${line}`);
      decl[name] = { dealerId: 'bo', lineId: line, language: sprak, source: { status: 'pending' }, review: { status: 'pending' } };
    }
    fs.writeFileSync(join(out, 'speech_declarations.json'), JSON.stringify(decl));
    const results = Object.fromEntries([['placebets'], ['win']].map(([line]) => [line, uncertain.includes(line) ? 'osäkert: ElevenLabs svarade inte' : `bo_${line}-${sprak}-1.mp4`]));
    return { code: uncertain.length ? 1 : 0, stdout: `${JSON.stringify({ status: uncertain.length ? 'delvis' : 'klar', results })}\n`, stderr: '' };
  };
  const make = async () => {
    workRoot = await mkdtemp(join(tmpdir(), 'tal-korare-'));
    return createTalKind({ jobBlob, chainJobs: async (kind, kedja) => { assert.deepEqual([kind, kedja], ['snabb', KEDJA]); return [{ id: KK, steg: 'klippkarta', status: 'succeeded' }, { id: IMPORT, steg: 'import', status: 'succeeded' }]; },
      client, contracts: {}, python: 'python', dealerFactory: 'df', workRoot, rost: null, elevenlabsKey: 'el-secret', run,
      check: async ({ file, declaration }) => ({ file, sha256: sha(fs.readFileSync(file)), local: { frames: 42 }, declaration }),
      upload: async ({ take }) => { uploads.push(take); order.push('upload'); return { id: `id-${take.declaration.lineId}`, status: 'uppladdad', frames: 42, source: 'verified-embedded-av', review: 'pending' }; } });
  };
  const job = { id: JOBB, kind: 'tal', payload: validateStudioJobRequest({ kind: 'tal', payload: { kedja: KEDJA, efter: IMPORT, namn: 'bo', sprak: ['sv'], rost: 'AbCdEf0123456789' } }).payload };
  return { make, job, journal, order, runs, uploads, cleanup: () => (workRoot ? rm(workRoot, { recursive: true, force: true }) : null) };
}

test('the tal kind is paid, one attempt, GPU only and queued only by its chain route', () => {
  const tal = STUDIO_JOB_KINDS.tal;
  assert.deepEqual([tal.paid, tal.maxAttempts, tal.gpu, tal.direct], [true, 1, true, false]);
  assert.throws(() => validateStudioJobRequest({ kind: 'tal', payload: { kedja: KEDJA, efter: IMPORT, namn: 'bo', sprak: ['de'] } }), /studio_job_invalid/);
  assert.throws(() => validateStudioJobRequest({ kind: 'tal', payload: { kedja: KEDJA, efter: IMPORT, namn: 'bo', sprak: ['sv'], godkann: true } }), /studio_job_invalid/);
});

test('a tal job bakes on the speaking body and uploads pending takes; PLAN comes before the paid sweep, the key only to it', async t => {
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
  assert.deepEqual([kvitto.talbas, kvitto.kallor.talkropp.videoId, kvitto.tagningar.map(row => row.review)], ['talkropp', BODY_ID, ['pending', 'pending']]);
  assert.match(result.summary, /2 tagningar för bo ligger i Admin som alternativ och väntar på Godkänn tal/);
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
