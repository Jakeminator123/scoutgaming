// Snabblägets betalda Runway-jobb (pipelines/snabblage/lib/jobb.mjs): begäran som går till Runway, Runways svar
// vid en avvisning, Försök igen efter en avvisning och kostnadstaket för de omskickade jobben. Inget går mot Runway:
// fetch är fejkad och Runways egna klient- och submit-kod (apps/studio, apps/video-studio) körs mot den.
//
// Bakgrund (2026-11-06, kedjan Arga Clownen): vila, blinkar, kliar-huvud och gest avvisades alla sju med 4xx inom sju
// sekunder. request.json bar referensen som {file, sha256, bytes} utan namnet, så den gick inte att byta mot en uri vid
// skick, och filens identitet skickades som uri.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRunwayClient } from '../../../apps/studio/lib/runway-client.mjs';
import { submitTask } from '../../../apps/video-studio/lib/runway/submit.mjs';
import { jobbStatus, planeraJobb, skickaJobb } from '../pipelines/snabblage/lib/jobb.mjs';
import { createJobJournal } from '../lib/journal.mjs';
import { createSnabblageKind, defaultRoots } from '../kinds/snabblage.mjs';
import { paidInJournals } from '../kinds/snabb.mjs';
import { snabbStepState, stepReservation } from '../kinds/snabb-cap.mjs';
import { validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';

const KEY = 'key_fixture_0123456789abcdef0123456789';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
// Begäran som Runway godtog i dag (ny-dealer/robot/scen/orbit-j3-jobb/enter-a/request.json): wan3 utan seed.
const GODKAND_WAN3 = ['model', 'promptText', 'ratio', 'duration', 'audio', 'promptImage'];

/** En snabblägets ctx med fejkad Runway: varje POST går genom submit.mjs till fetch nedan. */
async function setup(answers = []) {
  const root = await mkdtemp(join(tmpdir(), 'snabb-jobb-'));
  const posts = [], logs = [], rows = { plan: [], betalt: [] };
  const fetchImpl = async (url, init) => {
    if (!url.startsWith('https://api.dev.runwayml.com/')) throw new Error(`oväntad adress ${url}`);
    posts.push({ path: new URL(url).pathname, body: JSON.parse(init.body), auth: init.headers.Authorization });
    const [status, json] = answers.shift() ?? [200, { id: `task-${posts.length}` }];
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
  };
  const created = createRunwayClient({ env: { RUNWAY_API_KEY: KEY }, fetchImpl });
  const ctx = {
    namn: 'arga-clownen', roots: { nyDealer: root }, send: true, log: text => logs.push(String(text)),
    journal: { plan: async rad => rows.plan.push(rad), betalt: async rad => rows.betalt.push(rad) },
    runway: { client: async () => ({ asset: created.asset, task: created.task, download: created.download, submit: (path, body) => submitTask(path, body, { key: KEY, fetchImpl }) }) },
  };
  const vila = join(root, 'arga-clownen_vila.png'), keyframe = join(root, 'dealer_keyframe.png'), video = join(root, 'omgor1-pos5-kalla.mp4');
  await writeFile(vila, Buffer.from('\x89PNG vila-bilden'));
  await writeFile(keyframe, Buffer.from('\x89PNG referensbilden'));
  await writeFile(video, Buffer.from('....ftypisom andas'));
  return { root, ctx, posts, logs, rows, files: { vila, keyframe, video } };
}

// Exakt som dealer.mjs planerar dem (steg j, och steget omgor för ett blockklipp).
const beteende = vila => ({ id: 'dealer-blinkar-a', steg: 'dealer', endpoint: '/v1/image_to_video', model: 'wan3', credits: { ovre: 100, forvantat: 100 }, text: 'blinkar kandidat a',
  refs: { vila }, body: { model: 'wan3', promptText: 'the dealer blinks', ratio: 'auto_1080p', duration: 5, audio: false, promptImage: [{ uri: { $ref: 'vila' }, position: 'first' }, { uri: { $ref: 'vila' }, position: 'last' }] } });
const vilan = (video, keyframe) => ({ id: 'omgor1-pos5', steg: 'dealer', endpoint: '/v1/video_to_video', model: 'aleph2', credits: { ovre: 46, forvantat: 28 }, text: 'omgörning 1: pos5',
  refs: { video, keyframe }, body: { model: 'aleph2', videoUri: { $ref: 'video' }, promptText: 'keep the dealing motion', keyframes: [{ uri: { $ref: 'keyframe' }, seconds: 0 }], outputFormat: 'mp4', seed: 4242 } });
const DATA_PNG = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/, DATA_MP4 = /^data:video\/mp4;base64,[A-Za-z0-9+/=]+$/;

test('the request Runway gets: wan3 and aleph2 bodies carry the references as addresses, field for field as the accepted request', async () => {
  const { ctx, posts, files } = await setup();
  await planeraJobb(ctx, beteende(files.vila));
  await planeraJobb(ctx, vilan(files.video, files.keyframe));
  assert.equal((await skickaJobb(ctx, 'dealer-blinkar-a')).status, 'submitted');
  assert.equal((await skickaJobb(ctx, 'omgor1-pos5')).status, 'submitted');
  const [wan3, aleph2] = posts;
  assert.equal(wan3.path, '/v1/image_to_video');
  assert.deepEqual(Object.keys(wan3.body), GODKAND_WAN3, 'samma fält som begäran Runway godtog, och inget seed (wan3 tar inget)');
  assert.deepEqual([wan3.body.model, wan3.body.ratio, wan3.body.duration, wan3.body.audio], ['wan3', 'auto_1080p', 5, false]);
  assert.deepEqual(wan3.body.promptImage.map(p => p.position), ['first', 'last']);
  for (const p of wan3.body.promptImage) assert.match(p.uri, DATA_PNG, 'promptImage[].uri är en adress, inte filens identitet');
  assert.equal(aleph2.path, '/v1/video_to_video');
  assert.deepEqual(Object.keys(aleph2.body), ['model', 'videoUri', 'promptText', 'keyframes', 'outputFormat', 'seed']);
  assert.match(aleph2.body.videoUri, DATA_MP4);
  assert.match(aleph2.body.keyframes[0].uri, DATA_PNG);
  assert.equal(aleph2.body.keyframes[0].seconds, 0);
  // request.json (godkännandet) bär filens identitet och referensens namn, aldrig bytena.
  const request = JSON.parse(await readFile(join(ctx.roots.nyDealer, 'arga-clownen', 'snabblage', 'jobb', 'dealer-blinkar-a', 'request.json'), 'utf8'));
  assert.deepEqual(request.body.promptImage[0].uri, { $ref: 'vila', file: 'arga-clownen_vila.png', sha256: sha(await readFile(files.vila)), bytes: (await readFile(files.vila)).length });
});

test('a rejection writes Runway\'s status and message in the log and the BETALT row, never the key, and costs nothing', async () => {
  const { ctx, posts, logs, rows, files } = await setup([[400, { error: 'Validation of body failed', issues: [{ path: ['promptImage', 0, 'uri'], message: 'Expected string, received object' }] }]]);
  await planeraJobb(ctx, beteende(files.vila));
  const s = await skickaJobb(ctx, 'dealer-blinkar-a');
  assert.equal(posts.length, 1);
  assert.deepEqual([s.status, s.avvisningar, s.senasteAvvisning.http], ['rejected', 1, 400]);
  const rad = rows.betalt.at(-1);
  assert.equal(rad.faktiskt, 0, 'en avvisning debiteras inte');
  assert.match(rad.utfall, /AVVISAD/);
  assert.match(rad.felText, /^HTTP 400 runway_request_failed: Runway avvisade anropet: Validation of body failed .*Expected string, received object/);
  const logg = logs.join('\n');
  assert.match(logg, /dealer-blinkar-a: AVVISAD av Runway \(gång 1, inget debiterat\): HTTP 400 runway_request_failed: .*Validation of body failed/);
  for (const text of [logg, JSON.stringify(rows), JSON.stringify(s)]) assert.equal(text.includes(KEY), false, 'nyckeln syns aldrig');
  assert.equal(posts[0].auth, `Bearer ${KEY}`, 'nyckeln går bara i Authorization-huvudet');
});

test('Försök igen after the 4xx: the stalled jobs (old request.json, status rejected) are planned again and sent once, with addresses', async () => {
  const { ctx, posts, logs, files } = await setup();
  // Läget på workerns disk efter körningen 2026-11-06: request.json utan referensens namn, status rejected.
  const dir = join(ctx.roots.nyDealer, 'arga-clownen', 'snabblage', 'jobb', 'dealer-blinkar-a');
  await mkdir(dir, { recursive: true });
  const bytes = await readFile(files.vila), ident = { file: 'arga-clownen_vila.png', sha256: sha(bytes), bytes: bytes.length };
  const spec = beteende(files.vila);
  const old = { schemaVersion: 1, jobb: spec.id, steg: 'dealer', endpoint: spec.endpoint, model: 'wan3',
    body: { ...spec.body, promptImage: [{ uri: ident, position: 'first' }, { uri: ident, position: 'last' }] },
    refs: { vila: { ...ident, path: files.vila } }, credits: spec.credits, text: spec.text, pendingRefs: [] };
  const oldText = `${JSON.stringify({ ...old, refs: { vila: { file: ident.file, path: files.vila, sha256: ident.sha256, bytes: ident.bytes } } }, null, 2)}\n`;
  await writeFile(join(dir, 'request.json'), oldText);
  const fel = { code: 'runway_request_failed', http: 400, message: 'Runway avvisade anropet: Validation of body failed' };
  await writeFile(join(dir, 'status.json'), JSON.stringify({ status: 'rejected', requestSha256: sha(Buffer.from(oldText)), credits: spec.credits, fel }));

  const planned = await planeraJobb(ctx, spec);
  assert.equal(planned.status, 'planned', 'ett avvisat jobb planeras om (4xx: inget startat, inget debiterat)');
  assert.match(logs.join('\n'), /dealer-blinkar-a: avvisades förra gången \(HTTP 400 runway_request_failed: .*Validation of body failed\); planeras om/);
  const sent = await skickaJobb(ctx, spec.id);
  assert.equal(sent.status, 'submitted');
  assert.equal(posts.length, 1, 'ett POST');
  for (const p of posts[0].body.promptImage) assert.match(p.uri, DATA_PNG);
  // Ett skickat jobb skickas aldrig igen i samma eller nästa körning.
  await planeraJobb(ctx, spec);
  assert.equal((await skickaJobb(ctx, spec.id)).status, 'submitted');
  assert.equal(posts.length, 1);
});

test('a request that still holds a file identity where an address belongs is refused before any POST', async () => {
  const { ctx, posts, files } = await setup();
  await planeraJobb(ctx, beteende(files.vila));
  const dir = join(ctx.roots.nyDealer, 'arga-clownen', 'snabblage', 'jobb', 'dealer-blinkar-a');
  // En request.json utan referensens namn (det gamla formatet), med en status som stämmer: inget får skickas.
  const request = JSON.parse(await readFile(join(dir, 'request.json'), 'utf8'));
  for (const p of request.body.promptImage) delete p.uri.$ref;
  const text = `${JSON.stringify(request, null, 2)}\n`;
  await writeFile(join(dir, 'request.json'), text);
  await writeFile(join(dir, 'status.json'), JSON.stringify({ ...(await jobbStatus(ctx, 'dealer-blinkar-a')), requestSha256: sha(Buffer.from(text)) }));
  await assert.rejects(skickaJobb(ctx, 'dealer-blinkar-a'), /begäran är inte sändbar \(body\.promptImage\[0\]\.uri är ingen adress \(object\)/);
  assert.equal(posts.length, 0);
  assert.equal((await jobbStatus(ctx, 'dealer-blinkar-a')).status, 'planned', 'fortfarande bara planerat');
});

test('the worker journal keeps Runway\'s answer on the BETALT row and in PAKET.md', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-jobb-kind-'));
  const script = join(dir, 'step.mjs');
  await writeFile(script, `import { readFileSync } from 'node:fs';
const request = JSON.parse(readFileSync(0, 'utf8'));
const emit = value => process.stdout.write(JSON.stringify(value) + '\\n');
emit({ type: 'betalt', rad: { steg: request.steg, jobb: 'dealer-gest-a', modell: 'wan3', planerat: 100, faktiskt: 0, utfall: 'AVVISAD (4xx, inget debiterat)', felText: 'HTTP 400 runway_request_failed: Runway avvisade anropet: Validation of body failed' } });
emit({ type: 'result', files: {}, steg: { status: 'klar' } });
`);
  const calls = [];
  const journal = { async step(id, label, work) { return work(); }, async plan() {}, async paid(row) { calls.push(row); }, async note() {}, async artifact() {} };
  const job = { id: '6f1c2b3a-4d5e-4f60-8a71-000000000909', kind: 'snabblage', attempt: 1, maxAttempts: 1,
    payload: validateStudioJobRequest({ kind: 'snabblage', payload: { namn: 'arga-clownen', steg: 'portratt', send: true } }).payload };
  await createSnabblageKind({ roots: defaultRoots({ state: dir }), checks: { ffmpeg: () => true, runway: () => true, repo: () => true }, script })({ job, journal, signal: new AbortController().signal, workDir: dir, env: { RUNWAY_API_KEY: KEY } });
  assert.deepEqual(calls, [{ step: 'portratt', model: 'wan3', credits: 0, taskId: undefined, job: 'dealer-gest-a',
    note: 'dealer-gest-a AVVISAD (4xx, inget debiterat) HTTP 400 runway_request_failed: Runway avvisade anropet: Validation of body failed',
    error: 'HTTP 400 runway_request_failed: Runway avvisade anropet: Validation of body failed' }]);

  const stored = new Map();
  const blob = { async put(key, body) { stored.set(key, String(body)); return { url: `https://blob/${key}`, contentType: 'text/plain' }; } };
  const j = createJobJournal({ job: { id: job.id, kind: 'snabb', attempt: 1, maxAttempts: 1 }, blob, queue: { async setJournalUrl() {} } });
  await j.paid({ step: 'dealer', model: 'wan3', credits: 0, job: 'dealer-gest-a', note: 'dealer-gest-a AVVISAD', error: 'HTTP 422 runway_request_failed: Runway avvisade anropet: ratio' });
  assert.equal(j.state.entries[0].error, 'HTTP 422 runway_request_failed: Runway avvisade anropet: ratio');
  await j.finish('failed', { error: 'x' });
  assert.match([...stored.values()].find(text => text.startsWith('# Jobb')), /dealer-gest-a AVVISAD \| svar: HTTP 422 runway_request_failed/);
});

test('the cap lets Försök igen through for exactly the rejected wan3 jobs: 1 043 paid + 800 reserved ≤ 1 930', async () => {
  const state = await mkdtemp(join(tmpdir(), 'snabb-jobb-cap-'));
  const roots = defaultRoots({ state }), namn = 'arga-clownen';
  const out = join(roots.dealerFactory, 'dealer_outputs', namn), generated = join(out, 'generated');
  await mkdir(join(generated, 'blocks'), { recursive: true });
  await writeFile(join(generated, 'dealer_keyframe.png'), 'referensbild');
  const blocks = {};
  for (const b of ['block_01', 'block_02', 'block_03', 'block_04', 'block_05']) {
    await writeFile(join(generated, 'blocks', `${b}.mp4`), `block ${b}`);
    blocks[b] = { status: 'SUCCEEDED', taskId: `task-${b}`, keyframeSha256: sha('referensbild'), qa: { framesOk: true }, generatedSha256: sha(`block ${b}`) };
  }
  await writeFile(join(out, 'state.json'), JSON.stringify({ blocks }));
  const sju = ['dealer-andning-a', 'dealer-andning-b', 'dealer-blinkar-a', 'dealer-blinkar-b', 'dealer-kliar-huvud-a', 'dealer-kliar-huvud-b', 'dealer-gest-a', 'dealer-gest-b'];
  for (const id of sju) {
    await mkdir(join(roots.nyDealer, namn, 'snabblage', 'jobb', id), { recursive: true });
    await writeFile(join(roots.nyDealer, namn, 'snabblage', 'jobb', id, 'status.json'), JSON.stringify({ status: 'rejected' }));
  }
  // Planens dealersteg (planera.mjs, kostnad.mjs): 1 930 är hela kedjans högsta kostnad med foto (grundloopen wan3 × 2).
  const plan = { steg: [{ id: 'portratt', jobb: [] }, { id: 'dealer', jobb: [{ id: 'dealer-referensbild', ovre: 8 },
    { id: 'dealer-block_01', ovre: 277 }, { id: 'dealer-block_02', ovre: 229 }, { id: 'dealer-block_03', ovre: 215 }, { id: 'dealer-block_04', ovre: 219 }, { id: 'dealer-block_05', ovre: 182 },
    ...sju.map(id => ({ id, ovre: 100 }))] }] };
  const tak = plan.steg[1].jobb.reduce((sum, row) => sum + row.ovre, 0);
  assert.equal(tak, 1930);
  // Journalen från körningen: referensbild 7, blocken 252 + 224 + 196 + 196 + 168, de åtta avvisade med 0.
  const journal = { entries: [['dealer-referensbild', 7], ['dealer-block_01', 252], ['dealer-block_02', 224], ['dealer-block_03', 196], ['dealer-block_04', 196], ['dealer-block_05', 168],
    ...sju.map(id => [id, 0])].map(([job, credits]) => ({ type: 'BETALT', step: 'dealer', job, credits })) };
  const paid = paidInJournals([journal], { jobPrice: job => plan.steg[1].jobb.find(row => row.id === job)?.ovre ?? null, stepPrice: () => tak });
  assert.equal(paid.credits, 1043);
  const reserved = stepReservation({ plan, steg: 'dealer', counted: paid.jobs, state: snabbStepState({ roots, namn }) });
  assert.equal(reserved, 800, 'de åtta omskickade jobben reserveras; blocken och referensbilden är betalda och klara');
  assert.ok(paid.credits + reserved <= tak);
});
