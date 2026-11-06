import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createPglitePool } from '../../../../test/fixtures/pglite-pool.mjs';
import { planStudioMigrations, applyStudioMigrations } from '../../../../ops/neon-studio/migrations.mjs';
import { createStudioRepository } from '../../../../packages/studio-registry/server/document-repository.mjs';
import * as documentContract from '../../../../packages/studio-registry/server/document-contract.mjs';
import { studioJobBlobKey } from '../../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { createEmptyProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { registeredFilmedProfile } from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import { filmedTakePlacement } from '../../../../packages/presentation/contracts/filmed-bank-bindings.mjs';
import { speechSlotEventId, speechSlotStandard } from '../../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { NATIVE_ROOM_SPEECH_SLOTS } from '../../../../packages/presentation/contracts/native-room-game-budget.mjs';
import { ownDealerIdle } from '../../../../packages/presentation/runtime/registered-idle.mjs';
import { presentationCapabilitiesForVersion } from '../../../../packages/presentation/capability-contract.mjs';
import { createSavedGamePolicy } from '../../../../packages/presentation/server/saved-game-policy.mjs';
import { createStudioProjectBindings } from '../../../../packages/presentation/server/studio-project-bindings.mjs';
import { wrapNativePresentationRepository } from '../../lib/presentation-runtime-readiness.mjs';
import { createNativePresentationMutationTransaction } from '../../lib/studio-native-runtime.mjs';
import { createSnabbImport, planSnabbImport, snabbMediaId, SnabbImportError } from '../../lib/dealers/snabb-import.mjs';

// Snabbimporten (dealerns del av robot-import.mjs) på riktig PostgreSQL-SQL (PGlite med Studios migreringar) och
// Admins egna serverfunktioner. Syntetisk leverans med små byte-klipp; ingen Neon, ingen Blob, inget nätverk.
const scope = { environment: 'snabb-import-test', workspaceId: 'isolated' };
const JOB = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const DEALER = Object.freeze({ id: 'snabbtest', label: 'Snabbtest' });
const paow = registeredFilmedProfile('paow');
const hash = value => createHash('sha256').update(value).digest('hex');
const mp4 = rel => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.from(`syntetiskt klipp ${rel}`)]);

/** En leverans som workerns leverans.mjs skriver den: klippkarta, vila, profil, manifest och varje klipp per rel. */
function syntheticDelivery() {
  const files = new Map(), v3 = new Set();
  const add = rel => { const bytes = mp4(rel); files.set(rel, bytes); return { sha256: hash(bytes), size: bytes.length }; };
  const clips = [], takeSha = new Map();
  for (const take of paow.takes) {
    const slot = filmedTakePlacement(take), file = `snabb_${take.key.replace(':', '_')}.mp4`, bytes = add(`admin_export/klipp/${file}`);
    takeSha.set(take.key, bytes.sha256);
    clips.push({ file, slotId: `${slot.eventId}/${slot.situation}`, eventId: slot.eventId, situation: slot.situation, kind: 'action', startPose: take.startPose, endPose: take.endPose,
      takeKey: take.key, target: take.target, variant: take.variant || 'base', ...bytes, frames: take.frames, fps: 24, hasAudio: false });
  }
  for (const [situation, startPose, endPose, file] of [['to-shoe', 'VILA', 'REDO', 'snabb_vila_till_redo.mp4'], ['from-shoe', 'REDO', 'VILA', 'snabb_redo_till_vila.mp4']]) {
    clips.push({ file, slotId: `transition.shoe/${situation}`, eventId: 'transition.shoe', situation, kind: 'transition', startPose, endPose, ...add(`admin_export/klipp/${file}`), frames: 30, fps: 24 });
  }
  const idle = (file, extra) => ({ file, folder: 'vila', slotId: 'idle.ready/', eventId: 'idle.ready', situation: '', kind: 'idle', startPose: 'VILA', endPose: 'VILA', ...add(`vila/${file}`), fps: 24, ...extra });
  clips.push(idle('snabb_vila_andning_01.mp4', { frames: 48, role: 'standard', v3Manifest: 'vila/snabb_vila_andning_01.mp4.v3.json' }));
  v3.add('vila/snabb_vila_andning_01.mp4');
  clips.push(idle('snabb_vila_blick_01.mp4', { frames: 36, role: 'variant', behaviour: true }));
  clips.push(idle('snabb_vila_ler_01.mp4', { frames: 30, role: 'variant', behaviour: true }));
  // Helscen: dealerplansversionen (grön, 1080×1920) laddas inte upp; helscensklippet 1920×1080 gör det.
  clips.push({ file: 'snabb_scen_enter_plan.mp4', slotId: 'transition.scene/enter', eventId: 'transition.scene', situation: 'enter', kind: 'transition', startPose: 'TOM', endPose: 'VILA',
    fullScene: false, width: 1080, height: 1920, ...add('admin_export/klipp/snabb_scen_enter_plan.mp4'), frames: 72, fps: 24 });
  clips.push({ file: 'snabb_scen_exit_full.mp4', folder: 'scen', slotId: 'transition.scene/exit', eventId: 'transition.scene', situation: 'exit', kind: 'transition', startPose: 'VILA', endPose: 'TOM',
    fullScene: true, width: 1920, height: 1080, ...add('scen/snabb_scen_exit_full.mp4'), frames: 72, fps: 24 });
  const gesture = { file: 'snabb_gest_mun_01.mp4', ...add('gest/snabb_gest_mun_01.mp4'), frames: 48, fps: 24, hasAudio: false, kind: 'speech', silentGesture: true };
  const speechSlots = NATIVE_ROOM_SPEECH_SLOTS.map(situation => {
    const eventId = speechSlotEventId(situation);
    return { slotId: `${eventId}/${situation}`, eventId, situation, lineId: situation, file: gesture.file, sha256: gesture.sha256, role: 'standard',
      classification: { label: gesture.file, notes: 'Tyst gest, platshållare.', dealerId: DEALER.id, kind: 'speech', eventId, situation, role: 'standard', playback: 'once', silentGesture: true } };
  });
  const filmedProfile = { version: paow.version, id: 'factory-snabb-0001', game: paow.game, derivedFrom: paow.id, plane: paow.plane, card: paow.card, positions: paow.positions, tracks: paow.tracks,
    takes: paow.takes.map(take => ({ ...take, sha256: takeSha.get(take.key), repositoryPath: `dealer-factory/snabb/snabb_${take.key.replace(':', '_')}.mp4` })) };
  const klippkarta = { schemaVersion: 1, dealer: 'snabb', adminDealerId: DEALER.id, profileId: filmedProfile.id, derivedFrom: paow.id, counts: { clips: clips.length, behaviours: 2 },
    vila: ['snabb_vila_andning_01.mp4'], behaviours: ['vila/snabb_vila_blick_01.mp4', 'vila/snabb_vila_ler_01.mp4'], clips, gesture, speechSlots };
  const vila = { schemaVersion: 1, dealer: 'snabb', variants: [
    { file: 'snabb_vila_blick_01.mp4', description: 'Blickar åt sidan', use: 'automatic', automatic: { averageEveryMs: 45000, jitterMs: 15000, cooldownMs: 30000, maxPerMinute: 1 } },
    { file: 'snabb_vila_ler_01.mp4', use: 'manual' }] };
  const dealerManifest = { tool: 'dealer-factory 1.7.0' };
  const leverans = { schema: 'snabb-leverans/1', namn: 'snabb', prov: false,
    json: [['klippkarta.json', 'klippkarta.json'], ['vila.json', 'vila.json'], ['admin_export/filmed_profile.json', 'filmed-profile.json'], ['dealer_manifest.json', 'dealer-manifest.json']].map(([rel, artifact]) => ({ rel, artifact })),
    klipp: [...files].sort(([a], [b]) => a.localeCompare(b)).map(([rel, bytes]) => ({ rel, sha256: hash(bytes), size: bytes.length, artifact: `${hash(bytes)}.mp4`, ...(v3.has(rel) ? { v3: `${hash(bytes)}.v3.json` } : {}) })) };
  return { files, leverans, klippkarta, vila, filmedProfile, dealerManifest };
}
const planInput = d => ({ dealer: DEALER, leverans: d.leverans, klippkarta: d.klippkarta, vila: d.vila, filmedProfile: d.filmedProfile, dealerManifest: d.dealerManifest });
const refused = (work, pattern) => assert.throws(work, error => error instanceof SnabbImportError && error.code === 'studio_snabb_import_invalid' && pattern.test(error.detail), String(pattern));

/** Jobbets mapp i privat Blob (createStudioJobBlob.get): leverans.json, JSON-filerna och klippen som <sha256>.mp4. */
function fakeJobBlob(d) {
  const store = new Map(), put = (name, bytes) => store.set(studioJobBlobKey(JOB, `artifacts/${name}`), Buffer.from(bytes));
  put('leverans.json', JSON.stringify(d.leverans));
  put('klippkarta.json', JSON.stringify(d.klippkarta)); put('vila.json', JSON.stringify(d.vila));
  put('filmed-profile.json', JSON.stringify(d.filmedProfile)); put('dealer-manifest.json', JSON.stringify(d.dealerManifest));
  for (const bytes of d.files.values()) put(`${hash(bytes)}.mp4`, bytes);
  return { store, async get(key) { const bytes = store.get(key); return bytes ? { stream: new Response(bytes).body, size: bytes.length, contentType: 'application/octet-stream' } : null; } };
}

async function fixture(t, d = syntheticDelivery()) {
  const pool = await createPglitePool(); t.after(() => pool.end());
  const migrations = await planStudioMigrations({ pool }); await applyStudioMigrations({ pool, expectedTarget: migrations.target, confirm: true });
  const raw = createStudioRepository({ pool, scope });
  await raw.initializeDocument('project', { value: createEmptyProject(), actor: 'fixture' });
  await raw.initializeDocument('administration', { value: { rooms: [] }, actor: 'fixture' });
  // Klockan går en tick per kapabilitetsfråga (varje skrivning frågar spelmotorn), så budgeten mäts i skrivningar.
  const clock = { t: 0 };
  const repository = wrapNativePresentationRepository(raw, { env: { CROUPIER_BACKEND_ORIGIN: 'https://render.example.invalid' },
    fetchImpl: async (_url, { headers }) => { clock.t += 1; return Response.json(presentationCapabilitiesForVersion(Number(headers['X-Presentation-Capability-Version'] ?? 2))); } });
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
      assert.equal(contentType, 'video/mp4'); assert.equal(bytes.length, size); assert.equal(hash(bytes), sha256);
      blobs.set(pathname, Buffer.from(bytes));
    },
    async get(record) { return new Response(null, { status: blobs.get(record.pathname) && hash(blobs.get(record.pathname)) === record.sha256 ? 200 : 404 }); },
  };
  const runtime = { repository, gamePolicy, mutationTransaction, videoRegistry, validateProjectBindings: createStudioProjectBindings({ videoRegistry }),
    inspectMediaTiming, config: { scope }, movingSpeechDealers: () => [] };
  const jobBlob = fakeJobBlob(d);
  const importer = createSnabbImport({ runtime, jobBlob, now: () => clock.t, env: {}, privateMedia });
  const journal = async () => (await pool.query("SELECT action,actor FROM croupier_studio.audit_events WHERE environment_id=$1 AND action<>'initialize_document' ORDER BY at", [scope.environment])).rows;
  return { d, raw, importer, jobBlob, blobs, measured, journal, clock, project: async () => (await raw.readDocument('project')) };
}
const run = (f, options = {}) => f.importer.run({ leveransJobId: JOB, dealer: DEALER, actor: 'Admin', ...options });

test('planen: grundloop, vilovarianter, sko, givbank, tysta gester och helscen ur klippkartan, varje klipp mot sin artefakt', () => {
  const d = syntheticDelivery(), plan = planSnabbImport(planInput(d));
  const byKey = new Map(plan.items.map(item => [item.key, item]));
  assert.equal(plan.items.length, paow.takes.length + 2 + 1 + 3 + NATIVE_ROOM_SPEECH_SLOTS.length);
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
  assert.deepEqual(plan.identityFit, { schemaVersion: 1, plane: paow.plane, lead: 0, cuts: [], fits: [[1, 0, 0]] });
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
  const error = (() => { try { planSnabbImport(tamper(d => { d.klippkarta.clips[0].sha256 = 'x'; })); } catch (caught) { return caught; } })();
  assert.equal(error.code, 'studio_snabb_import_invalid'); assert.equal(error.statusCode, 422); assert.ok(!/at |\.mjs/.test(error.detail));
});

test('provkörningen läser och simulerar allt men skriver ingenting', async t => {
  const f = await fixture(t), before = await f.project();
  const result = await run(f, { dryRun: true });
  assert.equal(result.done, true); assert.equal(result.phase, 'klar'); assert.match(result.summary, /^Provkörning: /);
  const items = planSnabbImport(planInput(f.d)).items.length;
  assert.deepEqual(result.counts, { klipp: items, dealer: 1, nyaKlipp: items, matta: items, landningar: 1, projekt: 1, passade: items - 1, kvar: 0 });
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
  const phases = [], order = ['dealer', 'clips', 'timing', 'bindings', 'fit', 'klar'];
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
  assert.equal(dealer.filmedProfile.kind, 'copy'); assert.equal(dealer.filmedProfile.base, paow.id);
  const records = await f.raw.listMedia({ limit: 5000 });
  assert.equal(records.length, plan.items.length);
  for (const item of plan.items) {
    const record = records.find(row => row.id === snabbMediaId(item));
    assert.ok(record, item.key);
    assert.equal(record.sha256, item.sha256); assert.equal(record.pathname, `croupier/media/dealers/${DEALER.id}/review/uploads/${record.id}/${item.sha256}.mp4`);
    assert.equal(record.mediaTiming.video.frameCount, item.frames);
    assert.equal(Boolean(record.classification.sourceFit), item.key !== 'clip:snabb_scen_exit_full.mp4', item.key);
    if (record.classification.sourceFit) assert.deepEqual(record.classification.sourceFit, plan.identityFit);
    assert.deepEqual(f.blobs.get(record.pathname), f.d.files.get(item.rel));
  }
  const inventory = { videos: records.map(row => ({ ...row, dealer: row.classification.dealerId, bytes: row.size, available: true, integrity: 'verified' })) };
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
  for (const take of paow.takes.filter(row => !row.variant)) {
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
  assert.deepEqual(again.counts, { klipp: plan.items.length, dealer: 0, nyaKlipp: 0, matta: 0, landningar: 0, projekt: 0, passade: 0, kvar: 0 });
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
