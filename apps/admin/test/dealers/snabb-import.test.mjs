import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createPglitePool } from '../../../../test/fixtures/pglite-pool.mjs';
import { planStudioMigrations, applyStudioMigrations } from '../../../../ops/neon-studio/migrations.mjs';
import { createStudioRepository } from '../../../../packages/studio-registry/server/document-repository.mjs';
import * as documentContract from '../../../../packages/studio-registry/server/document-contract.mjs';
import { studioJobBlobKey } from '../../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { createEmptyProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { INHERITED_FILM_BANK_ID, STANDARD_FILM_BANK_ID, registeredFilmedProfileById } from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import { inheritsStandardLandings } from '../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import { filmedTakePlacement } from '../../../../packages/presentation/contracts/filmed-bank-bindings.mjs';
import { bindSpeechSlotStandard, speechSlotEventId, speechSlotStandard } from '../../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { recordedSpeechIdentity } from '../../../../packages/presentation/contracts/recorded-speech.mjs';
import { mediaTimingSpeechIdentity } from '../../../../packages/presentation/contracts/media-timing.mjs';
import { NATIVE_ROOM_SPEECH_SLOTS } from '../../../../packages/presentation/contracts/native-room-game-budget.mjs';
import { ownDealerIdle } from '../../../../packages/presentation/runtime/registered-idle.mjs';
import { DEFAULT_DEALER_COMPOSITING } from '../../../../packages/presentation/contracts/dealer-compositing.mjs';
import { clipFitEligible, clipsNeedingFit } from '../../../../packages/presentation/contracts/clip-fit-status.mjs';
import { presentationCapabilitiesForVersion } from '../../../../packages/presentation/capability-contract.mjs';
import { createSavedGamePolicy } from '../../../../packages/presentation/server/saved-game-policy.mjs';
import { createStudioProjectBindings } from '../../../../packages/presentation/server/studio-project-bindings.mjs';
import { wrapNativePresentationRepository } from '../../lib/presentation-runtime-readiness.mjs';
import { createNativePresentationMutationTransaction } from '../../lib/studio-native-runtime.mjs';
import { createSnabbImport, planSnabbImport, recordedSpeechStandard, recordedSpeechTake, snabbMediaId, SnabbImportError } from '../../lib/dealers/snabb-import.mjs';
import { SNABB_LOBBY_SCHEMA, SNABB_PASSNING_SCHEMA, snabbLobbyArtifact, snabbLobbyMedia, snabbPassningFits, snabbPassningTargets } from '../../lib/dealers/snabb-import-plan.mjs';
import { syntheticSnabbDelivery } from '../../../../test/fixtures/snabb-delivery.mjs';

// Snabbimporten (dealerns del av robot-import.mjs) på riktig PostgreSQL-SQL (PGlite med Studios migreringar) och
// Admins egna serverfunktioner. Syntetisk leverans med små byte-klipp; ingen Neon, ingen Blob, inget nätverk.
const scope = { environment: 'snabb-import-test', workspaceId: 'isolated' };
const JOB = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const DEALER = Object.freeze({ id: 'snabbtest', label: 'Snabbtest' });
const standard = registeredFilmedProfileById(STANDARD_FILM_BANK_ID);
const hash = value => createHash('sha256').update(value).digest('hex');
const mp4 = rel => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.from(`syntetiskt klipp ${rel}`)]);

/** En leverans som workerns leverans.mjs skriver den: klippkarta, vila, profil, manifest och varje klipp per rel. */
const syntheticDelivery = () => syntheticSnabbDelivery(DEALER);
const planInput = d => ({ dealer: DEALER, leverans: d.leverans, klippkarta: d.klippkarta, vila: d.vila, filmedProfile: d.filmedProfile, dealerManifest: d.dealerManifest });
/** En passning som workern mäter den (lib/passning.mjs): grundloopen identitet, övriga flyttade; UNMEASURED gick inte att mäta. */
const fitOf = (s, tx, ty, plane = standard.plane) => ({ schemaVersion: 1, plane: { ...plane }, lead: 0, cuts: [], fits: [[s, tx, ty]] });
const UNMEASURED = 'clip:snabb_1_base.mp4';
function withPassning(d, { skip = [UNMEASURED], change = row => row } = {}) {
  const plan = planSnabbImport(planInput(d)), { base, targets } = snabbPassningTargets(plan);
  d.passning = { schema: SNABB_PASSNING_SCHEMA, namn: DEALER.id, bas: { key: base, sha256: plan.items.find(item => item.key === base).sha256 },
    klipp: targets.filter(row => !skip.includes(row.key)).map((row, i) => change({ key: row.key, sha256: row.sha256, sourceFit: row.isReference ? fitOf(1, 0, 0) : fitOf(1.05, 10 + i, -20) })),
    omatta: skip.map(key => ({ key, code: 'clip_fit_reference_unmeasurable' })), varningar: [] };
  d.leverans.json.push({ rel: 'passning.json', artifact: 'passning.json' });
  return d;
}
/** Workerns lobbymedia (kinds/snabb.mjs): lobbybild och lobbyloop ur leveransens grundloop, med lobbymedia.json. */
// Lobbybildens bytes per typ: JPEG före #1111, PNG med alfa efter (härledningens files.still.contentType).
const STILL_MAGIC = Object.freeze({ 'image/jpeg': [0xff, 0xd8, 0xff, 0xe0], 'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] });
function withLobby(d, change = value => value, { stillType = 'image/jpeg' } = {}) {
  const plan = planSnabbImport(planInput(d)), base = plan.items.find(item => item.key === plan.bases[0]);
  const still = Buffer.concat([Buffer.from(STILL_MAGIC[stillType]), Buffer.from('syntetisk lobbybild')]), loop = mp4('lobbyloop');
  const stillArtifact = snabbLobbyArtifact('still', stillType);
  d.lobbyFiles = new Map([[stillArtifact, still], ['lobby-loop.mp4', loop]]);
  d.lobbymedia = change({ schema: SNABB_LOBBY_SCHEMA, namn: DEALER.id, source: { rel: base.rel, sha256: base.sha256 },
    still: { artifact: stillArtifact, contentType: stillType, sha256: hash(still), size: still.length, width: 720, height: 720 },
    loop: { artifact: 'lobby-loop.mp4', contentType: 'video/mp4', sha256: hash(loop), size: loop.length, width: 540, height: 540 }, warnings: [] });
  d.leverans.json.push({ rel: 'lobbymedia.json', artifact: 'lobbymedia.json' });
  return d;
}
const refused = (work, pattern) => assert.throws(work, error => error instanceof SnabbImportError && error.code === 'studio_snabb_import_invalid' && pattern.test(error.detail), String(pattern));

/** Jobbets mapp i privat Blob (createStudioJobBlob.get): leverans.json, JSON-filerna och klippen som <sha256>.mp4. */
function fakeJobBlob(d) {
  const store = new Map(), put = (name, bytes) => store.set(studioJobBlobKey(JOB, `artifacts/${name}`), Buffer.from(bytes));
  put('leverans.json', JSON.stringify(d.leverans));
  put('klippkarta.json', JSON.stringify(d.klippkarta)); put('vila.json', JSON.stringify(d.vila));
  put('filmed-profile.json', JSON.stringify(d.filmedProfile)); put('dealer-manifest.json', JSON.stringify(d.dealerManifest));
  if (d.passning) put('passning.json', JSON.stringify(d.passning));
  if (d.lobbymedia) put('lobbymedia.json', JSON.stringify(d.lobbymedia));
  for (const [name, bytes] of d.lobbyFiles ?? []) put(name, bytes);
  for (const bytes of d.files.values()) put(`${hash(bytes)}.mp4`, bytes);
  return { store, async get(key) { const bytes = store.get(key); return bytes ? { stream: new Response(bytes).body, size: bytes.length, contentType: 'application/octet-stream' } : null; } };
}

async function fixture(t, d = withPassning(syntheticDelivery()), { runtimePatch = {}, engine = Infinity } = {}) {
  const pool = await createPglitePool(); t.after(() => pool.end());
  const migrations = await planStudioMigrations({ pool }); await applyStudioMigrations({ pool, expectedTarget: migrations.target, confirm: true });
  const raw = createStudioRepository({ pool, scope });
  await raw.initializeDocument('project', { value: createEmptyProject(), actor: 'fixture' });
  await raw.initializeDocument('administration', { value: { rooms: [] }, actor: 'fixture' });
  // Klockan går en tick per kapabilitetsfråga (varje skrivning frågar spelmotorn), så budgeten mäts i skrivningar.
  const clock = { t: 0 };
  const repository = wrapNativePresentationRepository(raw, { env: { CROUPIER_BACKEND_ORIGIN: 'https://render.example.invalid' },
    // engine: spelmotorns högsta kapabilitet (en äldre motor svarar 406 på en högre).
    fetchImpl: async (_url, { headers }) => { clock.t += 1; const version = Number(headers['X-Presentation-Capability-Version'] ?? 2);
      return version > engine ? new Response(null, { status: 406 }) : Response.json(presentationCapabilitiesForVersion(version)); } });
  const mutationTransaction = createNativePresentationMutationTransaction({ repository, pool, scope, boDb: { transaction: async work => work() } });
  const videoRegistry = async () => ({ videos: (await raw.listMedia({ limit: 5000 })).map(row => ({ ...row, dealer: row.classification.dealerId, bytes: row.size, available: true, integrity: 'verified', addedAt: row.updatedAt })),
    families: [], summary: { readable: true, snapshotReadable: true } });
  const gamePolicy = createSavedGamePolicy({ documentContract }).createStudioGamePolicy({ repository, scope, dealerIdle: async () => null });
  // Speltiden mäts av Admins inspektör ur privat Blob; här ur leveransens rutantal (sha256 → rutor).
  const frames = new Map([...d.klippkarta.clips.map(c => [c.sha256, c.frames]), [d.klippkarta.gesture.sha256, d.klippkarta.gesture.frames]]);
  const measured = [];
  const inspectMediaTiming = async record => {
    measured.push(record.id);
    const n = frames.get(record.sha256), endUs = Math.ceil(n * 1e6 / 24);
    return { schemaVersion: 1, mediaId: record.id, sha256: record.sha256, size: record.size, recordedSpeechIdentitySha256: null,
      video: { trackId: 1, frameCount: n, fps: 24, firstPtsUs: 0, lastPtsUs: Math.round((n - 1) * 1e6 / 24), endUs }, audio: [], endUs, audioTailUs: 0 };
  };
  const blobs = new Map();
  const privateMedia = {
    async put(pathname, bytes, { sha256, size, contentType }) {
      if (blobs.has(pathname)) throw new Error('finns redan');
      assert.ok(['video/mp4', 'image/jpeg', 'image/png'].includes(contentType)); assert.equal(bytes.length, size); assert.equal(hash(bytes), sha256);
      blobs.set(pathname, Buffer.from(bytes));
    },
    async delete(record) { blobs.delete(record.pathname); },
    async get(record) { return new Response(null, { status: blobs.get(record.pathname) && hash(blobs.get(record.pathname)) === record.sha256 ? 200 : 404 }); },
  };
  const runtime = { repository, gamePolicy, mutationTransaction, videoRegistry, validateProjectBindings: createStudioProjectBindings({ videoRegistry }),
    inspectMediaTiming, config: { scope }, movingSpeechDealers: () => [], ...runtimePatch };
  const jobBlob = fakeJobBlob(d);
  // Lobbyfilerna mäts av Admins inspektör ur privat Blob; här ur innehållstypen (samma mått som workerns härledning).
  const inspectMedia = async record => (record.contentType.startsWith('video/') ? { contentType: record.contentType, width: 540, height: 540, video: { fps: 24, frames: 96, durationMs: 4000, hasAudio: false } }
    : { contentType: record.contentType, width: 720, height: 720 });
  const importer = createSnabbImport({ runtime, jobBlob, now: () => clock.t, env: {}, privateMedia, inspectMedia });
  const journal = async () => (await pool.query("SELECT action,actor FROM croupier_studio.audit_events WHERE environment_id=$1 AND action<>'initialize_document' ORDER BY at", [scope.environment])).rows;
  // En ny leverans i samma jobbmapp (steget omgor och en ny klippkarta): filerna byts och de nya klippens rutantal läggs till.
  const deliver = next => {
    for (const [key, bytes] of fakeJobBlob(next).store) jobBlob.store.set(key, bytes);
    for (const c of next.klippkarta.clips) frames.set(c.sha256, c.frames);
  };
  return { d, raw, importer, jobBlob, blobs, measured, journal, clock, deliver, project: async () => (await raw.readDocument('project')) };
}
const run = (f, options = {}) => f.importer.run({ leveransJobId: JOB, dealer: DEALER, actor: 'Admin', ...options });

test('en leverans ur en kedja från före Standard 2 (PAOW) planeras som förut, och den nya på Standard 2 bär sin bank', () => {
  assert.equal(syntheticDelivery().filmedProfile.derivedFrom, STANDARD_FILM_BANK_ID);
  const d = syntheticSnabbDelivery(DEALER, { bank: INHERITED_FILM_BANK_ID }), plan = planSnabbImport(planInput(d));
  assert.equal(d.filmedProfile.derivedFrom, INHERITED_FILM_BANK_ID);
  assert.equal(plan.items.length, registeredFilmedProfileById(INHERITED_FILM_BANK_ID).takes.length + 2 + 1 + 3 + NATIVE_ROOM_SPEECH_SLOTS.length);
});

test('planen: grundloop, vilovarianter, sko, givbank, tysta gester och helscen ur klippkartan, varje klipp mot sin artefakt', () => {
  const d = syntheticDelivery(), plan = planSnabbImport(planInput(d));
  const byKey = new Map(plan.items.map(item => [item.key, item]));
  assert.equal(plan.items.length, standard.takes.length + 2 + 1 + 3 + NATIVE_ROOM_SPEECH_SLOTS.length);
  assert.deepEqual(plan.bases, ['vila:snabb_vila_andning_01.mp4']);
  const base = byKey.get(plan.bases[0]);
  assert.equal(base.rel, 'vila/snabb_vila_andning_01.mp4'); assert.equal(base.weight, 100); assert.equal(base.classification.role, 'standard');
  assert.deepEqual(plan.variants, ['vila:snabb_vila_blick_01.mp4', 'vila:snabb_vila_ler_01.mp4']);
  const [blick, ler] = plan.variants.map(key => byKey.get(key));
  assert.deepEqual([blick.use, blick.description, blick.automatic.averageEveryMs, blick.classification.role], ['automatic', 'Blickar åt sidan', 45000, 'alternative']);
  assert.deepEqual([ler.use, ler.description, ler.automatic], ['manual', 'ler', null]);
  // Skon: klippkartans transition blir action med poser; fackstandarderna pekar på dem.
  const toShoe = byKey.get(plan.shoe['to-shoe']);
  assert.deepEqual([toShoe.rel, toShoe.classification.kind, toShoe.classification.startPose, toShoe.classification.endPose], ['admin_export/klipp/snabb_vila_till_redo.mp4', 'action', 'VILA', 'REDO']);
  assert.equal(byKey.get(plan.shoe['from-shoe']).classification.situation, 'from-shoe');
  // Givbanken: var tagning är ett eget klipp; i, v och iv är alternativ.
  const pos1i = byKey.get('clip:snabb_1_i.mp4');
  assert.deepEqual([pos1i.rel, pos1i.classification.eventId, pos1i.classification.situation, pos1i.classification.role], ['admin_export/klipp/snabb_1_i.mp4', 'deal.player.left', 'box0', 'alternative']);
  assert.match(pos1i.classification.label, /^Snabbtest · 1_i · [a-f0-9]{8}$/);
  assert.equal(pos1i.classification.notes, 'Dealer Factory v1.7.0, profil factory-snabb-0001. Ingen visuell acceptans.');
  // Tysta gester: en post per talfack, samma fil i gest/.
  assert.equal(plan.speech.length, NATIVE_ROOM_SPEECH_SLOTS.length);
  for (const key of plan.speech) {
    const item = byKey.get(key);
    assert.equal(item.rel, 'gest/snabb_gest_mun_01.mp4'); assert.equal(item.sha256, d.klippkarta.gesture.sha256);
    assert.equal(item.classification.silentGesture, true); assert.equal(item.classification.kind, 'speech');
  }
  assert.equal(new Set(plan.speech.map(key => snabbMediaId(byKey.get(key)))).size, plan.speech.length);
  // Helscen: dealerplansversionen hoppas över med en varning; helscensklippet är opakt.
  assert.equal(byKey.has('clip:snabb_scen_enter_plan.mp4'), false);
  assert.ok(plan.warnings.some(text => /snabb_scen_enter_plan\.mp4: dealerplansversion/.test(text)));
  const exit = byKey.get('clip:snabb_scen_exit_full.mp4');
  assert.deepEqual([exit.rel, exit.fullScene, exit.classification.compositing.mode, exit.classification.startPose], ['scen/snabb_scen_exit_full.mp4', true, 'opaque', undefined]);
  // Varje klipp mot leveransens artefakt <sha256>.mp4 med klippkartans storlek.
  for (const item of plan.items) {
    const row = d.leverans.klipp.find(r => r.rel === item.rel);
    assert.ok(row, item.rel); assert.equal(item.artifact, `${row.sha256}.mp4`); assert.equal(item.size, row.size); assert.equal(item.sha256, row.sha256);
  }
  // Passningens mål: grundloopen som referens, varje klipp med passning, syskonen som slutar i VILA (aldrig klippet självt).
  const { base: reference, targets } = snabbPassningTargets(plan);
  assert.equal(reference, plan.bases[0]);
  assert.deepEqual(targets.filter(row => row.isReference).map(row => row.key), [plan.bases[0]]);
  assert.deepEqual(targets.map(row => row.key), plan.items.filter(item => clipFitEligible(item.classification)).map(item => item.key));
  assert.ok(!targets.some(row => row.key === 'clip:snabb_scen_exit_full.mp4'));
  for (const row of targets) for (const key of row.siblings) {
    const sibling = byKey.get(key);
    assert.notEqual(key, row.key); assert.equal(sibling.classification.kind, 'action'); assert.equal(sibling.classification.endPose, 'VILA');
  }
  assert.ok(targets.find(row => row.key === 'clip:snabb_1_base.mp4').siblings.length > 0, 'ett REDO-klipp har syskon att låna ram av');
  assert.equal(JSON.stringify(plan).length > 0, true);
});

test('planen nekar en leverans som inte håller: sha256, saknad fil, provläge, V3, profil och talfack', () => {
  const tamper = change => { const d = syntheticDelivery(); change(d); return planInput(d); };
  refused(() => planSnabbImport(tamper(d => { const row = d.leverans.klipp.find(r => r.rel === 'admin_export/klipp/snabb_1_base.mp4'); row.sha256 = hash('annat'); row.artifact = `${row.sha256}.mp4`; })),
    /admin_export\/klipp\/snabb_1_base\.mp4: sha256 eller storlek/);
  refused(() => planSnabbImport(tamper(d => { d.leverans.klipp.find(r => r.rel === 'vila/snabb_vila_blick_01.mp4').size += 1; })), /vila\/snabb_vila_blick_01\.mp4: sha256 eller storlek/);
  refused(() => planSnabbImport(tamper(d => { d.leverans.klipp = d.leverans.klipp.filter(r => r.rel !== 'gest/snabb_gest_mun_01.mp4'); })), /gest\/snabb_gest_mun_01\.mp4 saknas i leveransen/);
  refused(() => planSnabbImport(tamper(d => { d.leverans.prov = true; })), /provläge/);
  refused(() => planSnabbImport(tamper(d => { d.leverans.schema = 'annat/1'; })), /schemat snabb-leverans\/1/);
  refused(() => planSnabbImport(tamper(d => { delete d.leverans.klipp.find(r => r.rel === 'vila/snabb_vila_andning_01.mp4').v3; })), /snabb_vila_andning_01\.mp4\.v3\.json saknas/);
  refused(() => planSnabbImport(tamper(d => { d.filmedProfile.derivedFrom = 'annan-profil'; })), /derivedFrom/);
  refused(() => planSnabbImport(tamper(d => { d.klippkarta.speechSlots.pop(); })), /talfacket \w+ saknas/);
  refused(() => planSnabbImport(tamper(d => { d.klippkarta.clips = d.klippkarta.clips.filter(c => c.situation !== 'to-shoe'); d.klippkarta.counts.clips -= 1; })), /transition\.shoe\/to-shoe \(till skon\) saknar klipp/);
  refused(() => planSnabbImport({ ...planInput(syntheticDelivery()), dealer: { id: 'Fel Id', label: 'x' } }), /Dealer-id/);
  // Landningarna följer alltid med: utan profil ärvde dealern reserven (PAOW) tyst, så planen nekar en leverans utan den.
  refused(() => planSnabbImport({ ...planInput(syntheticDelivery()), filmedProfile: undefined }), /filmed-profile[.]json saknar/);
  // En ny dealer tar aldrig id:t astrid (dealer-identity.mjs isNewDealerId); v6-dealern heter astrid-6.
  refused(() => planSnabbImport({ ...planInput(syntheticDelivery()), dealer: { id: 'astrid', label: 'Astrid' } }), /astrid.*upptaget/);
  const error = (() => { try { planSnabbImport(tamper(d => { d.klippkarta.clips[0].sha256 = 'x'; })); } catch (caught) { return caught; } })();
  assert.equal(error.code, 'studio_snabb_import_invalid'); assert.equal(error.statusCode, 422); assert.ok(!/at |\.mjs/.test(error.detail));
});

test('provkörningen läser och simulerar allt men skriver ingenting', async t => {
  const f = await fixture(t), before = await f.project();
  const result = await run(f, { dryRun: true });
  assert.equal(result.done, true); assert.equal(result.phase, 'klar'); assert.match(result.summary, /^Provkörning: /);
  const items = planSnabbImport(planInput(f.d)).items.length;
  assert.deepEqual(result.counts, { klipp: items, dealer: 1, nyaKlipp: items, matta: items, landningar: 1, projekt: 1, passade: items - 2, omatta: 1, lobby: 0, kvar: 0, ankrade: 0 });
  assert.deepEqual(await f.project(), before);
  assert.deepEqual(await f.raw.listMedia({ limit: 5000 }), []);
  assert.equal(f.blobs.size, 0); assert.deepEqual(f.measured, []); assert.deepEqual(await f.journal(), []);
  // Ändrade bytes i jobbets mapp nekas redan i provkörningen.
  const gest = f.d.leverans.klipp.find(r => r.rel === 'gest/snabb_gest_mun_01.mp4');
  const key = studioJobBlobKey(JOB, `artifacts/${gest.artifact}`), bytes = Buffer.from(f.jobBlob.store.get(key));
  bytes[bytes.length - 1] ^= 1; f.jobBlob.store.set(key, bytes);
  await assert.rejects(run(f, { dryRun: true }), error => error.code === 'studio_snabb_import_invalid' && /gest\/snabb_gest_mun_01\.mp4: sha256/.test(error.detail));
  f.jobBlob.store.delete(key);
  await assert.rejects(run(f, { dryRun: true }), error => error.code === 'studio_snabb_import_missing' && error.statusCode === 404);
  assert.deepEqual(await f.journal(), []);
});

test('importen skapar dealern, registrerar, mäter, kopplar och passar i omgångar inom budgeten, och en omkörning skriver inget', async t => {
  const f = await fixture(t), plan = planSnabbImport(planInput(f.d));
  const phases = [], order = ['dealer', 'clips', 'timing', 'bindings', 'fit', 'lobby', 'klar'];
  let result;
  for (let call = 0; call < 200; call += 1) {
    result = await run(f, { budgetMs: 20 });
    phases.push(result.phase);
    if (result.done) break;
    assert.ok(result.counts.kvar >= 0); assert.match(result.summary, /Anropa igen|nästa anrop/);
  }
  assert.equal(result.done, true, 'importen blev klar');
  assert.ok(phases.length > 3, `flera anrop behövdes (${phases.length})`);
  assert.equal(phases[0], 'clips', 'första anropet skapade dealern och började på klippen');
  assert.deepEqual(phases.map(p => order.indexOf(p)), [...phases.map(p => order.indexOf(p))].sort((a, b) => a - b), 'stegen går bara framåt');
  assert.ok(result.warnings.some(text => /Lobbymedia/.test(text)));

  // Admins läge: dealern, en post per planerat klipp med speltid, landningar, vila, sko, givbank, gester och passning.
  const saved = (await f.project()).value, dealer = saved.dealers.find(row => row.id === DEALER.id);
  assert.equal(dealer.label, DEALER.label);
  assert.equal(dealer.filmedProfile.kind, 'copy'); assert.equal(dealer.filmedProfile.base, standard.id);
  assert.equal(inheritsStandardLandings(DEALER.id, { project: saved }), false, 'importen sparar alltid landningarna: dealern ärver aldrig reserven tyst');
  const records = await f.raw.listMedia({ limit: 5000 });
  assert.equal(records.length, plan.items.length);
  for (const item of plan.items) {
    const record = records.find(row => row.id === snabbMediaId(item));
    assert.ok(record, item.key);
    assert.equal(record.sha256, item.sha256); assert.equal(record.pathname, `croupier/media/dealers/${DEALER.id}/review/uploads/${record.id}/${item.sha256}.mp4`);
    assert.equal(record.mediaTiming.video.frameCount, item.frames);
    // Bara workerns uppmätta passning sparas; klippet som inte gick att mäta (och helscenen) får ingen.
    assert.deepEqual(record.classification.sourceFit, f.d.passning.klipp.find(row => row.key === item.key)?.sourceFit, item.key);
    assert.equal(Boolean(record.classification.sourceFit), ![UNMEASURED, 'clip:snabb_scen_exit_full.mp4'].includes(item.key), item.key);
    assert.deepEqual(f.blobs.get(record.pathname), f.d.files.get(item.rel));
  }
  const inventory = { videos: records.map(row => ({ ...row, dealer: row.classification.dealerId, bytes: row.size, available: true, integrity: 'verified' })) };
  // Admin listar klippet utan mätning under Mät passning (inte mätt), och bara det.
  assert.deepEqual(clipsNeedingFit(inventory.videos, DEALER.id).map(row => row.id), [snabbMediaId(plan.items.find(item => item.key === UNMEASURED))]);
  assert.equal(result.counts.omatta, 1); assert.ok(result.warnings.some(text => /1 klipp saknar uppmätt passning/.test(text)));
  const idleBase = records.find(row => row.id === snabbMediaId(plan.items.find(item => item.key === plan.bases[0])));
  assert.equal(ownDealerIdle(saved, inventory, DEALER.id)?.id, idleBase.id);
  const policy = saved.dealerIdlePolicies.find(row => row.dealerId === DEALER.id).policy;
  assert.deepEqual(policy.base, [{ videoId: idleBase.id, weight: 100, durationMs: 2000 }]);
  assert.deepEqual(policy.variants.map(row => [row.use, row.description, row.automatic?.maxPerMinute ?? null]), [['automatic', 'Blickar åt sidan', 1], ['manual', 'ler', null]]);
  const shoe = saved.lines.find(line => line.dealerId === DEALER.id && line.eventId === 'transition.shoe');
  for (const situation of ['to-shoe', 'from-shoe']) {
    const item = plan.items.find(row => row.key === plan.shoe[situation]);
    assert.equal(shoe.variants.find(row => row.id === `${DEALER.id}.transition.shoe.slot.${situation}`).videoGenerationId, snabbMediaId(item));
  }
  for (const take of standard.takes.filter(row => !row.variant)) {
    const slot = filmedTakePlacement(take), line = saved.lines.find(row => row.dealerId === DEALER.id && row.eventId === slot.eventId);
    const item = plan.items.find(row => row.key === `clip:snabb_${take.key.replace(':', '_')}.mp4`);
    assert.equal(line.variants.find(row => row.id === `${DEALER.id}.${slot.eventId}.filmed.${take.target}.base`)?.videoGenerationId, snabbMediaId(item), take.key);
  }
  for (const situation of NATIVE_ROOM_SPEECH_SLOTS) {
    const eventId = speechSlotEventId(situation), item = plan.items.find(row => row.key === `speech:${eventId}/${situation}`);
    assert.equal(speechSlotStandard(saved, DEALER.id, eventId, situation)?.videoGenerationId, snabbMediaId(item), situation);
  }
  const writes = await f.journal();
  assert.ok(writes.every(row => row.actor === 'Admin'));
  assert.equal(writes.filter(row => row.action === 'register_media').length, plan.items.length);

  // Omkörning: allt finns, inget skrivs (inga nya klipp, mätningar, Blob-objekt eller revisioner).
  const revision = (await f.project()).revision, revisions = records.map(row => row.revision), blobCount = f.blobs.size, measuredCount = f.measured.length;
  const again = await run(f);
  assert.equal(again.done, true); assert.equal(again.phase, 'klar');
  assert.deepEqual(again.counts, { klipp: plan.items.length, dealer: 0, nyaKlipp: 0, matta: 0, landningar: 0, projekt: 0, passade: 0, omatta: 1, lobby: 0, kvar: 0, ankrade: 0 });
  assert.match(again.summary, /inget nytt att skriva/);
  assert.equal((await f.project()).revision, revision);
  assert.deepEqual((await f.raw.listMedia({ limit: 5000 })).map(row => row.revision), revisions);
  assert.equal(f.blobs.size, blobCount); assert.equal(f.measured.length, measuredCount);
  assert.deepEqual(await f.journal(), writes);
  // Provkörningen efteråt: inget kvar att göra.
  const dry = await run(f, { dryRun: true });
  assert.deepEqual(dry.counts, again.counts);
});

test('ett avbrutet anrop återupptas utan dubbletter, och en dealer i papperskorgen nekas tydligt', async t => {
  const f = await fixture(t);
  // Blob-objektet skrevs men registreringen nåddes aldrig: nästa anrop hittar objektet och registrerar posten en gång.
  const plan = planSnabbImport(planInput(f.d)), first = plan.items[0], id = snabbMediaId(first);
  const pathname = `croupier/media/dealers/${DEALER.id}/review/uploads/${id}/${first.sha256}.mp4`;
  f.blobs.set(pathname, Buffer.from(f.d.files.get(first.rel)));
  const started = await run(f, { budgetMs: 0 });
  assert.deepEqual([started.done, started.phase, started.counts.dealer, started.counts.nyaKlipp], [false, 'clips', 1, 0], 'budget 0: bara dealern');
  let result;
  for (let call = 0; call < 100 && !result?.done; call += 1) result = await run(f, { budgetMs: 50 });
  assert.equal(result.done, true);
  assert.deepEqual((await f.raw.listMedia({ limit: 5000 })).filter(row => row.sha256 === first.sha256).map(row => row.id), [id]);
  assert.deepEqual(f.blobs.get(pathname), f.d.files.get(first.rel));

  const g = await fixture(t);
  const saved = await g.raw.readDocument('project');
  const trashed = { ...structuredClone(saved.value), dealerTrash: [{ dealer: { id: DEALER.id, label: DEALER.label }, archivedAt: '2026-11-06T00:00:00.000Z' }] };
  // Papperskorgen skrivs bara av livscykeln; här räcker läsningen, så dokumentet ersätts direkt i den isolerade databasen.
  const reader = { ...g.raw, readDocument: async kind => (kind === 'project' ? { ...saved, value: trashed } : g.raw.readDocument(kind)) };
  const blocked = createSnabbImport({ runtime: { repository: Object.assign(Object.create(null), reader, { scope }), gamePolicy: { projectStore: () => ({}) }, mutationTransaction: async () => assert.fail('ingen skrivning'),
    videoRegistry: async () => ({ videos: [] }), validateProjectBindings: async () => {}, inspectMediaTiming: async () => assert.fail('ingen mätning'), config: { scope } }, jobBlob: g.jobBlob, env: {},
  privateMedia: { put: async () => assert.fail('ingen Blob-skrivning'), get: async () => new Response(null, { status: 404 }) } });
  await assert.rejects(blocked.run({ leveransJobId: JOB, dealer: DEALER, actor: 'Admin' }),
    error => error.code === 'studio_snabb_import_conflict' && error.statusCode === 409 && /papperskorgen/.test(error.detail) && error.phase === 'dealer');
});

// Granskningen av #1241: kopplingarnas sparning frågar efter bankerna med det sparade projektet, som projektets PUT och Admins vy.
test('kopplingarnas bankkontroll får det sparade projektet', async t => {
  const seen = [];
  const f = await fixture(t, undefined, { runtimePatch: { movingSpeechDealers: project => { seen.push(project); return []; } } });
  let result;
  for (let call = 0; call < 200 && !result?.done; call += 1) result = await run(f, { budgetMs: 50 });
  assert.equal(result.done, true);
  assert.ok(seen.length >= 1, 'kopplingarna sparades');
  for (const project of seen) { assert.equal(typeof project?.revision, 'string'); assert.ok(Array.isArray(project.dealers)); }
});

test('dealern är bunden till kedjan: en ny dealer får bindningen före den skapas, och en dealer som inte är kedjans fylls aldrig på', async t => {
  // Bindningen i två steg: claim före createDealer och confirm efter; bara en bekräftad bindning äger dealern.
  const memory = (initial = null) => { const stats = { value: initial, claims: 0, confirms: 0 };
    return { stats, state: async () => stats.value, claim: async () => { stats.claims += 1; stats.value = 'claimed'; }, confirm: async () => { stats.confirms += 1; stats.value = 'created'; } }; };
  // Samma kedja: bindningen sparas före dealern och gäller för varje fortsättning tills importen är klar.
  const f = await fixture(t), ours = memory();
  let result;
  for (let call = 0; call < 100 && !result?.done; call += 1) result = await run(f, { budgetMs: 50, binding: ours });
  assert.equal(result.done, true);
  assert.deepEqual([ours.stats.claims, ours.stats.confirms, (await f.project()).value.dealers.some(row => row.id === DEALER.id)], [1, 1, true]);

  // En annan kedja (eller ingen bindning alls) med samma dealer-id: nekas innan något skrivs, även i provkörningen.
  const g = await fixture(t);
  await run(g, { budgetMs: 0 });
  const before = (await g.raw.listMedia({ limit: 5000 })).length;
  for (const options of [{ budgetMs: 50, binding: memory(null) }, { dryRun: true, binding: memory(null) }]) {
    await assert.rejects(run(g, options), error => error.code === 'studio_snabb_import_conflict' && /skapades inte av det här snabbjobbet/.test(error.detail) && error.phase === 'dealer', JSON.stringify(Object.keys(options)));
  }
  assert.equal((await g.raw.listMedia({ limit: 5000 })).length, before, 'no clip was added to a dealer that is not the chain\'s');

  // Rött före rättelsen: dealern skapades men bekräftelsen (created) hann inte skrivas; bindningen stod som claimed och
  // kedjans egen dealer nekades för gott. Nu slutför samma kedja claimed → created och importen går klart.
  const h = await fixture(t);
  await run(h, { budgetMs: 0 });
  const claimed = memory('claimed');
  let resumed;
  for (let call = 0; call < 100 && !resumed?.done; call += 1) resumed = await run(h, { budgetMs: 50, binding: claimed });
  assert.deepEqual([resumed.done, claimed.stats.confirms, claimed.stats.value], [true, 1, 'created']);
});

test('passningen: utan giltig mätning sparas ingen passning, så att Admin visar klippen som inte mätta', async t => {
  const finish = async f => { let result; for (let call = 0; call < 100 && !result?.done; call += 1) result = await run(f, { budgetMs: 50 }); assert.equal(result.done, true); return result; };
  // Leverans utan passning.json (en kedja vars klippkarta kördes före mätningen): inga passningar, Admin listar alla.
  const f = await fixture(t, syntheticDelivery());
  const result = await finish(f), records = await f.raw.listMedia({ limit: 5000 });
  assert.ok(records.every(row => row.classification.sourceFit === undefined));
  const eligible = records.filter(row => clipFitEligible(row.classification));
  assert.equal(result.counts.omatta, eligible.length); assert.equal(result.counts.passade, 0);
  assert.ok(result.warnings.some(text => /passning\.json/.test(text)));
  assert.equal(clipsNeedingFit(records, DEALER.id).length, eligible.length);
  // Mätt på ett annat rutnät än klippens servermätta speltid: sparas inte.
  const g = await fixture(t, withPassning(syntheticDelivery(), { skip: [], change: row => ({ ...row, sourceFit: fitOf(...row.sourceFit.fits[0], { ...standard.plane, fps: 25 }) }) }));
  await finish(g);
  assert.ok((await g.raw.listMedia({ limit: 5000 })).every(row => row.classification.sourceFit === undefined));

  // passning.json prövas mot planen: annan grundloop, fel sha256 och ogiltig passning läses inte.
  const d = withPassning(syntheticDelivery()), plan = planSnabbImport(planInput(d));
  assert.equal(snabbPassningFits(d.passning, plan).fits.size, d.passning.klipp.length);
  assert.equal(snabbPassningFits({ ...d.passning, bas: { ...d.passning.bas, sha256: hash('annan') } }, plan).fits.size, 0);
  const tampered = structuredClone(d.passning);
  tampered.klipp[1].sha256 = hash('annat'); tampered.klipp[2].sourceFit.fits = [[9, 0, 0]];
  const read = snabbPassningFits(tampered, plan);
  assert.equal(read.fits.size, d.passning.klipp.length - 2); assert.equal(read.warnings.length, 2);
  assert.equal(snabbPassningFits({ schema: 'annat/1' }, plan).fits.size, 0);
  // Dealerns ram läses (frånvaro = identitet); en orimlig ram gör att ingen passning läses.
  assert.deepEqual(snabbPassningFits(d.passning, plan).ram, { s: 1, tx: 0, ty: 0 });
  assert.deepEqual(snabbPassningFits({ ...d.passning, ram: { s: 1, tx: 0, ty: -60 } }, plan).ram, { s: 1, tx: 0, ty: -60 });
  assert.equal(snabbPassningFits({ ...d.passning, ram: { s: 1, tx: 0, ty: 900 } }, plan).fits.size, 0);
});

test('omgjorda klipp: en ny leverans för kedjans egen dealer ersätter facken som utkast, i dealerns ram, och ett misslyckat byte lämnar klippkartan', async t => {
  const finish = async (f, options) => { let result; for (let call = 0; call < 200 && !result?.done; call += 1) result = await run(f, { budgetMs: 50, ...options }); assert.equal(result.done, true); return result; };
  // Kedjans bindning: anspråk före dealern skapas och bekräftelse efteråt (snabb-binding.mjs).
  const memory = () => { let value = null; return { state: async () => value, claim: async () => { value = 'claimed'; }, confirm: async () => { value = 'created'; } }; };
  const take = standard.takes.find(row => row.target === '5' && !row.variant), takeRel = `admin_export/klipp/snabb_${take.key.replace(':', '_')}.mp4`;
  const omgjorda = ['vila/snabb_vila_andning_01.mp4', takeRel];
  // Dealerns ram: grundloopen ligger 60 px lägre än filmbanken, så ramen flyttar den 60 px upp och klippen följer med.
  const second = () => {
    const d = withPassning(syntheticSnabbDelivery(DEALER, { omgjorda }), { change: row => ({ ...row, sourceFit: row.sourceFit.fits[0][0] === 1 ? fitOf(1, 0, -60) : fitOf(1.02, 4, -64) }) });
    d.passning.ram = { s: 1, tx: 0, ty: -60 };
    return d;
  };
  const f = await fixture(t), fb = memory();
  await finish(f, { binding: fb });
  const before = (await f.project()).value, oldPlan = planSnabbImport(planInput(f.d)), records0 = await f.raw.listMedia({ limit: 5000 });
  const d2 = second(), plan2 = planSnabbImport(planInput(d2));
  f.deliver(d2);
  const revision = (await f.project()).revision;
  await finish(f, { binding: fb });
  assert.notEqual((await f.project()).revision, revision);
  const saved = (await f.project()).value, records = await f.raw.listMedia({ limit: 5000 });
  // De gamla posterna ligger kvar orörda (den publicerade miljön kan använda dem); två nya har lagts till.
  assert.equal(records.length, records0.length + 2);
  for (const rel of omgjorda) {
    const old = records0.find(row => row.id === snabbMediaId(oldPlan.items.find(item => item.rel === rel)));
    assert.equal(records.find(row => row.id === old.id).sha256, old.sha256, rel);
  }
  // Facken pekar på de nya posterna: givklippets bankkoppling, grundloopen och landningarna.
  const slot = filmedTakePlacement(take), line = saved.lines.find(row => row.dealerId === DEALER.id && row.eventId === slot.eventId);
  const newTake = plan2.items.find(item => item.rel === takeRel), newIdle = plan2.items.find(item => item.key === plan2.bases[0]);
  assert.equal(line.variants.find(row => row.id === `${DEALER.id}.${slot.eventId}.filmed.${take.target}.base`).videoGenerationId, snabbMediaId(newTake));
  const inventory = { videos: records.map(row => ({ ...row, dealer: row.classification.dealerId, bytes: row.size, available: true, integrity: 'verified' })) };
  assert.equal(ownDealerIdle(saved, inventory, DEALER.id)?.id, snabbMediaId(newIdle));
  const profile = JSON.stringify(saved.dealers.find(row => row.id === DEALER.id).filmedProfile);
  assert.ok(profile.includes(newTake.sha256) && !profile.includes(oldPlan.items.find(item => item.rel === takeRel).sha256), 'landningarna pekar på det nya givklippet');
  // Passningen: grundloopen bär ramen och varje mätt klipp har leveransens nya mätning, också de oförändrade klippen.
  assert.deepEqual(records.find(row => row.id === snabbMediaId(newIdle)).classification.sourceFit, fitOf(1, 0, -60));
  for (const row of d2.passning.klipp) assert.deepEqual(records.find(rec => rec.id === snabbMediaId(plan2.items.find(item => item.key === row.key))).classification.sourceFit, row.sourceFit, row.key);
  // Bara dealerns egna linjer ändrades, och inga kopplingar tillkom eller försvann.
  assert.deepEqual(saved.lines.filter(row => row.dealerId !== DEALER.id), before.lines.filter(row => row.dealerId !== DEALER.id));
  assert.deepEqual(saved.lines.filter(row => row.dealerId === DEALER.id).map(row => row.variants.length), before.lines.filter(row => row.dealerId === DEALER.id).map(row => row.variants.length));
  // Samma leverans igen: inget skrivs.
  const again = await run(f, { binding: fb });
  assert.deepEqual([again.done, again.counts.projekt, again.counts.passade, again.counts.landningar], [true, 0, 0, 0]);

  // Ett misslyckat byte: sparningen av kopplingarna nekas. Landningarna och klippkartan står kvar som före.
  const newSha = planSnabbImport(planInput(second())).items.find(item => item.rel === takeRel).sha256;
  const refuse = async next => { if (next.dealers.some(row => JSON.stringify(row.filmedProfile ?? null).includes(newSha))) throw Object.assign(new Error('nej'), { code: 'studio_media_binding_invalid', statusCode: 422 }); };
  const g = await fixture(t, withPassning(syntheticDelivery()), { runtimePatch: { validateProjectBindings: refuse } });
  const gb = memory();
  await finish(g, { binding: gb });
  const kept = await g.project();
  g.deliver(second());
  await assert.rejects(finish(g, { binding: gb }), error => error.phase === 'bindings');
  const after = await g.project();
  assert.equal(after.revision, kept.revision);
  assert.deepEqual(after.value, kept.value);

  // Utan kedjans bekräftade bindning räknas posterna ur den tidigare leveransen som någon annans: nekas.
  const h = await fixture(t);
  await finish(h, { binding: memory() });
  h.deliver(second());
  await assert.rejects(run(h, { budgetMs: 50, binding: { state: async () => 'claimed', claim: async () => {}, confirm: async () => {} } }), error => error.code === 'studio_snabb_import_conflict');
});

test('taltagningar: inspelat tal hos kedjans dealer (alla granskningslägen) stoppar inte omgörningens import och lämnas orört; ett främmande klipp stoppar som förut', async t => {
  const finish = async (f, options) => { let result; for (let call = 0; call < 200 && !result?.done; call += 1) result = await run(f, { budgetMs: 50, ...options }); assert.equal(result.done, true); return result; };
  const memory = () => { let value = null; return { state: async () => value, claim: async () => { value = 'claimed'; }, confirm: async () => { value = 'created'; } }; };
  const omgjord = () => withPassning(syntheticSnabbDelivery(DEALER, { omgjorda: ['vila/snabb_vila_andning_01.mp4'] }));
  // En tagning som talköraren laddar upp den (tal-upload.mjs): bakat tal, schemaVersion 2, i facket speak.<replik>.
  const register = async (f, classification, bytes) => {
    const id = randomUUID(), sha256 = hash(bytes);
    await f.raw.registerMedia({ id, sha256, size: bytes.length, contentType: 'video/mp4', classification: classification(sha256),
      pathname: `croupier/media/dealers/${DEALER.id}/review/uploads/${id}/${sha256}.mp4` }, { actor: 'tal-upload' });
    return id;
  };
  const speech = (takeId, state) => sha256 => {
    const identity = { sourceKind: 'embedded-mp4-av', dealerId: DEALER.id, lineId: 'goodluck', takeId, language: 'sv', exactText: 'Lycka till.', videoSha256: sha256,
      fps: 25, frameCount: 50, videoTrackId: 1, audioTrackId: 2, entryPose: 'VILA', exitPose: 'VILA' };
    const proof = status => ({ status, by: 'Jakob', at: '2026-11-07T19:47:00.000Z', identity: { ...identity } });
    return { label: `Snabbtest · goodluck sv · ${takeId}`, notes: 'Bakat tal', dealerId: DEALER.id, kind: 'speech', eventId: 'speak.goodluck', situation: 'goodluck',
      role: 'alternative', playback: 'once', compositing: { ...DEFAULT_DEALER_COMPOSITING },
      recordedSpeech: { schemaVersion: 2, ...identity, source: state === 'approved' ? proof('verified-embedded-av') : { status: 'pending' }, review: state === 'pending' ? { status: 'pending' } : proof(state) } };
  };
  const f = await fixture(t), fb = memory();
  await finish(f, { binding: fb });
  const takes = [];
  // Registreringen tar ingen speltid, så källan är pending här; en verifierad källa (Admins Mät speltid) prövas utan lagring.
  for (const [i, state] of ['pending', 'rejected'].entries()) takes.push(await register(f, speech(`goodluck_${i + 1}`, state), mp4(`tal ${state}`)));
  const before = (await f.raw.listMedia({ limit: 5000 })).filter(row => takes.includes(row.id));
  assert.equal(before.length, 2);
  assert.ok(before.every(row => recordedSpeechTake(row, DEALER.id)), 'tagningarna känns igen som inspelat tal');
  assert.ok(!before.some(row => recordedSpeechTake(row, 'annan')), 'bara för sin egen dealer');
  const approved = { sha256: hash('godkänd'), classification: speech('goodluck_3', 'approved')(hash('godkänd')) };
  assert.ok(recordedSpeechTake(approved, DEALER.id), 'godkänd med verifierad källa');
  assert.ok(!recordedSpeechTake({ ...approved, sha256: hash('andra bytes') }, DEALER.id), 'tagningen hör till postens egna bytes');
  // Omgörningen: en ny leverans med ett omgjort klipp går hela vägen; tagningarna ligger kvar exakt som de var.
  f.deliver(omgjord());
  await finish(f, { binding: fb });
  assert.deepEqual((await f.raw.listMedia({ limit: 5000 })).filter(row => takes.includes(row.id)), before);
  assert.ok(!JSON.stringify((await f.project()).value.lines).match(new RegExp(takes.join('|'))), 'ingen tagning kopplades');

  // Ett klipp som någon annan lagt in i Admin (ingen tidigare snabbimports post, inget inspelat tal) stoppar importen som förut.
  const g = await fixture(t), gb = memory();
  await finish(g, { binding: gb });
  await register(g, speech('goodluck_1', 'pending'), mp4('tal'));
  // Utan kedjans bekräftade bindning är tagningen någon annans post, som de tidigare leveransernas.
  await assert.rejects(run(g, { budgetMs: 50 }), error => error.code === 'studio_snabb_import_conflict' && error.phase === 'dealer' && /andra klipp \(1\)/.test(error.detail));
  const records = await g.raw.listMedia({ limit: 5000 }), idle = records.find(row => row.classification.eventId === 'idle.ready');
  const other = structuredClone(idle.classification); delete other.sourceFit;
  await register(g, () => ({ ...other, label: 'Någon annans vila' }), mp4('någon annans klipp'));
  g.deliver(omgjord());
  await assert.rejects(run(g, { budgetMs: 50, binding: gb }), error => error.code === 'studio_snabb_import_conflict' && error.phase === 'dealer' && /andra klipp \(1\)/.test(error.detail));
  // En talvideo utan inspelat tal (en tyst gest någon annan lagt in) är också någon annans klipp.
  const silent = records.find(row => row.classification.silentGesture === true);
  assert.ok(silent && !recordedSpeechTake(silent, DEALER.id));
});

test('talfacken vid omimport: en inspelad taltagning som är standard står kvar; ett tomt fack och ett fack med en underkänd tagning får den tysta gesten', async t => {
  const finish = async (f, options) => { let result; for (let call = 0; call < 200 && !result?.done; call += 1) result = await run(f, { budgetMs: 50, ...options }); assert.equal(result.done, true); return result; };
  const memory = () => { let value = null; return { state: async () => value, claim: async () => { value = 'claimed'; }, confirm: async () => { value = 'created'; } }; };
  const f = await fixture(t), fb = memory();
  await finish(f, { binding: fb });
  // En tagning som talköraren lägger in: registrerad pending, Mät speltid verifierar källan och servern godkänner (Talkedjan).
  const take = async (lineId, verdict) => {
    const bytes = mp4(`tal ${lineId}`), id = randomUUID(), sha256 = hash(bytes), eventId = speechSlotEventId(lineId);
    const identity = { sourceKind: 'embedded-mp4-av', dealerId: DEALER.id, lineId, takeId: 'take-1', language: 'sv', exactText: 'En replik.', videoSha256: sha256,
      fps: 25, frameCount: 50, videoTrackId: 1, audioTrackId: 2, entryPose: 'VILA', exitPose: 'VILA' };
    const recordedSpeech = { schemaVersion: 2, ...identity, source: { status: 'pending' }, review: { status: 'pending' } };
    let record = (await f.raw.registerMedia({ id, sha256, size: bytes.length, contentType: 'video/mp4', pathname: `croupier/media/dealers/${DEALER.id}/review/uploads/${id}/${sha256}.mp4`,
      classification: { label: `Snabbtest · ${lineId} sv · take-1`, notes: 'Bakat tal', dealerId: DEALER.id, kind: 'speech', eventId, situation: lineId, role: 'alternative', playback: 'once',
        compositing: { ...DEFAULT_DEALER_COMPOSITING }, recordedSpeech } }, { actor: 'tal-upload' })).media;
    record = await f.raw.saveMediaTiming(id, { sha256, expectedRevision: record.revision, actor: 'jakob', mediaTiming: { schemaVersion: 1, mediaId: id, sha256, size: bytes.length,
      recordedSpeechIdentitySha256: hash(mediaTimingSpeechIdentity(recordedSpeech)), video: { trackId: 1, frameCount: 50, fps: 25, firstPtsUs: 0, lastPtsUs: 1960000, endUs: 2000000 },
      audio: [{ trackId: 2, firstPtsUs: 0, endUs: 2000000 }], endUs: 2000000, audioTailUs: 0 } });
    await f.raw.transaction(() => f.raw.reviewRecordedSpeech(id, { sha256, expectedRevision: record.revision, expectedIdentity: recordedSpeechIdentity(record.classification.recordedSpeech),
      actor: 'jakob', ...(verdict === 'approved' ? { verdict, automatic: true } : { verdict }) }));
    return id;
  };
  const [kept, rejected, emptied] = ['goodluck', 'win', 'push'];
  const approvedId = await take(kept, 'approved'), rejectedId = await take(rejected, 'rejected');
  // Talköraren gör den godkända till standard; den underkända har någon satt som standard för hand; ett fack töms.
  const saved = await f.project();
  let next = bindSpeechSlotStandard(saved.value, { dealerId: DEALER.id, eventId: speechSlotEventId(kept), situation: kept, videoId: approvedId });
  next = bindSpeechSlotStandard(next, { dealerId: DEALER.id, eventId: speechSlotEventId(rejected), situation: rejected, videoId: rejectedId });
  next = bindSpeechSlotStandard(next, { dealerId: DEALER.id, eventId: speechSlotEventId(emptied), situation: emptied, videoId: null });
  await f.raw.saveDocument('project', { value: next, expectedRevision: saved.revision, actor: 'jakob' });
  const records = await f.raw.listMedia({ limit: 5000 });
  assert.ok(recordedSpeechStandard(next, records, DEALER.id, speechSlotEventId(kept), kept));
  assert.ok(!recordedSpeechStandard(next, records, DEALER.id, speechSlotEventId(rejected), rejected), 'en underkänd tagning håller inte facket');
  // Omimporten (en ny leverans efter omgör): kopplingarna sparas igen.
  f.deliver(withPassning(syntheticSnabbDelivery(DEALER, { omgjorda: ['vila/snabb_vila_andning_01.mp4'] })));
  await finish(f, { binding: fb });
  const after = (await f.project()).value, standardOf = lineId => speechSlotStandard(after, DEALER.id, speechSlotEventId(lineId), lineId)?.videoGenerationId;
  const gestureOf = lineId => records.find(row => row.classification.silentGesture === true && row.classification.situation === lineId)?.id;
  assert.equal(standardOf(kept), approvedId, 'den godkända tagningen står kvar som standard');
  assert.equal(standardOf(rejected), gestureOf(rejected), 'den underkända ersätts av gesten');
  assert.equal(standardOf(emptied), gestureOf(emptied), 'det tomma facket får gesten som förut');
  assert.ok(gestureOf(kept), 'gesten för facket finns kvar i Admin');
});

test('lobbymedia: lobbybilden och lobbyloopen ur grundloopen sparas och binds på dealern, en gång, och fel lobbymedia stoppar aldrig importen', async t => {
  const finish = async (f, options = {}) => { let result; for (let call = 0; call < 100 && !result?.done; call += 1) result = await run(f, { budgetMs: 50, ...options }); assert.equal(result.done, true); return result; };
  const f = await fixture(t, withLobby(withPassning(syntheticDelivery())));
  assert.equal((await run(f, { dryRun: true })).counts.lobby, 1, 'provkörningen säger att lobbymedia sparas');
  const result = await finish(f);
  assert.equal(result.counts.lobby, 1); assert.match(result.summary, /lobbymedia ur grundloopen/);
  assert.ok(!result.warnings.some(text => /Lobbymedia/.test(text)), result.warnings.join(' | '));
  const saved = (await f.project()).value, dealer = saved.dealers.find(row => row.id === DEALER.id);
  const plan = planSnabbImport(planInput(f.d)), base = plan.items.find(item => item.key === plan.bases[0]);
  assert.deepEqual(dealer.lobby.source, { id: snabbMediaId(base), sha256: base.sha256 }, 'källan är den sparade grundloopen');
  const assets = saved.layerAssets.filter(row => [dealer.lobby.still, dealer.lobby.loop].includes(row.id));
  assert.deepEqual(assets.map(row => [row.role, row.label, row.sha256]).sort(), [
    ['portrait', 'Snabbtest · lobbybild v1', f.d.lobbymedia.still.sha256], ['portrait', 'Snabbtest · lobbyloop v1', f.d.lobbymedia.loop.sha256]].sort());
  assert.ok((await f.journal()).every(row => row.actor === 'Admin'), 'kedjans aktör, ingen session');
  // Omkörning: dealern har lobbymedia, inget skrivs.
  const revision = (await f.project()).revision;
  const again = await finish(f);
  assert.equal(again.counts.lobby, 0); assert.equal((await f.project()).revision, revision);

  // lobbymedia.json ur en annan grundloop eller med ändrade filer: ingen lobbymedia, en varning, och dealern blir ändå klar.
  const g = await fixture(t, withLobby(withPassning(syntheticDelivery()), value => ({ ...value, source: { ...value.source, sha256: hash('annan grundloop') } })));
  const other = await finish(g);
  assert.equal(other.counts.lobby, 0); assert.ok(other.warnings.some(text => /Lobbymedia: lobbymedia\.json är gjord ur en annan grundloop/.test(text)));
  assert.equal((await g.project()).value.dealers.find(row => row.id === DEALER.id).lobby ?? null, null);
  const h = withLobby(withPassning(syntheticDelivery()));
  h.lobbyFiles.set('lobby-still.jpg', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('ändrad')]));
  const changed = await finish(await fixture(t, h));
  assert.equal(changed.counts.lobby, 0); assert.ok(changed.warnings.some(text => /Lobbymedia: filerna saknas i jobbets mapp eller har ändrats/.test(text)));
  // Utan lobbymedia.json (en äldre leverans): en varning, som förut.
  const plain = planSnabbImport(planInput(syntheticDelivery()));
  assert.match(snabbLobbyMedia(null, plain).warning, /^Lobbymedia saknas i leveransen/);
  assert.match(snabbLobbyMedia({ schema: SNABB_LOBBY_SCHEMA, source: {}, still: {} }, plain).warning, /annan grundloop/);
});

test('lobbybildens typ och filändelse följer härledningen: JPEG sparas som lobby-still.jpg och PNG (#1111) som lobby-still.png', async t => {
  // Rött före rättelsen: typen var hårdkodad som image/jpeg, så en PNG ur härledningen sparades som JPEG och importen
  // nekade lobbymedia.json (ogiltiga filer); dealern fick ingen lobbybild.
  assert.equal(snabbLobbyArtifact('still', 'image/jpeg'), 'lobby-still.jpg');
  assert.equal(snabbLobbyArtifact('still', 'image/png'), 'lobby-still.png');
  assert.equal(snabbLobbyArtifact('still', 'image/webp'), null);
  assert.equal(snabbLobbyArtifact('loop', 'video/mp4'), 'lobby-loop.mp4');
  assert.equal(snabbLobbyArtifact('still', 'toString'), null);
  const finish = async f => { let result; for (let call = 0; call < 100 && !result?.done; call += 1) result = await run(f, { budgetMs: 50 }); assert.equal(result.done, true); return result; };
  for (const [stillType, artifact] of [['image/jpeg', 'lobby-still.jpg'], ['image/png', 'lobby-still.png']]) {
    const d = withLobby(withPassning(syntheticDelivery()), value => value, { stillType });
    const plan = planSnabbImport(planInput(d));
    assert.deepEqual([snabbLobbyMedia(d.lobbymedia, plan).still.artifact, snabbLobbyMedia(d.lobbymedia, plan).still.contentType], [artifact, stillType]);
    // En PNG under JPEG:s namn (eller tvärtom) är ogiltig: typen och ändelsen hör ihop.
    const other = stillType === 'image/png' ? 'lobby-still.jpg' : 'lobby-still.png';
    assert.match(snabbLobbyMedia({ ...d.lobbymedia, still: { ...d.lobbymedia.still, artifact: other } }, plan).warning, /ogiltiga filer/);
    const f = await fixture(t, d);
    const result = await finish(f);
    assert.equal(result.counts.lobby, 1, `${stillType}: ${result.warnings.join(' | ')}`);
    const saved = (await f.project()).value, dealer = saved.dealers.find(row => row.id === DEALER.id);
    const still = saved.layerAssets.find(row => row.id === dealer.lobby.still);
    assert.deepEqual([still.contentType, still.sha256], [stillType, d.lobbymedia.still.sha256]);
  }
});

// Till bord / Från bord på grön skärm (snabbläget, tillbord.mjs): 16:9 i dealerplanets inramning. Sedan capability v54 läggs
// de in med dealerns gröna nyckel och binds som fackstandard, i ett eget steg som aldrig stoppar dealern.
function withGreen(d) {
  for (const [situation, startPose, endPose] of [['enter', 'TOM', 'VILA'], ['exit', 'VILA', 'TOM']]) {
    const file = `snabb_scen_${situation}_01.mp4`, rel = `scen/${file}`, bytes = mp4(rel);
    d.files.set(rel, bytes);
    d.klippkarta.clips.push({ file, folder: 'scen', slotId: `transition.scene/${situation}`, eventId: 'transition.scene', situation, kind: 'transition', startPose, endPose,
      role: 'standard', plane: 'dealer', width: 1920, height: 1080, fullScene: false, frivillig: true, sha256: hash(bytes), size: bytes.length, frames: 120, fps: 24, hasAudio: false });
    d.leverans.klipp.push({ rel, sha256: hash(bytes), size: bytes.length, artifact: `${hash(bytes)}.mp4` });
  }
  d.klippkarta.counts.clips = d.klippkarta.clips.length;
  return d;
}
const GREEN_KEY = { mode: 'green-screen', threshold: 0.23, softness: 0.15, despill: 0 };

test('planen: till bord och från bord på grön skärm planeras för sig med dealerns gröna nyckel; ett stående dealerplansklipp laddas inte upp', () => {
  const plan0 = planSnabbImport(planInput(syntheticDelivery())), plan = planSnabbImport(planInput(withGreen(syntheticDelivery())));
  assert.equal(plan.items.length, plan0.items.length, 'resten av dealern är densamma');
  assert.deepEqual(plan.scene.map(item => [item.classification.situation, item.rel]), [['enter', 'scen/snabb_scen_enter_01.mp4'], ['exit', 'scen/snabb_scen_exit_01.mp4']]);
  for (const item of plan.scene) {
    assert.deepEqual(item.classification.compositing, GREEN_KEY);
    assert.equal(item.classification.eventId, 'transition.scene'); assert.equal(item.classification.startPose, undefined, 'ingen poskedja');
  }
  assert.ok(!plan.warnings.some(text => /snabb_scen_(enter|exit)_01/.test(text)), plan.warnings.join(' | '));
  assert.ok(plan.warnings.some(text => /snabb_scen_enter_plan\.mp4: dealerplansversion/.test(text)), 'det stående klippet laddas inte upp');
});

test('importen: till bord och från bord på grön skärm läggs in med nyckeln och binds som fackstandard; en äldre spelmotor ger en varning och dealern blir klar ändå', async t => {
  const f = await fixture(t, withPassning(withGreen(syntheticDelivery())));
  let last; for (let i = 0; i < 40 && !last?.done; i += 1) last = await run(f, { budgetMs: 1000 });
  assert.equal(last.done, true, JSON.stringify(last));
  const rows = await f.raw.listMedia({ limit: 5000 });
  const scenes = rows.filter(row => row.classification.eventId === 'transition.scene' && row.classification.compositing?.mode === 'green-screen');
  assert.equal(scenes.length, 2);
  for (const row of scenes) assert.ok(row.mediaTiming, 'speltiden är mätt');
  const project = (await f.project()).value;
  const line = project.lines.find(row => row.dealerId === DEALER.id && row.eventId === 'transition.scene');
  for (const situation of ['enter', 'exit']) {
    const bound = line.variants.find(row => row.id === `${DEALER.id}.transition.scene.slot.${situation}`);
    assert.equal(bound.videoGenerationId, scenes.find(row => row.classification.situation === situation).id, situation);
  }
  const again = await run(f);
  assert.equal(again.done, true); assert.match(again.summary, /inget nytt att skriva/);
  // En spelmotor före v54: posten nekas, dealern blir ändå klar, och varningen säger vad som händer.
  const old = await fixture(t, withPassning(withGreen(syntheticDelivery())), { engine: 53 });
  let result; for (let i = 0; i < 40 && !result?.done; i += 1) result = await run(old, { budgetMs: 1000 });
  assert.equal(result.done, true, JSON.stringify(result));
  assert.ok(result.warnings.some(text => /Till bord och från bord läggs in när spelservern är uppdaterad/.test(text)), result.warnings.join(' | '));
  assert.equal((await old.raw.listMedia({ limit: 5000 })).filter(row => row.classification.eventId === 'transition.scene' && row.classification.compositing?.mode === 'green-screen').length, 0);
});

// Vilosekvensen (Kevins viktade urval för alla dealers, 2026-11-07): workerns vila.json bär rotation och varje rads plats
// (vikt, fas, huvud, lugn), och importen gör vilopolicyns rotation av dem. Väntbiten spelas bara medan spelaren bestämmer sig.
test('vilosekvensen: vila.json med rotation planeras med varje rads plats, och en felaktig plats nekas', () => {
  const plan = planSnabbImport(planInput(syntheticSnabbDelivery(DEALER, { vilosekvens: true })));
  assert.deepEqual(plan.rotation, { base: { weight: 30 } });
  const byKey = new Map(plan.items.map(item => [item.key, item]));
  assert.deepEqual(plan.variants, ['vila:snabb_vila_blick_01.mp4', 'vila:snabb_vila_ler_01.mp4', 'vila:snabb_vila_vantbit-1_01.mp4']);
  assert.deepEqual(byKey.get('vila:snabb_vila_blick_01.mp4').rotation, { weight: 8, phase: 'any', head: true, calm: false });
  assert.deepEqual(byKey.get('vila:snabb_vila_vantbit-1_01.mp4').rotation, { weight: 10, phase: 'decide', head: false, calm: true });
  assert.equal(byKey.get('vila:snabb_vila_vantbit-1_01.mp4').frames, 25);
  assert.equal(Object.hasOwn(byKey.get('vila:snabb_vila_ler_01.mp4'), 'rotation'), false, 'en manuell rad står utanför sekvensen');
  // Utan rotation överst (en leverans från före sekvensen) är planen som förut.
  assert.equal(planSnabbImport(planInput(syntheticSnabbDelivery())).rotation, null);
  const tamper = change => { const d = syntheticSnabbDelivery(DEALER, { vilosekvens: true }); change(d.vila); return planInput(d); };
  refused(() => planSnabbImport(tamper(v => { v.variants[2].rotation = { weight: 10, phase: 'decide', head: true, calm: true }; })), /huvudrörelse har fasen any/);
  refused(() => planSnabbImport(tamper(v => { v.variants[0].rotation.weight = 0; })), /rotation ska vara \{weight 1–100/);
  refused(() => planSnabbImport(tamper(v => { v.rotation = { base: { weight: 30, extra: 1 } }; })), /grundloopens vikt i vilosekvensen/);
  // Fasen är data: samma rad i fasen bets är en giltig plats.
  assert.ok(planSnabbImport(tamper(v => { v.variants[2].rotation.phase = 'bets'; })).rotation);
});

test('vilosekvensen: importen gör vilopolicyn till en rotation (manuella utanför), och en tidigare dealer utan sekvens får den med nästa leverans', async t => {
  const finish = async (f, options = {}) => { let result; for (let call = 0; call < 200 && !result?.done; call += 1) result = await run(f, { budgetMs: 50, ...options }); assert.equal(result.done, true); return result; };
  const f = await fixture(t, withPassning(syntheticSnabbDelivery(DEALER, { vilosekvens: true })));
  await finish(f);
  const plan = planSnabbImport(planInput(f.d)), id = key => snabbMediaId(plan.items.find(item => item.key === key));
  const policy = (await f.project()).value.dealerIdlePolicies.find(row => row.dealerId === DEALER.id).policy;
  const base = id(plan.bases[0]), blick = id('vila:snabb_vila_blick_01.mp4'), vantbit = id('vila:snabb_vila_vantbit-1_01.mp4');
  assert.deepEqual(policy.base, [{ videoId: base, weight: 100, durationMs: 2000 }]);
  assert.deepEqual(policy.variants.map(row => [row.videoId, row.use, row.automatic, row.durationMs]), [[blick, 'rotation', null, 1500], [vantbit, 'rotation', null, 1042]]);
  assert.deepEqual(policy.rotation.clips, [
    { videoId: base, phase: 'any', from: 'rest', to: 'rest', weight: 30, head: false, calm: true },
    { videoId: blick, phase: 'any', from: 'rest', to: 'rest', weight: 8, head: true, calm: false },
    { videoId: vantbit, phase: 'decide', from: 'rest', to: 'rest', weight: 10, head: false, calm: true }]);
  // Den manuella kandidaten är registrerad i Admin men står inte i policyn (spelas aldrig av sig själv).
  assert.ok((await f.raw.listMedia({ limit: 5000 })).some(row => row.id === id('vila:snabb_vila_ler_01.mp4')));
  // Omkörning: samma policy, inget skrivs.
  const revision = (await f.project()).revision;
  assert.match((await run(f)).summary, /inget nytt att skriva/);
  assert.equal((await f.project()).revision, revision);

  // En dealer importerad före sekvensen (grundloop plus schemalagda varianter) får den när en leverans med sekvensen kommer.
  const g = await fixture(t);
  await finish(g);
  assert.equal(Object.hasOwn((await g.project()).value.dealerIdlePolicies.find(row => row.dealerId === DEALER.id).policy, 'rotation'), false);
  g.deliver(withPassning(syntheticSnabbDelivery(DEALER, { vilosekvens: true })));
  await finish(g);
  const after = (await g.project()).value.dealerIdlePolicies.find(row => row.dealerId === DEALER.id).policy;
  assert.deepEqual(after.rotation.clips.map(row => [row.videoId, row.phase, row.weight]), [[base, 'any', 30], [blick, 'any', 8], [vantbit, 'decide', 10]]);
  assert.deepEqual(after.variants.map(row => row.use), ['rotation', 'rotation']);
});

test('ankarbilderna: ett klipp med ankrad: true får det i anteckningen, och planen bär klippkartans ankare', () => {
  const d = syntheticDelivery(), plan0 = planSnabbImport(planInput(d));
  assert.equal(plan0.ankare, null);
  const pos1i = d.klippkarta.clips.find(c => c.file === 'snabb_1_i.mp4');
  pos1i.ankrad = true;
  d.klippkarta.ankare = { schema: 'snabb-ankare/1', version: 1, ankrade: 1, vila: { fil: 'ankare/snabb_vila.png', sha256: 'a'.repeat(64) }, redo: { fil: 'ankare/snabb_redo.png', sha256: 'b'.repeat(64) } };
  const plan = planSnabbImport(planInput(d)), byKey = new Map(plan.items.map(item => [item.key, item]));
  assert.match(byKey.get('clip:snabb_1_i.mp4').classification.notes, /Ankrad: börjar och slutar i dealerns ankarbild\.$/);
  assert.doesNotMatch(byKey.get('clip:snabb_1_v.mp4').classification.notes, /Ankrad/);
  assert.deepEqual([plan.ankare.ankrade, plan.ankare.redo.fil], [1, 'ankare/snabb_redo.png']);
});
