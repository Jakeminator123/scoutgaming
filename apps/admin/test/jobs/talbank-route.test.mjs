// Talbankens vägar (apps/admin/lib/talbank-route.mjs genom studio-jobs-api.mjs): Admin-sessionen ser läget och köar jobbet med
// klipp som servern väljer; bara jobbtjänsten med servernyckeln får klippens sökvägar och lämnar banken, som kontrolleras mot
// lagret innan dealers[].movingSpeech sparas i en sparning. Inget nät och ingen databas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createStudioJobsApi } from '../../lib/studio-jobs-api.mjs';
import { talbankPlan } from '../../lib/dealers/talbank-sources.mjs';
import { talbankState } from '../../lib/talbank-route.mjs';
import { validateStudioJobRequest } from '../../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { addDealer, createSeedProject, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { createMovingSpeechSourceSet } from '../../../../services/game/speech/moving/moving-speech-bank.mjs';
import { INHERITED_FILM_BANK_ID, registeredFilmedProfileById } from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const origin = 'https://studio.example.invalid', scope = { environment: 'jobs-test', workspaceId: 'isolated' };
const config = { scope, apiBase: '/admin-app/api/admin', authBase: '/admin-app/api/auth', allowedOrigins: ['https://public.example.invalid', origin], publicHosts: ['public.example.invalid', 'studio.example.invalid'] };
const TOKEN = 't'.repeat(48), JOB = '6f1c2b3a-4d5e-4f60-8a71-000000000801', DEALER = 'linnea';
const VILA = '00000000-0000-4000-8000-000000000001', GIV1 = '00000000-0000-4000-8000-000000000002', GIV2 = '00000000-0000-4000-8000-000000000003';
const bytesOf = id => Buffer.from(`clip-${id}`);
// The dealer's GPU-plats in the drift variable (a row would do the same; talplats-route.test.mjs).
const OWN = 'endpointlinnea0';
const GPU = { CROUPIER_STUDIO_MOVING_DRIFT_API: '1', CROUPIER_STUDIO_MOVING_DRIFT_PROFILES: JSON.stringify([{ id: DEALER, label: DEALER, dealerId: DEALER, endpointId: OWN, releaseDigest: 'e'.repeat(64), bankHash: 'document' }]) };
const NO_PLACE = 'Dealern har ingen GPU-plats. Tryck Sätt upp tal på kortet Tal.';

function media(id, eventId, kind) {
  const bytes = bytesOf(id);
  return { id, sha256: sha(bytes), size: bytes.length, contentType: 'video/mp4', pathname: `croupier/media/dealers/${DEALER}/review/uploads/${id}/${sha(bytes)}.mp4`,
    classification: { dealerId: DEALER, eventId, kind, role: 'standard', situation: '', label: eventId, notes: '', playback: 'once',
      compositing: { mode: 'green-screen', threshold: .23, softness: .15, despill: 0 } } };
}
const records = [media(VILA, 'idle.ready', 'idle'), media(GIV1, 'deal.player.left', 'action'), media(GIV2, 'deal.dealer', 'action')];
const inventoryOf = rows => ({ videos: rows.map(row => ({ id: row.id, dealer: DEALER, sha256: row.sha256, bytes: row.size, contentType: 'video/mp4', storage: 'private-blob',
  available: true, integrity: 'verified', classification: structuredClone(row.classification) })), families: [] });

function projectWithIdle() {
  const project = addDealer(createSeedProject(), DEALER, 'Linnea');
  const line = project.lines.find(row => row.dealerId === DEALER && row.eventId === 'idle.ready');
  line.variants.find(row => row.id === line.baselineVariantId).videoGenerationId = VILA;
  return validateProject(project);
}

// Banken i lagret som workern lämnar den: manifest, kvitto och arkiv under dealerns moving-bank/.
function bankIn(objects, payloadClips = [VILA, GIV1, GIV2]) {
  const clips = records.filter(row => payloadClips.includes(row.id)).map(row => ({ videoId: row.id, sha256: row.sha256, bytes: row.size, fps: 24, frameCount: 48, width: 1080, height: 1920 }));
  const sourceSet = createMovingSpeechSourceSet({ dealerId: DEALER, clips, rest: { videoId: VILA, frame: 0 } });
  const folder = `croupier/media/dealers/${DEALER}/runtime/moving-bank/11111111-1111-4111-8111-111111111111/`;
  const archive = Buffer.from('prepared-bank-tar');
  const receipt = Buffer.from(JSON.stringify({ status: 'prepared', dealerId: DEALER, workerAvatar: DEALER, sourceSetSha256: sourceSet.sourceSetSha256, avatarSha256: sha(archive), visualApproval: false, poolFrames: 120 }));
  const file = (bytes, ext, contentType) => ({ provider: 'vercel-blob', pathname: `${folder}${sha(bytes)}.${ext}`, contentType, size: bytes.length, sha256: sha(bytes) });
  const manifest = Buffer.from(JSON.stringify({ schemaVersion: 1, sourceSet, archive: file(archive, 'bin', 'application/octet-stream'), receipt: file(receipt, 'json', 'application/json') }));
  for (const bytes of [archive, receipt, manifest]) objects.set(`${folder}${sha(bytes)}.${bytes === archive ? 'bin' : 'json'}`, bytes);
  return { record: file(manifest, 'json', 'application/json'), bankHash: sha(archive), sourceSetSha256: sourceSet.sourceSetSha256 };
}

// drift: rörligt tals taldrift (studio-native-runtime.mjs, movingDriftControl); med den får banken talets runtime och kroken efter sparningen.
function fixture({ rows = records, job = {}, env = {}, drift = null, voice = null } = {}) {
  let project = projectWithIdle();
  if (voice) project = validateProject({ ...project, dealers: project.dealers.map(row => (row.id === DEALER ? { ...row, speechProfile: { schemaVersion: 2, state: 'preparation', voice, reference: null } } : row)) });
  const objects = new Map(), saves = [], queued = [];
  const jobRow = { id: JOB, kind: 'talbank', status: 'running', cancelRequestedAt: null, createdBy: 'Personal', createdAt: '2026-11-09T05:00:00.000Z', finishedAt: null,
    payload: { dealerId: DEALER, clips: [VILA, GIV1, GIV2].sort(), rest: { videoId: VILA, frame: 0 }, endpointId: null }, ...job };
  const store = {
    async ready() { return true; },
    async get(id) { return id === JOB ? structuredClone(jobRow) : null; },
    async listForDealer() { return queued.length ? [{ ...queued.at(-1), status: 'queued' }] : []; },
    async enqueueExclusive(request, { actor, dealerId }) { queued.push({ id: '6f1c2b3a-4d5e-4f60-8a71-000000000802', kind: request.kind, payload: request.payload, actor, dealerId, status: 'queued' }); return { ...queued.at(-1), createdAt: 'now' }; },
  };
  const runtime = {
    loadProject: async () => structuredClone(project),
    inventory: async () => inventoryOf(rows),
    mediaRecords: async ids => rows.filter(row => ids.includes(row.id)).map(row => ({ id: row.id, record: row })),
    async saveProject(next, { expectedRevision, actor }) { assert.equal(expectedRevision, project.revision); saves.push({ next, actor }); project = validateProject({ ...next, revision: `${next.revision}-x` }); return project; },
    readers: () => ({ read: async pathname => objects.get(pathname) ?? Buffer.alloc(0), digest: async pathname => ({ size: objects.get(pathname)?.length ?? 0, sha256: sha(objects.get(pathname) ?? Buffer.alloc(0)) }) }),
  };
  const authorize = async () => ({ user: 'Personal', role: 'admin', scope });
  const api = createStudioJobsApi({ authorize, config, store, blob: { get: async () => null }, env: { STUDIO_WORKER_ADMIN_TOKEN: TOKEN, ...env }, talbank: runtime,
    ...(drift ? { tal: { loadProject: runtime.loadProject, inventory: runtime.inventory, saveProject: runtime.saveProject, movingDrift: drift } } : {}) });
  const call = async (path, { method = 'GET', body, headers = {} } = {}) => {
    const response = await api.handle(new Request(`${origin}/admin-app/api/jobs/${path}`, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const worker = { authorization: `Bearer ${TOKEN}` }, session = { origin, 'sec-fetch-site': 'same-origin' };
  return { call, worker, session, objects, saves, queued, project: () => project, jobRow };
}

test('the clip choice is the dealer\'s published rest first and every deal take; without either nothing is queued', () => {
  const plan = talbankPlan({ project: projectWithIdle(), inventory: inventoryOf(records), dealerId: DEALER });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.clips.map(clip => [clip.videoId, clip.role]), [[VILA, 'vila'], [GIV2, 'giv'], [GIV1, 'giv']]);
  assert.deepEqual(plan.rest, { videoId: VILA, frame: 0 });
  assert.deepEqual(talbankPlan({ project: projectWithIdle(), inventory: inventoryOf(records.slice(0, 1)), dealerId: DEALER }).problem, 'giv');
  assert.deepEqual(talbankPlan({ project: addDealer(createSeedProject(), DEALER, 'Linnea'), inventory: inventoryOf(records), dealerId: DEALER }).problem, 'vila');
  // Inspelat tal och andra dealers klipp är aldrig källor.
  const speech = structuredClone(records); speech[1].classification.recordedSpeech = { schemaVersion: 1 };
  assert.equal(talbankPlan({ project: projectWithIdle(), inventory: inventoryOf(speech), dealerId: DEALER }).clips.length, 2);
  assert.deepEqual([talbankState({ jobs: [{ status: 'running' }] }), talbankState({ movingSpeech: {} }), talbankState({ jobs: [{ status: 'failed' }] }), talbankState()],
    ['byggs', 'klar', 'misslyckades', 'saknas']);
});

// 10 Nov 2026: the shared table's opening line is said over the table's own deal, which begins with the reach for the
// shoe and ends with the hole card. The bank holds the dealer's saved shoe transitions (as the table chooses them) and
// the hole and flip takes too.
const TO = '00000000-0000-4000-8000-000000000010', FROM = '00000000-0000-4000-8000-000000000011', FLIP = '00000000-0000-4000-8000-000000000012';
const OTHER = '00000000-0000-4000-8000-000000000013';
function shoeMedia(id, situation) {
  const row = media(id, 'transition.shoe', 'action'); row.classification.situation = situation; return row;
}
function projectWithShoe(project = projectWithIdle(), slots = { 'to-shoe': TO, 'from-shoe': FROM }) {
  const line = project.lines.find(row => row.dealerId === DEALER && row.eventId === 'transition.shoe');
  for (const [situation, id] of Object.entries(slots)) line.variants.push({ ...structuredClone(line.variants[0]), id: `${DEALER}.transition.shoe.slot.${situation}`, videoGenerationId: id });
  return project;
}

test('the bank also holds the saved shoe transitions and the flip, in a fixed order, each a usable source', () => {
  const rows = [...records, shoeMedia(TO, 'to-shoe'), shoeMedia(FROM, 'from-shoe'), media(FLIP, 'reveal.dealer', 'action'), shoeMedia(OTHER, 'to-shoe')];
  const plan = talbankPlan({ project: projectWithShoe(), inventory: inventoryOf(rows), dealerId: DEALER });
  assert.deepEqual(plan.clips.map(clip => [clip.videoId, clip.role, clip.target]),
    [[VILA, 'vila', null], [TO, 'overgang', 'to-shoe'], [FROM, 'overgang', 'from-shoe'], [GIV2, 'giv', 'dealer'], [FLIP, 'giv', 'flip'], [GIV1, 'giv', 'left']]);
  // Only the slot's saved standard: an unbound upload for the same slot is never a source.
  assert.ok(!plan.clips.some(clip => clip.videoId === OTHER));
  // A transition that is recorded speech (or archived) is left out; the rest of the bank stands.
  const speech = structuredClone(rows); speech.find(row => row.id === FROM).classification.recordedSpeech = { schemaVersion: 1 };
  assert.deepEqual(talbankPlan({ project: projectWithShoe(), inventory: inventoryOf(speech), dealerId: DEALER }).clips.map(clip => clip.videoId), [VILA, TO, GIV2, FLIP, GIV1]);
  // A dealer without saved transitions keeps the bank as before.
  assert.deepEqual(talbankPlan({ project: projectWithIdle(), inventory: inventoryOf(rows), dealerId: DEALER }).clips.map(clip => clip.role), ['vila', 'giv', 'giv', 'giv']);
  // Transitions alone are no deal clips.
  assert.equal(talbankPlan({ project: projectWithShoe(), inventory: inventoryOf([records[0], shoeMedia(TO, 'to-shoe'), shoeMedia(FROM, 'from-shoe')]), dealerId: DEALER }).problem, 'giv');
});

test('with a filmed profile the bank holds every take of the boxes, the dealer, the hole card and the flip', () => {
  const base = registeredFilmedProfileById(INHERITED_FILM_BANK_ID), synthetic = key => sha(`synthetic ${DEALER} ${key}`);
  const project = projectWithShoe();
  project.dealers.find(row => row.id === DEALER).filmedProfile = { schemaVersion: 1, id: `studio-${DEALER}-${sha('copy').slice(0, 8)}`, kind: 'copy', base: base.id,
    takes: Object.fromEntries(base.takes.map(take => [take.key, { sha256: synthetic(take.key) }])) };
  const takeRows = base.takes.map((take, i) => ({ ...media(`00000000-0000-4000-8000-${String(100 + i).padStart(12, '0')}`, 'deal.dealer', 'action'), sha256: synthetic(take.key) }));
  const plan = talbankPlan({ project, inventory: inventoryOf([records[0], shoeMedia(TO, 'to-shoe'), shoeMedia(FROM, 'from-shoe'), ...takeRows]), dealerId: DEALER });
  assert.equal(plan.ok, true);
  const targets = plan.clips.filter(clip => clip.role === 'giv').map(clip => clip.target);
  assert.deepEqual([...new Set(targets)].sort(), [...new Set(base.takes.map(take => take.target))].sort());
  assert.ok(targets.includes('hole') && targets.includes('flip'));
  assert.equal(plan.clips.length, 3 + base.takes.length);
  assert.deepEqual(plan.clips.slice(0, 3).map(clip => clip.role), ['vila', 'overgang', 'overgang']);
});

test('the session sees the state and queues the job; the server chooses the clips and the endpoint', async () => {
  const f = fixture({ env: GPU });
  const status = await f.call(`talbank/${DEALER}`);
  assert.equal(status.status, 200);
  assert.deepEqual([status.body.state, status.body.plan], ['saknas', { ok: true, clips: 3, deals: 2 }]);
  const queued = await f.call(`talbank/${DEALER}`, { method: 'POST', body: { clips: ['ignored'] }, headers: f.session });
  assert.equal(queued.status, 201, JSON.stringify(queued.body));
  assert.deepEqual(f.queued[0].payload, { clips: [VILA, GIV1, GIV2].sort(), dealerId: DEALER, endpointId: OWN, rest: { frame: 0, videoId: VILA } });
  // Without a GPU-plats no bank is queued (it would be built on another dealer's place): Sätt upp tal creates the place first.
  const homeless = fixture();
  const none = await homeless.call(`talbank/${DEALER}`, { method: 'POST', body: {}, headers: homeless.session });
  assert.deepEqual([none.status, none.body.error, none.body.message, homeless.queued.length], [422, 'studio_talbank_refused', NO_PLACE, 0]);
  assert.deepEqual([f.queued[0].actor, f.queued[0].dealerId], ['Personal', DEALER]);
  assert.equal((await f.call(`talbank/${DEALER}`)).body.state, 'byggs');
  // Cross-site and unknown dealers are refused; a dealer without deal clips gets the reason in words.
  assert.equal((await f.call(`talbank/${DEALER}`, { method: 'POST', body: {}, headers: { origin: 'https://evil.invalid', 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await f.call('talbank/nobody', { method: 'POST', body: {}, headers: f.session })).status, 404);
  const bare = fixture({ rows: records.slice(0, 1) });
  const refused = await bare.call(`talbank/${DEALER}`, { method: 'POST', body: {}, headers: bare.session });
  assert.deepEqual([refused.status, refused.body.error, refused.body.message], [422, 'studio_talbank_refused', 'Dealern saknar publicerade givklipp. Lägg till givklippen först.']);
});

test('only the job service gets the clip paths and the dealer\'s GPU-plats as it is now, and only for a running talbank job', async () => {
  const f = fixture({ env: GPU });
  for (const headers of [{}, { authorization: `Bearer ${'x'.repeat(48)}` }, f.session]) assert.equal((await f.call(`${JOB}/talbank`, { headers })).status, 401);
  const answer = await f.call(`${JOB}/talbank`, { headers: f.worker });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body.sources.map(row => [row.videoId, row.pathname]), [VILA, GIV1, GIV2].sort().map(id => [id, records.find(row => row.id === id).pathname]));
  // The place is looked up when the job runs, not when it was queued: a job queued without one (Sätt upp tal) gets the place
  // that exists now, and a dealer without one gets a sentence, never another dealer's place.
  assert.equal(answer.body.endpointId, OWN);
  assert.equal((await fixture({ env: GPU, job: { payload: { ...f.jobRow.payload, endpointId: 'endpointqueued1' } } }).call(`${JOB}/talbank`, { headers: f.worker })).body.endpointId, OWN);
  const homeless = await fixture({ env: { CROUPIER_STUDIO_MOVING_DRIFT_API: '1', CROUPIER_STUDIO_MOVING_DRIFT_PROFILES: JSON.stringify([{ id: 'maud', label: 'Maud', dealerId: 'maud', endpointId: 'endpointmaud01', releaseDigest: 'e'.repeat(64), bankHash: 'document' }]) } })
    .call(`${JOB}/talbank`, { headers: f.worker });
  assert.deepEqual([homeless.status, homeless.body], [409, { error: 'studio_talbank_ingen_plats', detail: NO_PLACE }]);
  const cancelled = fixture({ env: GPU, job: { cancelRequestedAt: '2026-11-09T05:01:00.000Z' } });
  assert.equal((await cancelled.call(`${JOB}/talbank`, { headers: cancelled.worker })).status, 409);
  const archived = structuredClone(records); archived[2].classification.archived = true;
  const gone = await fixture({ env: GPU, rows: archived }).call(`${JOB}/talbank`, { headers: f.worker });
  assert.deepEqual([gone.status, gone.body.error], [409, 'studio_talbank_source_unpublished']);
});

test('the finished bank is checked against the store before one save writes dealers[].movingSpeech; the same bank twice saves once', async () => {
  const f = fixture();
  const result = bankIn(f.objects);
  const bound = await f.call(`${JOB}/talbank`, { method: 'POST', body: result, headers: f.worker });
  assert.equal(bound.status, 200, JSON.stringify(bound.body));
  assert.deepEqual([bound.body.done, bound.body.clips, bound.body.frames], [true, 3, 120]);
  assert.equal(f.saves.length, 1); assert.equal(f.saves[0].actor, 'Personal');
  const saved = f.project().dealers.find(row => row.id === DEALER).movingSpeech;
  assert.deepEqual({ ...saved, builtAtMs: 0 }, { schemaVersion: 1, record: result.record, bankHash: result.bankHash, sourceSetSha256: result.sourceSetSha256, enabled: true, jobId: JOB, builtAtMs: 0 });
  assert.equal((await f.call(`${JOB}/talbank`, { method: 'POST', body: result, headers: f.worker })).status, 200);
  assert.equal(f.saves.length, 1, 'a repeated call writes nothing');
  assert.equal((await f.call(`talbank/${DEALER}`)).body.state, 'klar');
});

test('a forged or changed bank, or one from other clips, is refused and the dealer stays unchanged', async () => {
  for (const change of [
    (f, result) => ({ ...result, bankHash: 'e'.repeat(64) }),
    (f, result) => { f.objects.set(result.record.pathname, Buffer.from('{}')); return result; },
    (f, result) => ({ ...result, record: { ...result.record, pathname: result.record.pathname.replace(`/${DEALER}/`, '/astrid/') } }),
    (f, result) => { for (const key of f.objects.keys()) if (key.endsWith('.bin')) f.objects.set(key, Buffer.from('other bytes')); return result; },
    f => bankIn(f.objects, [VILA, GIV1]),
  ]) {
    const f = fixture();
    const body = change(f, bankIn(f.objects));
    const answer = await f.call(`${JOB}/talbank`, { method: 'POST', body, headers: f.worker });
    assert.equal(answer.status, 422, JSON.stringify(answer.body));
    assert.match(answer.body.error, /^talbank_bank_/);
    assert.equal(f.saves.length, 0);
    assert.equal(Object.hasOwn(f.project().dealers.find(row => row.id === DEALER), 'movingSpeech'), false);
  }
});

// 11 Nov 2026: a saved bank turns moving speech on by itself for a dealer with a GPU-plats (dealers/rorligt-tal.mjs): the
// speech profile at once, Sparläge once the game has loaded the bank. A dealer without one is not touched.
test('a saved bank turns the speech profile on for a dealer with a GPU-plats, and touches nothing for a dealer without one', async () => {
  const VOICE = { provider: 'elevenlabs', voiceId: 'LinneaVoice0000000001', modelId: 'eleven_multilingual_v2' }, asked = [];
  const drift = { async status(dealerId) { asked.push(dealerId); return { revision: 0, desired: { mode: 'off' }, profiles: [{ id: 'p-linnea', label: 'Linnea' }], capabilities: { allowedModes: ['off'] } }; },
    async command() { assert.fail('Sparläge waits until the game has loaded the bank'); } };
  const gpu = { CROUPIER_STUDIO_MOVING_DRIFT_API: '1', CROUPIER_STUDIO_MOVING_DRIFT_PROFILES: JSON.stringify([{ id: 'p-linnea', label: 'Linnea', dealerId: DEALER, endpointId: 'endpoint-1', releaseDigest: 'e'.repeat(64), bankHash: 'document' }]) };
  const f = fixture({ env: gpu, drift, voice: VOICE });
  const bound = await f.call(`${JOB}/talbank`, { method: 'POST', body: bankIn(f.objects), headers: f.worker });
  assert.equal(bound.status, 200, JSON.stringify(bound.body));
  assert.deepEqual([f.saves.length, f.saves[1].actor, asked], [2, 'Personal', [DEALER, DEALER]], 'the bank, then the speech profile');
  assert.deepEqual(f.project().dealers.find(row => row.id === DEALER).speechProfile,
    { schemaVersion: 2, state: 'enabled', voice: VOICE, reference: { kind: 'motion-video', videoId: VILA, sha256: records[0].sha256, offsetMs: 0 } });
  // The drift cannot be read: the bank is saved and nothing else (the card takes the step again).
  const failing = fixture({ env: gpu, drift: { status: async () => { throw new Error('drift down'); }, command: async () => {} }, voice: VOICE });
  assert.equal((await failing.call(`${JOB}/talbank`, { method: 'POST', body: bankIn(failing.objects), headers: failing.worker })).status, 200);
  assert.equal(failing.saves.length, 1);
  asked.length = 0;
  const plain = fixture({ drift, voice: VOICE });
  assert.equal((await plain.call(`${JOB}/talbank`, { method: 'POST', body: bankIn(plain.objects), headers: plain.worker })).status, 200);
  assert.deepEqual([plain.saves.length, asked, plain.project().dealers.find(row => row.id === DEALER).speechProfile.state], [1, [], 'preparation']);
});

// 11 Nov 2026, Pamela (Dealer V2.0): a dealer who only speaks over her rest (recorded lines, moving speech Av) and has no
// deal clips. The bank of the rest alone is an explicit choice (klipp 'vila'); the default still asks for deal clips.
test('klipp vila plans the rest alone: no deal clips or shoe needed, the rest still required, the default unchanged', () => {
  const rest = talbankPlan({ project: projectWithIdle(), inventory: inventoryOf(records.slice(0, 1)), dealerId: DEALER, klipp: 'vila' });
  assert.equal(rest.ok, true);
  assert.deepEqual([rest.clips.map(clip => [clip.videoId, clip.role]), rest.rest], [[[VILA, 'vila']], { videoId: VILA, frame: 0 }]);
  // With deal clips and saved shoe transitions published, the choice still takes the rest alone.
  const rows = [...records, shoeMedia(TO, 'to-shoe'), shoeMedia(FROM, 'from-shoe')];
  assert.deepEqual(talbankPlan({ project: projectWithShoe(), inventory: inventoryOf(rows), dealerId: DEALER, klipp: 'vila' }).clips.map(clip => clip.videoId), [VILA]);
  // Without a usable rest nothing is planned; recorded speech as the rest is no source either.
  assert.equal(talbankPlan({ project: addDealer(createSeedProject(), DEALER, 'Linnea'), inventory: inventoryOf(records), dealerId: DEALER, klipp: 'vila' }).problem, 'vila');
  const speech = structuredClone(records); speech[0].classification.recordedSpeech = { schemaVersion: 1 };
  assert.equal(talbankPlan({ project: projectWithIdle(), inventory: inventoryOf(speech), dealerId: DEALER, klipp: 'vila' }).problem, 'vila');
  // The default (and 'alla') still refuses a dealer without deal clips; an unknown choice is refused in words.
  assert.equal(talbankPlan({ project: projectWithIdle(), inventory: inventoryOf(records.slice(0, 1)), dealerId: DEALER }).problem, 'giv');
  assert.equal(talbankPlan({ project: projectWithIdle(), inventory: inventoryOf(records.slice(0, 1)), dealerId: DEALER, klipp: 'alla' }).problem, 'giv');
  const unknown = talbankPlan({ project: projectWithIdle(), inventory: inventoryOf(records), dealerId: DEALER, klipp: 'giv' });
  assert.deepEqual([unknown.ok, unknown.problem, unknown.text], [false, 'klipp', 'Välj om talbanken ska byggas av alla klipp eller bara vilan.']);
});

test('a job queued with the rest alone gets the rest alone, its bank of the rest is saved, and the card does not ask for deal clips', async () => {
  const payload = { dealerId: DEALER, clips: [VILA], rest: { videoId: VILA, frame: 0 }, endpointId: null };
  const f = fixture({ env: GPU, rows: records.slice(0, 1), job: { payload } });
  // The worker's brief: exactly the clip that was queued, with the dealer's place as it is now.
  const brief = await f.call(`${JOB}/talbank`, { headers: f.worker });
  assert.equal(brief.status, 200, JSON.stringify(brief.body));
  assert.deepEqual([brief.body.sources.map(row => row.videoId), brief.body.rest, brief.body.endpointId], [[VILA], { videoId: VILA, frame: 0 }, OWN]);
  // Before the bank: the card says what Bygg talbank (the default) lacks.
  assert.deepEqual((await f.call(`talbank/${DEALER}`)).body.plan, { ok: false, text: 'Dealern saknar publicerade givklipp. Lägg till givklippen först.' });
  // A bank of other clips than the queued one is refused; the bank of the rest alone is checked and saved.
  const other = fixture({ env: GPU, rows: records.slice(0, 1), job: { payload } });
  const wrong = await other.call(`${JOB}/talbank`, { method: 'POST', body: bankIn(other.objects), headers: other.worker });
  assert.deepEqual([wrong.status, wrong.body.error, other.saves.length], [422, 'talbank_bank_sources_mismatch', 0]);
  const bound = await f.call(`${JOB}/talbank`, { method: 'POST', body: bankIn(f.objects, [VILA]), headers: f.worker });
  assert.equal(bound.status, 200, JSON.stringify(bound.body));
  assert.deepEqual([bound.body.done, bound.body.clips, f.saves.length], [true, 1, 1]);
  assert.equal(f.project().dealers.find(row => row.id === DEALER).movingSpeech.jobId, JOB);
  // The saved bank of the rest is her choice: the card shows it and no longer warns about deal clips she is not to have.
  const status = (await f.call(`talbank/${DEALER}`)).body;
  assert.deepEqual([status.state, status.bank.clips, status.plan], ['klar', 1, { ok: false, text: '' }]);
  // The job contract takes a bank of one clip as it is.
  assert.deepEqual(validateStudioJobRequest({ kind: 'talbank', payload }).payload, { ...payload, clips: [VILA] });
});
