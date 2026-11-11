// Rörligt tal på och av (apps/admin/lib/dealers/rorligt-tal.mjs genom tal-route.mjs och studio-jobs-api.mjs): läget för
// kortet Tal, Slå på, Stäng av och det automatiska steget, med Admins riktiga taldrift (moving-drift-admin.mjs och
// motorns driftkontroll) över en driftrad i minnet. Projektet, mediekatalogen och jobbkön är i minnet. Inget nät.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createStudioJobsApi } from '../../lib/studio-jobs-api.mjs';
import { createTalRoutes } from '../../lib/tal-route.mjs';
import { MOVING_WORKER_RELEASE, createMovingDriftAdminApi } from '../../lib/moving-drift-admin.mjs';
import { movingDriftControl } from '../../lib/studio-native-runtime.mjs';
import { RORLIGT_PROBLEMS, rorligReferens, rorligtLage } from '../../lib/dealers/rorligt-tal.mjs';
import { createMovingDriftController } from '../../../../services/game/speech/moving/moving-drift-controller.mjs';
import { movingDriftConfiguration, movingDriftConfigurationWithBank, movingDriftDealerProfile } from '../../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import { movingSpeechProfiles } from '../../../../packages/presentation/server/moving-speech-endpoints.mjs';
import { addDealer, createSeedProject, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';

const sha = text => createHash('sha256').update(text).digest('hex');
const origin = 'https://studio.example.invalid', scope = { environment: 'rorligt-test', workspaceId: 'isolated' };
const config = { scope, apiBase: '/admin-app/api/admin', authBase: '/admin-app/api/auth', allowedOrigins: ['https://public.example.invalid', origin], publicHosts: ['public.example.invalid', 'studio.example.invalid'] };
const DEALER = 'linnea', BANK_JOB = '6f1c2b3a-4d5e-4f60-8a71-000000000b01', NEW_BANK_JOB = '6f1c2b3a-4d5e-4f60-8a71-000000000b02';
const VILA = '00000000-0000-4000-8000-000000000001', GIV = '00000000-0000-4000-8000-000000000002', NY_VILA = '00000000-0000-4000-8000-000000000003';
const VOICE = { provider: 'elevenlabs', voiceId: 'LinneaVoice0000000001', modelId: 'eleven_multilingual_v2' };
const green = { mode: 'green-screen', threshold: .23, softness: .15, despill: 0 };
const video = (id, eventId, kind, compositing = green) => ({ id, dealer: DEALER, sha256: sha(`clip-${id}`), bytes: 900, contentType: 'video/mp4', storage: 'private-blob',
  available: true, integrity: 'verified', revision: 'm1', classification: { dealerId: DEALER, eventId, kind, role: 'standard', situation: '', label: eventId, notes: '', playback: 'once', compositing } });
const bankOf = (jobId = BANK_JOB, bankHash = 'a'.repeat(64)) => ({ schemaVersion: 1, bankHash, sourceSetSha256: 'b'.repeat(64), enabled: true, jobId, builtAtMs: 1,
  record: { provider: 'vercel-blob', pathname: `croupier/media/dealers/${DEALER}/runtime/moving-bank/11111111-1111-4111-8111-111111111111/${'c'.repeat(64)}.json`, contentType: 'application/json', size: 900, sha256: 'c'.repeat(64) } });
// Dealerns GPU-plats: en driftprofil vars talbank kommer ur projektet.
const gpuEnv = dealers => ({ CROUPIER_STUDIO_MOVING_DRIFT_API: '1', CROUPIER_STUDIO_MOVING_DRIFT_PROFILES: JSON.stringify(dealers.map((dealerId, n) => ({
  id: `p-${dealerId}`, label: dealerId, dealerId, endpointId: `endpointenv0${n + 1}`, releaseDigest: 'e'.repeat(64), bankHash: 'document' }))) });
const session = { origin, 'sec-fetch-site': 'same-origin' };

// envDealers: the dealers with a profile in the variable; place: an endpoint in Linnea's row (dealers[].movingEndpoint).
function fixture({ gpu = true, bank = true, voice = VOICE, restCompositing = green, profile = null, envDealers = [DEALER], place = null } = {}) {
  let project = addDealer(createSeedProject(), DEALER, 'Linnea');
  const idle = project.lines.find(row => row.dealerId === DEALER && row.eventId === 'idle.ready');
  idle.variants.find(row => row.id === idle.baselineVariantId).videoGenerationId = VILA;
  project.dealers = project.dealers.map(row => (row.id === DEALER ? { ...row, ...(voice || profile ? { speechProfile: profile ?? { schemaVersion: 2, state: 'preparation', voice, reference: null } } : {}),
    ...(bank ? { movingSpeech: bankOf() } : {}) } : row));
  if (place) project.dealers.find(dealer => dealer.id === DEALER).movingEndpoint = { schemaVersion: 1, endpointId: place, templateId: null, jobId: null, createdAtMs: 1 };
  project = validateProject(project);
  const videos = [video(VILA, 'idle.ready', 'idle', restCompositing), video(GIV, 'deal.dealer', 'action'), video(NY_VILA, 'idle.ready', 'idle')];
  const env = gpu ? gpuEnv(envDealers) : {};
  const bankJobs = new Map([[BANK_JOB, { clips: [GIV, VILA].sort(), rest: { videoId: VILA, frame: 0 } }]]);
  const saves = [];
  const jobs = {
    async ready() { return true; },
    async get(id) { return bankJobs.has(id) ? { id, kind: 'talbank', status: 'succeeded', payload: { dealerId: DEALER, endpointId: null, ...structuredClone(bankJobs.get(id)) } } : null; },
  };
  // Driften som i Admin: en rad per dealer (i minnet), motorns kontroll och Admins dokumentplats.
  const rows = new Map(), controllers = new Map(), catalogues = new Map();
  let now = 1792404000000, locked = 0;
  const drift = createMovingDriftAdminApi({ scope, env, readProject: async () => ({ value: project }),
    storeFactory: ({ dealerId }) => ({ async transact(work) { const next = work(structuredClone(rows.get(dealerId) ?? null), now); rows.set(dealerId, structuredClone(next.state)); return next.value; } }),
    controllerFactory: options => { const controller = createMovingDriftController(options); controllers.set(options.profiles[0].dealerId, controller); catalogues.set(options.profiles[0].dealerId, options.profiles); return controller; } });
  const movingDrift = movingDriftControl({ drift, scope, mutationTransaction: work => { locked++; return work(); } });
  const runtime = {
    loadProject: async () => structuredClone(project),
    inventory: async () => ({ videos: structuredClone(videos) }),
    async saveProject(next, { expectedRevision, actor }) { assert.equal(expectedRevision, project.revision); saves.push({ next, actor }); project = validateProject({ ...next, revision: `${next.revision}-x` }); return project; },
    movingDrift,
  };
  let role = 'admin', sessionScope = scope;
  const api = createStudioJobsApi({ authorize: async () => ({ user: 'Personal', role, scope: sessionScope }), config, store: jobs, blob: { get: async () => null }, env, tal: runtime });
  const call = async (path, { method = 'GET', body, headers = {} } = {}) => {
    const response = await api.handle(new Request(`${origin}/admin-app/api/jobs/${path}`, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  return {
    env, rows, saves, jobs, runtime,
    project: () => project,
    catalogue: dealerId => catalogues.get(dealerId) ?? null,
    read: () => call(`tal/${DEALER}`),
    set: (rorligt, headers = session) => call(`tal/${DEALER}`, { method: 'POST', body: { rorligt }, headers }),
    call,
    dealer: () => project.dealers.find(row => row.id === DEALER),
    driftRow: () => rows.get(DEALER) ?? null,
    get locked() { return locked; },
    as(nextRole, nextScope = scope) { role = nextRole; sessionScope = nextScope; },
    // Som motorns exekverare när den läst in talbanken: ett lån och en färsk observation med samma katalog.
    async connect() {
      const [{ id: profileId }] = (await movingDrift.status(DEALER)).profiles;
      const controller = controllers.get(DEALER), claim = await controller.claimExecution({ holderId: 'engine-1', profileId });
      await controller.observe({ execution: { holderId: 'engine-1', fence: claim.fence }, revision: claim.revision, operationId: claim.operationId,
        observedAtMs: now, busyJobs: 0, queuedJobs: 0, workers: [], observedProfileIds: [profileId] });
    },
    // Platsen flyttas in i dealerns rad med samma endpoint (som Maud och Vera 11 november): profilen heter då som dealern.
    moveIntoRow(endpointId) {
      project = validateProject({ ...project, dealers: project.dealers.map(row => (row.id === DEALER ? { ...row, movingEndpoint: { schemaVersion: 1, endpointId, templateId: null, jobId: null, createdAtMs: 2 } } : row)) });
    },
    // En ny talbank sparas för dealern (talbank-route.mjs gör det): nya klipp, ny vila, ny hash.
    newBank() {
      bankJobs.set(NEW_BANK_JOB, { clips: [GIV, NY_VILA].sort(), rest: { videoId: NY_VILA, frame: 0 } });
      project = validateProject({ ...project, dealers: project.dealers.map(row => (row.id === DEALER ? { ...row, movingSpeech: bankOf(NEW_BANK_JOB, 'd'.repeat(64)) } : row)) });
    },
  };
}
const state = (lage, extra = {}) => ({ rorligt: { lage, hinder: '', laddas: false, ...extra } });

test('a dealer without a GPU-plats is never touched; with one it waits for its talbank', async () => {
  const none = fixture({ gpu: false });
  assert.deepEqual((await none.read()).body, state('ingen-plats'));
  assert.deepEqual(await none.set('pa'), { status: 422, body: { error: 'studio_tal_plats', text: 'Dealern har ingen GPU-plats än.' } });
  for (const wanted of ['auto', 'av']) assert.deepEqual(await none.set(wanted), { status: 200, body: state('ingen-plats') });
  assert.deepEqual([none.saves.length, none.rows.size], [0, 0], 'no save and no drift row');
  const waiting = fixture({ bank: false });
  assert.deepEqual((await waiting.read()).body, state('vantar-talbank'));
  assert.deepEqual((await waiting.set('pa')).body, { error: 'studio_tal_talbank', text: RORLIGT_PROBLEMS.talbank });
  assert.deepEqual([(await waiting.set('auto')).body, waiting.saves.length, waiting.rows.size], [state('vantar-talbank'), 0, 0]);
});

test('the automatic step: the speech profile at once, Sparläge when the game has loaded the bank, and then nothing more', async () => {
  const f = fixture();
  assert.deepEqual((await f.read()).body, state('slas-pa', { laddas: true }));
  assert.equal(f.saves.length, 0, 'reading writes nothing');
  assert.deepEqual((await f.set('auto')).body, state('slas-pa', { laddas: true }));
  assert.equal(f.saves.length, 1); assert.equal(f.saves[0].actor, 'Personal');
  assert.deepEqual(f.dealer().speechProfile, { schemaVersion: 2, state: 'enabled', voice: VOICE, reference: { kind: 'motion-video', videoId: VILA, sha256: sha(`clip-${VILA}`), offsetMs: 0 } });
  assert.equal(f.driftRow().revision, 0, 'Sparläge waits for the game');
  assert.deepEqual([(await f.set('auto')).body, f.saves.length], [state('slas-pa', { laddas: true }), 1], 'again: nothing new');
  await f.connect();
  assert.deepEqual((await f.read()).body, state('slas-pa'));
  assert.deepEqual((await f.set('auto')).body, state('pa'));
  assert.deepEqual([f.driftRow().revision, f.driftRow().desired.mode, f.driftRow().desired.profileId, f.locked], [1, 'saving', `p-${DEALER}`, 1], 'one command under the product lock');
  for (const wanted of ['auto', 'pa']) assert.deepEqual((await f.set(wanted)).body, state('pa'));
  assert.deepEqual([f.driftRow().revision, f.saves.length, f.locked], [1, 1, 1], 'idempotent');
});

test('Stäng av is kept: the automatic step never turns the dealer on again, only Slå på does', async () => {
  const f = fixture();
  await f.connect();
  assert.deepEqual((await f.set('auto')).body, state('pa'));
  assert.deepEqual((await f.set('av')).body, state('av'));
  assert.deepEqual([f.driftRow().revision, f.driftRow().desired.mode, f.dealer().speechProfile.state], [2, 'off', 'enabled'], 'the profile stays');
  assert.deepEqual((await f.set('auto')).body, state('av'));
  // A new bank for a dealer someone switched off: still off.
  const routes = createTalRoutes({ jobs: f.jobs, runtime: f.runtime, env: f.env });
  assert.deepEqual(await routes.afterBank(DEALER, { actor: 'Personal' }), state('av').rorligt);
  assert.deepEqual((await f.set('av')).body, state('av'));
  assert.deepEqual([f.driftRow().revision, f.saves.length], [2, 1], 'nothing written by auto or a second Stäng av');
  assert.deepEqual((await f.set('pa')).body, state('pa'));
  assert.deepEqual([f.driftRow().revision, f.driftRow().desired.mode], [3, 'saving']);
  // Stäng av before it was ever on also counts: the automatic step leaves it.
  const early = fixture();
  assert.deepEqual((await early.set('av')).body, state('av'));
  assert.deepEqual([early.driftRow().revision, (await early.set('auto')).body, early.saves.length], [1, state('av'), 0]);
});

test('Slå på says what stands in the way and changes nothing while the game has not loaded the bank', async () => {
  const mute = fixture({ voice: null });
  assert.deepEqual((await mute.read()).body, state('av', { hinder: 'Spara dealerns röst först.' }));
  assert.deepEqual((await mute.set('pa')).body, { error: 'studio_tal_rost', text: 'Spara dealerns röst först.' });
  assert.deepEqual([(await mute.set('auto')).body.rorligt.lage, mute.saves.length, mute.driftRow()?.revision ?? 0], ['av', 0, 0]);
  const opaque = fixture({ restCompositing: { mode: 'opaque' } });
  assert.deepEqual((await opaque.read()).body, state('av', { hinder: RORLIGT_PROBLEMS.vila }));
  assert.equal((await opaque.set('pa')).status, 422);
  assert.equal(opaque.saves.length, 0);
  // Switched off, then the game has not loaded the bank: Slå på refuses in words and writes nothing.
  const off = fixture();
  await off.set('av');
  assert.deepEqual(await off.set('pa'), { status: 409, body: { error: 'studio_tal_laddas', text: 'Talbanken laddas fortfarande. Försök igen om en minut.' } });
  assert.deepEqual([off.saves.length, off.driftRow().revision], [0, 1]);
});

test('a dealer who already speaks keeps speaking when a new talbank moves the rest clip', async () => {
  const f = fixture();
  await f.connect();
  await f.set('pa');
  f.newBank();
  assert.equal((await f.read()).body.rorligt.lage, 'av', 'the old reference is not in the new bank');
  const routes = createTalRoutes({ jobs: f.jobs, runtime: f.runtime, env: f.env });
  assert.deepEqual(await routes.afterBank(DEALER, { actor: 'Talbanken' }), state('pa').rorligt);
  assert.deepEqual([f.dealer().speechProfile.reference.videoId, f.saves.at(-1).actor, f.driftRow().revision], [NY_VILA, 'Talbanken', 1], 'the drift is not touched');
  // Without a GPU-plats the step after a bank does nothing at all.
  const none = fixture({ gpu: false });
  assert.equal(await createTalRoutes({ jobs: none.jobs, runtime: none.runtime, env: none.env }).afterBank(DEALER, { actor: 'Personal' }), null);
  assert.equal(none.saves.length, 0);
});

// 11 Nov 2026: a dealer whose GPU-plats stands only in its row (dealers[].movingEndpoint), beside Maud and Vera in the variable.
// The card sees the place, the step after a bank turns the speech profile on, and Sparläge is set on the row's profile with the
// catalogue the engine builds for it (speech-startup.mjs), so the engine's lease connects it.
test('a dealer with a GPU-plats only in its row: the speech profile, Sparläge on the row\'s profile, Stäng av and Slå på', async () => {
  const f = fixture({ envDealers: ['maud', 'vera-v1'], place: 'endpointlinnea1' });
  assert.deepEqual((await f.read()).body, state('slas-pa', { laddas: true }));
  const routes = createTalRoutes({ jobs: f.jobs, runtime: f.runtime, env: f.env });
  assert.deepEqual(await routes.afterBank(DEALER, { actor: 'Talbanken' }), state('slas-pa', { laddas: true }).rorligt, 'the step after a bank runs');
  assert.deepEqual([f.saves.length, f.saves[0].actor, f.dealer().speechProfile.state], [1, 'Talbanken', 'enabled']);
  assert.deepEqual(f.dealer().movingEndpoint.endpointId, 'endpointlinnea1', 'the row is kept by the save');
  const engine = movingDriftDealerProfile(movingDriftConfigurationWithBank(movingSpeechProfiles({ configuration: movingDriftConfiguration(f.env), project: f.project(),
    releaseDigest: MOVING_WORKER_RELEASE }).configuration, DEALER, 'a'.repeat(64)), DEALER);
  assert.deepEqual(f.catalogue(DEALER), [engine]);
  assert.deepEqual(engine, { id: DEALER, label: DEALER, dealerId: DEALER, endpointId: 'endpointlinnea1', releaseDigest: MOVING_WORKER_RELEASE, bankHash: 'a'.repeat(64) });
  await f.connect();
  assert.deepEqual((await f.set('auto')).body, state('pa'));
  assert.deepEqual([f.driftRow().revision, f.driftRow().desired.mode, f.driftRow().desired.profileId], [1, 'saving', DEALER]);
  assert.deepEqual((await f.set('av')).body, state('av'));
  assert.deepEqual((await f.set('auto')).body, state('av'), 'the rule about Av holds for a row too');
  assert.deepEqual((await f.set('pa')).body, state('pa'));
  assert.deepEqual([f.driftRow().revision, f.driftRow().desired.mode], [3, 'saving']);
  // An empty variable: the row alone is the place.
  const alone = fixture({ envDealers: [], place: 'endpointlinnea1' });
  assert.deepEqual((await alone.read()).body, state('slas-pa', { laddas: true }));
  // Without the drift API the row is not read (as the engine): no GPU-plats, nothing is touched.
  const off = fixture({ gpu: false, place: 'endpointlinnea1' });
  assert.deepEqual([(await off.read()).body, await createTalRoutes({ jobs: off.jobs, runtime: off.runtime, env: off.env }).afterBank(DEALER, { actor: 'Personal' }), off.saves.length],
    [state('ingen-plats'), null, 0]);
  // Maud and Vera in the variable, no row for Linnea: she has no GPU-plats.
  assert.deepEqual((await fixture({ envDealers: ['maud', 'vera-v1'] }).read()).body, state('ingen-plats'));
});

test('only an admin of the scope, from the same site, reads or switches; an unknown dealer or value is refused in words', async () => {
  const f = fixture();
  assert.equal((await f.set('pa', { origin: 'https://evil.invalid', 'sec-fetch-site': 'cross-site' })).status, 403);
  f.as('player');
  assert.deepEqual([(await f.read()).status, (await f.set('pa')).status], [403, 403]);
  f.as('admin', { environment: 'other', workspaceId: 'isolated' });
  assert.deepEqual([(await f.read()).status, (await f.set('pa')).status], [403, 403]);
  f.as('superadmin');
  assert.equal((await f.read()).status, 200);
  assert.deepEqual((await f.call('tal/nobody')).body, { error: 'studio_tal_dealer', text: 'Dealern finns inte i Admin.' });
  assert.deepEqual((await f.set('ja')).body, { error: 'studio_tal_val', text: 'Välj på eller av.' });
  assert.deepEqual([f.saves.length, f.driftRow()?.revision ?? 0], [0, 0]);
});

test('the state and the reference by rule', () => {
  const drift = (revision, mode = 'off') => ({ revision, desired: { mode } });
  assert.equal(rorligtLage({ plats: false, tjanas: true, drift: drift(0) }), 'ingen-plats');
  assert.equal(rorligtLage({ plats: true, tjanas: false }), 'vantar-talbank');
  assert.equal(rorligtLage({ plats: true, tjanas: true, drift: null }), 'okant');
  assert.equal(rorligtLage({ plats: true, tjanas: true, drift: drift(4, 'saving'), profilPa: true }), 'pa');
  assert.equal(rorligtLage({ plats: true, tjanas: true, drift: drift(4, 'warm'), profilPa: true }), 'pa');
  assert.equal(rorligtLage({ plats: true, tjanas: true, drift: drift(0), profilPa: true }), 'slas-pa');
  assert.equal(rorligtLage({ plats: true, tjanas: true, drift: drift(0), problem: 'rost' }), 'av');
  assert.equal(rorligtLage({ plats: true, tjanas: true, drift: drift(3) }), 'av', 'switched off by someone');
  assert.equal(rorligtLage({ plats: true, tjanas: true, drift: drift(3, 'saving') }), 'av', 'the profile is not on');
  // 11 Nov 2026 (Vera): on, but for a profile that is no longer the dealer's. Never På; nobody switched it off, so it is
  // turned on again with the current profile (Slås på …), unless something stands in the way.
  const renamed = { revision: 4, desired: { mode: 'saving', profileId: 'vera' }, profiles: [{ id: 'vera-v1', label: 'vera-v1' }] };
  assert.equal(rorligtLage({ plats: true, tjanas: true, drift: renamed, profilPa: true }), 'slas-pa');
  assert.equal(rorligtLage({ plats: true, tjanas: true, drift: renamed, profilPa: true, problem: 'rost' }), 'av');
  assert.equal(rorligtLage({ plats: true, tjanas: true, drift: { ...renamed, desired: { mode: 'saving', profileId: 'vera-v1' } }, profilPa: true }), 'pa');
  assert.equal(rorligtLage({ plats: true, tjanas: true, drift: { ...renamed, desired: { mode: 'off', profileId: 'vera' } }, profilPa: true }), 'av', 'Av stays Av');
  // The current reference stays when it is in the bank; otherwise the bank's rest clip; without the job, the dealer's rest now.
  const project = { dealers: [{ id: DEALER, speechProfile: { reference: { kind: 'motion-video', videoId: GIV, sha256: sha(`clip-${GIV}`), offsetMs: 40 } } }] };
  const inventory = { videos: [video(VILA, 'idle.ready', 'idle'), video(GIV, 'deal.dealer', 'action'), video(NY_VILA, 'idle.ready', 'idle')] };
  assert.deepEqual(rorligReferens({ project, inventory, dealerId: DEALER, sources: { clips: [GIV, VILA], rest: { videoId: VILA, frame: 0 } } }).same, true);
  assert.deepEqual(rorligReferens({ project, inventory, dealerId: DEALER, sources: { clips: [VILA, NY_VILA], rest: { videoId: NY_VILA, frame: 24 } } }),
    { reference: { kind: 'motion-video', videoId: NY_VILA, sha256: sha(`clip-${NY_VILA}`), offsetMs: 1000 }, same: false });
  inventory.videos[2].classification.compositing = { mode: 'alpha' };
  assert.deepEqual(rorligReferens({ project, inventory, dealerId: DEALER, sources: { clips: [VILA, NY_VILA], rest: { videoId: NY_VILA, frame: 0 } } }), { problem: 'vila' });
  assert.deepEqual(rorligReferens({ project: { dealers: [{ id: DEALER }] }, inventory, dealerId: DEALER }), { problem: 'vila' }, 'no published rest clip');
});

// 11 Nov 2026, production: Vera's place moved from the variable into her row, and her profile's name changed with it. The drift
// still said Sparläge for the old profile, the engine refused every attempt (drift_profile_unavailable), and the card said På.
test('Sparläge for a profile that is no longer the dealer\'s is never På: Slå på and the automatic step write it again for the current one', async () => {
  const f = fixture({ envDealers: [DEALER] });
  await f.connect();
  assert.deepEqual((await f.set('auto')).body, state('pa'));
  assert.deepEqual([f.driftRow().desired.mode, f.driftRow().desired.profileId], ['saving', `p-${DEALER}`]);
  // The same endpoint moves into her row: the profile is now named after the dealer, the drift row still names the old one.
  f.moveIntoRow('endpointenv01');
  assert.deepEqual((await f.read()).body, state('slas-pa', { laddas: true }), 'not På, and the engine has not loaded the new lane yet');
  assert.deepEqual((await f.set('pa')).status, 409, 'Slå på waits for the game, as after a new bank');
  await f.connect();
  assert.deepEqual((await f.read()).body, state('slas-pa'));
  const before = f.driftRow().revision;
  assert.deepEqual((await f.set('pa')).body, state('pa'));
  assert.deepEqual([f.driftRow().revision, f.driftRow().desired.mode, f.driftRow().desired.profileId], [before + 1, 'saving', DEALER], 'written again for the current profile');
  assert.deepEqual((await f.set('pa')).body, state('pa'));
  assert.equal(f.driftRow().revision, before + 1, 'then nothing more');
  // The automatic step does the same when nobody switched her off (the card asks while the state is Slås på …).
  const g = fixture({ envDealers: [DEALER] });
  await g.connect();
  await g.set('auto');
  g.moveIntoRow('endpointenv01');
  await g.connect();
  assert.deepEqual((await g.set('auto')).body, state('pa'));
  assert.equal(g.driftRow().desired.profileId, DEALER);
});
