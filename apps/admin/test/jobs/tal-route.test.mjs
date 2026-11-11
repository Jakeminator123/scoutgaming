// Talets vägar (apps/admin/lib/tal-route.mjs genom studio-jobs-api.mjs): en knapp köar talbanken och replikerna eller bara
// replikerna, alltid med dealerns egen röst ur talprofilen; bara jobbtjänsten med servernyckeln får underlaget och lämnar de
// färdiga klippen, som registreras, mäts, godkänns och kopplas i talfacken utan att ett språks standarder blandar röster.
// Projektet, mediaregistret och kön är i minnet; kontrakten (projekt, talfack, inspelat tal) är repots egna. Inget nät.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createStudioJobsApi } from '../../lib/studio-jobs-api.mjs';
import { StudioStorageError } from '../../../../packages/studio-registry/server/document-contract.mjs';
import { replikMediaId, replikMediaPath } from '../../../../packages/studio-registry/server/repliker-contract.mjs';
import { addDealer, createSeedProject, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { bindSpeechSlotStandard, speechSlotEventId, speechSlotStandard } from '../../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { RECORDED_LINE_IDS, RECORDED_LINE_TEXTS } from '../../../../packages/presentation/contracts/recorded-line-texts.mjs';
import { notesVoice, takeNotes } from '../../../../packages/presentation/contracts/recorded-take-voice.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const origin = 'https://studio.example.invalid', scope = { environment: 'jobs-test', workspaceId: 'isolated' };
const config = { scope, apiBase: '/admin-app/api/admin', authBase: '/admin-app/api/auth', allowedOrigins: ['https://public.example.invalid', origin], publicHosts: ['public.example.invalid', 'studio.example.invalid'] };
const TOKEN = 't'.repeat(48), JOB = '6f1c2b3a-4d5e-4f60-8a71-000000000a01', BANK_JOB = '6f1c2b3a-4d5e-4f60-8a71-000000000a02', DEALER = 'linnea';
const VILA = '00000000-0000-4000-8000-000000000001', GIV = '00000000-0000-4000-8000-000000000002';
const VOICE = { provider: 'elevenlabs', voiceId: 'LinneaVoice0000000001', modelId: 'eleven_multilingual_v2' };
const OLD = { provider: 'elevenlabs', voiceId: 'SomeOtherVoice0000001', modelId: 'eleven_multilingual_v2' };
const compositing = { mode: 'green-screen', threshold: .23, softness: .15, despill: 0 };
const clip = (id, eventId, kind) => { const bytes = Buffer.from(`clip-${id}`); return { id, sha256: sha(bytes), size: bytes.length, contentType: 'video/mp4', revision: 'm1',
  pathname: `croupier/media/dealers/${DEALER}/review/uploads/${id}/${sha(bytes)}.mp4`,
  classification: { dealerId: DEALER, eventId, kind, role: 'standard', situation: '', label: eventId, notes: '', playback: 'once', compositing } }; };
const takeBytes = line => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.from(`bakad replik ${line}`)]);
const delivered = (line, sprak = 'sv') => ({ replik: line, text: RECORDED_LINE_TEXTS[sprak][line], sha256: sha(takeBytes(line)), size: takeBytes(line).length, rutor: 72 });
const bankOf = (jobId = null, enabled = true) => ({ schemaVersion: 1, bankHash: 'a'.repeat(64), sourceSetSha256: 'b'.repeat(64), enabled, jobId, builtAtMs: 1,
  record: { provider: 'vercel-blob', pathname: `croupier/media/dealers/${DEALER}/runtime/moving-bank/11111111-1111-4111-8111-111111111111/${'c'.repeat(64)}.json`, contentType: 'application/json', size: 900, sha256: 'c'.repeat(64) } });
const timingOf = record => { const n = record.classification.recordedSpeech.frameCount, endUs = Math.ceil(n * 1e6 / 24); return { schemaVersion: 1, mediaId: record.id, sha256: record.sha256, size: record.size,
  recordedSpeechIdentitySha256: 'f'.repeat(64), video: { trackId: 1, frameCount: n, fps: 24, firstPtsUs: 0, lastPtsUs: Math.round((n - 1) * 1e6 / 24), endUs }, audio: [{ trackId: 2, firstPtsUs: 0, endUs }], endUs, audioTailUs: 0 }; };
const verified = (speech, at) => { const { schemaVersion: _v, source: _s, review: _r, ...identity } = speech; return { ...speech, source: { status: 'verified-embedded-av', by: 'Personal', at, identity }, review: { status: 'approved', by: 'Talkedjan', at, identity } }; };

// En äldre godkänd tagning (en annan körning), som talfackets standard när bind är sant.
function oldTake(line, voice, n) {
  const bytes = Buffer.from(`aldre tagning ${line} ${n}`.padEnd(40, '.')), id = `0000000${n}-0000-4000-8000-0000000000aa`;
  const speech = verified({ schemaVersion: 2, sourceKind: 'embedded-mp4-av', dealerId: DEALER, lineId: line, takeId: 'take-1', language: 'sv', exactText: RECORDED_LINE_TEXTS.sv[line],
    videoSha256: sha(bytes), fps: 24, frameCount: 60, videoTrackId: 1, audioTrackId: 2, entryPose: 'VILA', exitPose: 'VILA' }, '2026-11-01T10:00:00.000Z');
  const record = { id, sha256: sha(bytes), size: bytes.length, contentType: 'video/mp4', revision: 'm1', pathname: `croupier/media/dealers/${DEALER}/review/uploads/${id}/${sha(bytes)}.mp4`,
    classification: { dealerId: DEALER, kind: 'speech', eventId: speechSlotEventId(line), situation: line, role: 'alternative', playback: 'once', label: line, notes: takeNotes(speech.exactText, voice), compositing, recordedSpeech: speech } };
  return { ...record, mediaTiming: timingOf(record) };
}

// The dealer's saved shoe transitions (the slot standards of transition.shoe); TO sorts before the idle clip, FROM after all.
const TO = '00000000-0000-4000-8000-000000000000', FROM = '00000000-0000-4000-8000-0000000000f0';
const shoeClip = (id, situation) => { const row = clip(id, 'transition.shoe', 'action'); row.classification.situation = situation; return row; };

// The dealer's GPU-plats: Maud's place (the reference for a new one) and the dealer's own in the variable, as in production
// before a row exists. ENGINE is the engine's origin that a new place calls back to.
const ENGINE = 'https://engine.example.invalid';
const profile = (dealerId, endpointId) => ({ id: dealerId, label: dealerId, dealerId, endpointId, releaseDigest: 'e'.repeat(64), bankHash: 'document' });
const gpu = profiles => ({ CROUPIER_STUDIO_MOVING_DRIFT_API: '1', CROUPIER_STUDIO_MOVING_DRIFT_PROFILES: JSON.stringify(profiles), CROUPIER_BACKEND_ORIGIN: ENGINE });
const MAUD = profile('maud', 'endpointmaud01'), OWN = 'endpointlinnea0';
const GPU = gpu([MAUD, profile(DEALER, OWN)]);

function fixture({ voice = VOICE, bank = null, job = {}, old = [], busy = false, shoe = false, env = GPU, row = null, active = [] } = {}) {
  let project = addDealer(createSeedProject(), DEALER, 'Linnea');
  const idle = project.lines.find(row => row.dealerId === DEALER && row.eventId === 'idle.ready');
  idle.variants.find(row => row.id === idle.baselineVariantId).videoGenerationId = VILA;
  const media = new Map([clip(VILA, 'idle.ready', 'idle'), clip(GIV, 'deal.dealer', 'action'), ...(shoe ? [shoeClip(TO, 'to-shoe'), shoeClip(FROM, 'from-shoe')] : []), ...old].map(row => [row.id, row]));
  if (shoe) {
    const line = project.lines.find(row => row.dealerId === DEALER && row.eventId === 'transition.shoe');
    for (const [situation, id] of [['to-shoe', TO], ['from-shoe', FROM]]) line.variants.push({ ...structuredClone(line.variants[0]), id: `${DEALER}.transition.shoe.slot.${situation}`, videoGenerationId: id });
  }
  for (const row of old) project = bindSpeechSlotStandard(project, { dealerId: DEALER, eventId: row.classification.eventId, situation: row.classification.situation, videoId: row.id });
  const dealerPatch = { ...(voice ? { speechProfile: { schemaVersion: 2, state: 'preparation', voice, reference: null } } : {}), ...(bank ? { movingSpeech: bank } : {}),
    ...(row ? { movingEndpoint: { schemaVersion: 1, endpointId: row, templateId: null, jobId: null, createdAtMs: 1 } } : {}) };
  project.dealers = project.dealers.map(row => (row.id === DEALER ? { ...row, ...dealerPatch } : row));
  project = validateProject(project);
  const objects = new Map(), saves = [], queued = [], measured = [];
  let ids = 0, running = true;
  const jobRow = { id: JOB, kind: 'repliker', status: 'running', cancelRequestedAt: null, createdBy: 'Personal', payload: { dealerId: DEALER, sprak: 'sv', endpointId: null, efter: null }, ...job };
  const store = {
    async ready() { return true; },
    async get(id) { return id === JOB ? { ...structuredClone(jobRow), status: running ? jobRow.status : 'cancelled' } : null; },
    async activeDealers(kinds) { assert.deepEqual(kinds, ['talplats']); return [...active]; },
    async enqueueDealerJobs(entries, options) {
      if (busy) throw new StudioStorageError(busy === true ? 'studio_job_busy' : busy, 409);
      queued.push({ entries: structuredClone(entries), options });
      return entries.map(entry => ({ id: entry.id, kind: entry.request.kind, status: 'queued' }));
    },
  };
  const runtime = {
    loadProject: async () => structuredClone(project),
    inventory: async () => ({ videos: [...media.values()].map(row => ({ ...structuredClone(row), dealer: DEALER, bytes: row.size, storage: 'private-blob', available: true, integrity: 'verified' })) }),
    async saveProject(next, { expectedRevision, actor }) { assert.equal(expectedRevision, project.revision); saves.push({ next, actor }); project = validateProject({ ...next, revision: `${next.revision}-x` }); },
    getMedia: async id => (media.has(id) ? structuredClone(media.get(id)) : null),
    // Som uppladdningens kontrollerade registrering: exakt sökväg och exakta bytes i lagret, sedan posten.
    async registerStored(record, { actor, stillAuthorized }) {
      const bytes = objects.get(record.pathname);
      if (!bytes) throw new StudioStorageError('studio_upload_bytes_unavailable', 503);
      if (sha(bytes) !== record.sha256 || bytes.length !== record.size) throw new StudioStorageError('studio_invalid_media_format', 415);
      assert.equal(await stillAuthorized(), true); assert.equal(actor, 'Personal');
      media.set(record.id, { ...structuredClone(record), revision: 'm1' });
      return { id: record.id, duplicate: false };
    },
    // Som Mät speltid: speltiden sparas, källan verifieras och servern godkänner den bakade tagningen.
    async measure({ id, sha256, expectedRevision, authorized }) {
      const record = media.get(id);
      assert.equal(record.sha256, sha256); assert.equal(record.revision, expectedRevision); await authorized();
      measured.push(id);
      const at = new Date(Date.UTC(2026, 10, 10, 12, 0, measured.length)).toISOString();
      const next = { ...record, revision: 'm2', classification: { ...record.classification, recordedSpeech: verified(record.classification.recordedSpeech, at) } };
      media.set(id, { ...next, mediaTiming: timingOf(next) });
      return structuredClone(media.get(id));
    },
  };
  const authorize = async () => ({ user: 'Personal', role: 'admin', scope });
  const api = createStudioJobsApi({ authorize, config, store, blob: { get: async () => null }, env: { STUDIO_WORKER_ADMIN_TOKEN: TOKEN, ...env }, tal: runtime,
    talbank: { loadProject: runtime.loadProject, inventory: runtime.inventory, mediaRecords: async () => [], saveProject: runtime.saveProject, readers: () => ({}) } });
  const call = async (path, { method = 'GET', body, headers = {} } = {}) => {
    const response = await api.handle(new Request(`${origin}/admin-app/api/jobs/${path}`, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const worker = { authorization: `Bearer ${TOKEN}` }, session = { origin, 'sec-fetch-site': 'same-origin' };
  const put = line => objects.set(replikMediaPath(DEALER, sha(takeBytes(line))), takeBytes(line));
  const post = (omfang, headers = session) => call(`tal/${DEALER}`, { method: 'POST', body: { omfang }, headers });
  const standard = line => speechSlotStandard(project, DEALER, speechSlotEventId(line), line)?.videoGenerationId ?? null;
  return { call, post, worker, session, objects, saves, queued, measured, media, put, standard, project: () => project, cancel: () => { running = false; }, newId: () => ++ids };
}

test('allt queues the talbank and then the lines, which wait for it; repliker queues the lines alone and needs a bank that is on', async () => {
  const f = fixture();
  const all = await f.post('allt');
  assert.equal(all.status, 202, JSON.stringify(all.body));
  assert.deepEqual(all.body.jobs.map(job => job.kind), ['talbank', 'repliker']);
  const [{ entries, options }] = f.queued;
  // Busy while any speech job for the dealer is queued or running, also the one creating its GPU place.
  assert.deepEqual([options.actor, options.dealerId, [...options.busyKinds].sort()], ['Personal', DEALER, ['repliker', 'talbank', 'talplats']]);
  assert.deepEqual(entries[0].request.payload.clips, [VILA, GIV].sort());
  // The lines wait for exactly the talbank queued with them, carry the language of the voice and never a voice.
  assert.deepEqual(entries[1].request.payload, { dealerId: DEALER, sprak: 'sv', endpointId: OWN, efter: entries[0].id });
  assert.equal(options.exclusiveKinds, undefined, 'a dealer with a place queues no place job');
  assert.deepEqual([entries[1].request.maxAttempts, all.body.jobs[1].id], [1, entries[1].id]);
  // Bara replikerna: ingen talbank, en avstängd talbank och en som är på.
  const none = await fixture().post('repliker');
  assert.deepEqual([none.status, none.body], [422, { error: 'studio_tal_talbank_saknas', text: 'Dealern har ingen talbank. Bygg allt i stället.' }]);
  const off = await fixture({ bank: bankOf(null, false) }).post('repliker');
  assert.deepEqual([off.status, off.body.error], [422, 'studio_tal_talbank_av']);
  const on = fixture({ bank: bankOf(), voice: { ...VOICE, language: 'en' } }), alone = await on.post('repliker');
  assert.deepEqual([alone.status, alone.body.jobs.map(job => job.kind)], [202, ['repliker']]);
  assert.deepEqual(on.queued[0].entries[0].request.payload, { dealerId: DEALER, sprak: 'en', endpointId: OWN, efter: null });
  // Bara replikerna bakas på dealerns GPU-plats: utan plats köas inget.
  const noPlace = await fixture({ bank: bankOf(), env: gpu([MAUD]) }).post('repliker');
  assert.deepEqual([noPlace.status, noPlace.body], [422, { error: 'studio_tal_plats', text: 'Dealern har ingen GPU-plats. Tryck Sätt upp tal.' }]);
});

// 11 Nov 2026, Sätt upp tal: for a dealer without a GPU-plats, allt queues the place, the talbank and the lines in one
// transaction. The talbank waits for the place (efter), the lines for the talbank; the place is a copy of Maud's.
test('allt for a dealer without a GPU-plats queues the place first, then the talbank and the lines, in one call', async () => {
  const f = fixture({ env: gpu([MAUD, profile('vera-v1', 'endpointvera01')]) });
  const all = await f.post('allt');
  assert.equal(all.status, 202, JSON.stringify(all.body));
  assert.deepEqual(all.body.jobs.map(job => job.kind), ['talplats', 'talbank', 'repliker']);
  const [{ entries: [plats, bank, lines], options }] = f.queued;
  assert.deepEqual(plats.request.payload, { dealerId: DEALER, endpointId: null, referens: 'endpointmaud01', motor: ENGINE });
  assert.deepEqual([bank.request.payload.efter, bank.request.payload.endpointId, bank.request.payload.clips], [plats.id, null, [VILA, GIV].sort()]);
  assert.deepEqual(lines.request.payload, { dealerId: DEALER, sprak: 'sv', endpointId: null, efter: bank.id });
  // One speech job per dealer and one place job in the whole environment, in the same lock as the place's own queue.
  assert.deepEqual([[...options.busyKinds].sort(), options.exclusiveKinds], [['repliker', 'talbank', 'talplats'], ['talplats']]);
  // Another dealer's place being created or removed (the same job kind): nothing is queued, in words.
  const other = await fixture({ env: gpu([MAUD]), busy: 'studio_job_busy_environment' }).post('allt');
  assert.deepEqual([other.status, other.body.error, other.body.text], [409, 'studio_tal_plats_upptagen', 'En annan dealers GPU-plats skapas eller tas bort just nu. Försök igen när det är klart.']);
});

test('Sätt upp tal says what is missing before anything is queued: the voice, the clips or the owner\'s four places', async () => {
  const refused = async options => { const f = fixture(options), answer = await f.post('allt'); return [answer.status, answer.body.error, answer.body.text, f.queued.length]; };
  const noVoice = await refused({ voice: null, env: gpu([MAUD]) });
  assert.deepEqual(noVoice, [422, 'studio_tal_rost_saknas', 'Dealern har ingen röst. Välj en röst för dealern först.', 0]);
  const bare = fixture({ env: gpu([MAUD]) }); bare.media.delete(GIV);
  assert.deepEqual((await bare.post('allt')).body, { error: 'studio_tal_underlag', text: 'Dealern saknar publicerade givklipp. Lägg till givklippen först.' });
  // Four dealers already have a place (Maud, Vera and two more): the fifth is refused before anything is written.
  const four = gpu([MAUD, profile('vera-v1', 'endpointvera01'), profile('nora', 'endpointnora01'), profile('olle', 'endpointolle01')]);
  assert.deepEqual(await refused({ env: four }), [409, 'studio_tal_plats_limit', 'Fyra dealers har redan GPU-plats. Ta bort en annan dealers plats först.', 0]);
  assert.deepEqual(await refused({ env: gpu([MAUD, profile('vera-v1', 'endpointvera01'), profile('nora', 'endpointnora01')]), active: ['olle'] }),
    [409, 'studio_tal_plats_limit', 'Fyra dealers har redan GPU-plats. Ta bort en annan dealers plats först.', 0]);
  // No drift steering or no engine origin in Admin: a sentence, nothing queued.
  assert.deepEqual((await refused({ env: {} })).slice(0, 2), [503, 'studio_tal_plats_unconfigured']);
  const { CROUPIER_BACKEND_ORIGIN: _engine, ...withoutEngine } = gpu([MAUD]);
  assert.deepEqual((await refused({ env: withoutEngine })).slice(0, 2), [503, 'studio_tal_plats_motor_missing']);
});

// 11 Nov 2026: the dealer's GPU-plats may stand only in its row (dealers[].movingEndpoint). Bygg tal builds the bank and the
// lines on that endpoint, never on the worker's default (Maud's); the variable is the reserve for a dealer without a row.
test('allt builds on the endpoint in the dealer\'s row before the variable, and on the variable\'s for a dealer without a row', async () => {
  const endpoints = async options => {
    const f = fixture(options), all = await f.post('allt');
    assert.equal(all.status, 202, JSON.stringify(all.body));
    return f.queued[0].entries.map(entry => entry.request.payload.endpointId);
  };
  const maudVera = [profile('maud', 'endpointmaud01'), profile('vera-v1', 'endpointvera01')];
  assert.deepEqual(await endpoints({ env: gpu(maudVera), row: 'endpointlinnea1' }), ['endpointlinnea1', 'endpointlinnea1'], 'only in the row');
  assert.deepEqual(await endpoints({ env: gpu([]), row: 'endpointlinnea1' }), ['endpointlinnea1', 'endpointlinnea1'], 'an empty variable');
  assert.deepEqual(await endpoints({ env: gpu([...maudVera, profile(DEALER, 'endpointlinnea2')]), row: 'endpointlinnea1' }), ['endpointlinnea1', 'endpointlinnea1'], 'the row before the variable');
  assert.deepEqual(await endpoints({ env: gpu([...maudVera, profile(DEALER, 'endpointlinnea2')]) }), ['endpointlinnea2', 'endpointlinnea2'], 'the variable without a row, as before');
  // Without a GPU-plats the bank is never built on another dealer's place: Sätt upp tal queues the place first (above).
  assert.deepEqual(await endpoints({ env: gpu(maudVera) }), [null, null, null], 'no GPU-plats: the place, then the bank and the lines without an endpoint yet');
});

// 10 Nov 2026: the bank also holds the dealer's saved shoe transitions (the opening line is said over the table's own
// opening, which begins with the reach for the shoe). The rest clip the lines are baked on stays the dealer's idle, named
// by id: never the first clip of the job's sorted list.
test('allt with saved shoe transitions queues them in the talbank, and the rest clip is still the idle', async () => {
  const f = fixture({ shoe: true }), all = await f.post('allt');
  assert.equal(all.status, 202, JSON.stringify(all.body));
  const { payload } = f.queued[0].entries[0].request;
  assert.deepEqual(payload.clips, [TO, VILA, GIV, FROM], 'sorted by id: a transition comes first');
  assert.deepEqual(payload.rest, { videoId: VILA, frame: 0 });
  assert.equal(f.queued[0].entries[1].request.payload.efter, f.queued[0].entries[0].id, 'the lines still wait for this bank');
});

test('nothing is queued without the dealer\'s own voice, while the dealer\'s speech is being built, or from another site', async () => {
  for (const [voice, code] of [[null, 'rost_saknas'], [{ provider: 'cartesia', voiceId: 'abc', modelId: 'sonic' }, 'rost_leverantor'], [{ ...VOICE, language: 'de' }, 'sprak'], [{ ...VOICE, voiceId: 'kort' }, 'rost_ogiltig']]) {
    for (const omfang of ['allt', 'repliker']) {
      const f = fixture({ voice, bank: bankOf() }), refused = await f.post(omfang);
      assert.deepEqual([refused.status, refused.body.error, f.queued.length], [422, `studio_tal_${code}`, 0], `${code} ${omfang}`);
      assert.match(refused.body.text, /^[A-ZÅÄÖ][^{}_]+\.$/, 'a plain sentence');
    }
  }
  const f = fixture({ bank: bankOf(), env: {} });
  assert.deepEqual([(await f.post('talbank')).body.error, (await f.call(`tal/${DEALER}`, { method: 'POST', body: { omfang: 'allt', rost: 'x' }, headers: f.session })).status], ['studio_tal_omfang', 422]);
  assert.deepEqual((await f.call('tal/nobody', { method: 'POST', body: { omfang: 'allt' }, headers: f.session })).body, { error: 'studio_tal_dealer', text: 'Dealern finns inte i Admin.' });
  assert.equal((await f.post('allt', { origin: 'https://evil.invalid', 'sec-fetch-site': 'cross-site' })).status, 403);
  // The read on the button route is moving speech on or off (rorligt-tal.test.mjs); without a GPU-plats it says so and writes nothing.
  assert.deepEqual((await f.call(`tal/${DEALER}`)).body, { rorligt: { lage: 'ingen-plats', hinder: '', laddas: false } });
  assert.equal(f.queued.length, 0);
  const busy = await fixture({ busy: true }).post('allt');
  assert.deepEqual([busy.status, busy.body], [409, { error: 'studio_tal_upptagen', text: 'Dealerns tal byggs redan. Vänta tills det är klart.' }]);
  // Utan givklipp nekas allt med talbankens egen mening.
  const bare = fixture(); bare.media.delete(GIV);
  assert.deepEqual((await bare.post('allt')).body, { error: 'studio_tal_underlag', text: 'Dealern saknar publicerade givklipp. Lägg till givklippen först.' });
});

test('only the job service gets the brief: the voice from the speech profile, the ten lines, the line for a spent budget and the bank; a missing voice or bank refuses in words', async () => {
  const f = fixture({ bank: bankOf() });
  for (const headers of [{}, { authorization: `Bearer ${'x'.repeat(48)}` }, f.session]) assert.equal((await f.call(`${JOB}/repliker`, { headers })).status, 401);
  const brief = await f.call(`${JOB}/repliker`, { headers: f.worker });
  assert.equal(brief.status, 200, JSON.stringify(brief.body));
  assert.deepEqual([brief.body.dealerId, brief.body.sprak, brief.body.rost, brief.body.repliker, brief.body.bank.bankHash], [DEALER, 'sv', VOICE, [...RECORDED_LINE_IDS, 'nofunds'], 'a'.repeat(64)]);
  // The dealer's GPU-plats as it is now, read when the job runs: the row before the variable, and none refuses in words.
  assert.equal(brief.body.endpointId, OWN);
  assert.equal((await fixture({ bank: bankOf(), row: 'endpointlinnea1' }).call(`${JOB}/repliker`, { headers: f.worker })).body.endpointId, 'endpointlinnea1');
  const refusedOf = async options => { const g = fixture(options); return (await g.call(`${JOB}/repliker`, { headers: g.worker })); };
  assert.deepEqual([(await refusedOf({ voice: null, bank: bankOf() })).status, (await refusedOf({ voice: null, bank: bankOf() })).body], [409, { error: 'studio_repliker_nekad', detail: 'Dealern har ingen röst. Välj en röst för dealern först.' }]);
  assert.equal((await refusedOf({})).body.detail, 'Dealern har ingen talbank. Bygg allt i stället.');
  assert.match((await refusedOf({ voice: { ...VOICE, language: 'en' }, bank: bankOf() })).body.detail, /språk ändrades/);
  // Köat efter en talbank: bara just den bankens kropp duger.
  const after = { job: { payload: { dealerId: DEALER, sprak: 'sv', endpointId: null, efter: BANK_JOB } } };
  assert.equal((await refusedOf({ ...after, bank: bankOf(BANK_JOB) })).status, 200);
  assert.match((await refusedOf({ ...after, bank: bankOf() })).body.detail, /inte längre dealerns talbank/);
  assert.equal((await refusedOf({ bank: bankOf(), job: { status: 'succeeded' } })).status, 409);
  assert.deepEqual((await refusedOf({ bank: bankOf(), env: gpu([MAUD]) })).body, { error: 'studio_repliker_nekad', detail: 'Dealern har ingen GPU-plats. Tryck Sätt upp tal på kortet Tal.' });
  // Ett fack utanför de tio vars standard har en annan röst görs om också, så att språket kan få en röst. Repliken för slut
  // budget står redan i listan och kommer aldrig två gånger.
  const extra = await refusedOf({ bank: bankOf(), old: [oldTake('greeting', OLD, 1), oldTake('farewell', VOICE, 2), oldTake('nofunds', OLD, 3)] });
  assert.deepEqual(extra.body.repliker, [...RECORDED_LINE_IDS, 'nofunds', 'greeting']);
});

test('the delivered takes are registered from the exact stored bytes, measured, approved and made standard in one save; twice writes nothing new', async () => {
  const f = fixture({ bank: bankOf() });
  for (const line of RECORDED_LINE_IDS) f.put(line);
  const body = { rost: VOICE, tagningar: RECORDED_LINE_IDS.map(line => delivered(line)) };
  const done = await f.call(`${JOB}/repliker`, { method: 'POST', body, headers: f.worker });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.deepEqual([done.body.done, done.body.halls, done.body.tagningar.map(row => [row.status, row.granskning, row.standard, row.rutor])],
    [true, {}, RECORDED_LINE_IDS.map(() => ['ny', 'approved', 'satt', 72])]);
  assert.equal(f.saves.length, 1, 'one project save for all standards'); assert.equal(f.saves[0].actor, 'Personal');
  for (const line of RECORDED_LINE_IDS) {
    const id = replikMediaId(DEALER, sha(takeBytes(line))), record = f.media.get(id), c = record.classification;
    assert.equal(f.standard(line), id);
    assert.deepEqual([c.kind, c.eventId, c.situation, c.role, c.dealerId, record.pathname], ['speech', speechSlotEventId(line), line, 'alternative', DEALER, replikMediaPath(DEALER, record.sha256)]);
    assert.deepEqual([c.recordedSpeech.takeId, c.recordedSpeech.language, c.recordedSpeech.exactText, c.recordedSpeech.frameCount], ['take-1', 'sv', RECORDED_LINE_TEXTS.sv[line], 72]);
    assert.deepEqual(notesVoice(c.notes), VOICE, 'the note carries the dealer\'s voice');
  }
  const again = await f.call(`${JOB}/repliker`, { method: 'POST', body, headers: f.worker });
  assert.deepEqual([again.status, again.body.tagningar.map(row => [row.status, row.standard]), f.saves.length, f.measured.length], [200, RECORDED_LINE_IDS.map(() => ['fanns', 'redan']), 1, 10]);
});

test('a take with other bytes, another text or no stored file is refused alone, and nothing is written for a cancelled job or a forged list', async () => {
  const f = fixture({ bank: bankOf() });
  f.put('win'); f.put('push'); f.objects.set(replikMediaPath(DEALER, sha(takeBytes('lose'))), Buffer.from('andra bytes'.padEnd(40, '.')));
  const body = { rost: VOICE, tagningar: [delivered('win'), { ...delivered('push'), text: 'Något annat.' }, delivered('lose'), { ...delivered('blackjack'), replik: 'okand' }] };
  const done = await f.call(`${JOB}/repliker`, { method: 'POST', body, headers: f.worker });
  assert.deepEqual(done.body.tagningar.map(row => [row.replik, row.status, row.fel ?? null]), [['win', 'ny', null], ['push', 'fel', 'text_avviker'], ['lose', 'fel', 'studio_invalid_media_format'], ['okand', 'fel', 'text_avviker']]);
  assert.deepEqual([f.standard('win') !== null, f.standard('push'), f.standard('lose')], [true, null, null]);
  // Filen saknas ännu i lagret: workern ombeds försöka igen, ingenting registreras.
  const missing = fixture({ bank: bankOf() }), retry = await missing.call(`${JOB}/repliker`, { method: 'POST', body: { rost: VOICE, tagningar: [delivered('win')] }, headers: missing.worker });
  assert.deepEqual([retry.status, retry.body.error, missing.media.size], [503, 'studio_repliker_retry', 2]);
  for (const forged of [{ rost: VOICE, tagningar: [] }, { rost: { ...VOICE, provider: 'cartesia' }, tagningar: [delivered('win')] }, { rost: VOICE, tagningar: [{ ...delivered('win'), pathname: 'croupier/media/dealers/astrid/x.mp4' }] }, { tagningar: [delivered('win')] }]) {
    assert.equal((await f.call(`${JOB}/repliker`, { method: 'POST', body: forged, headers: f.worker })).status, 422);
  }
  const cancelled = fixture({ bank: bankOf() }); cancelled.put('win'); cancelled.cancel();
  assert.equal((await cancelled.call(`${JOB}/repliker`, { method: 'POST', body: { rost: VOICE, tagningar: [delivered('win')] }, headers: cancelled.worker })).status, 409);
  assert.equal(cancelled.media.size, 2);
  assert.equal((await f.call(`${JOB}/repliker`, { method: 'POST', body, headers: f.session })).status, 401);
});

test('a language\'s standards never mix voices: a partial run leaves the old standards, and a full run with the dealer\'s voice takes them', async () => {
  const old = RECORDED_LINE_IDS.map((line, i) => oldTake(line, OLD, i));
  const f = fixture({ bank: bankOf(), old });
  const part = RECORDED_LINE_IDS.slice(0, 7);
  for (const line of RECORDED_LINE_IDS) f.put(line);
  const partial = await f.call(`${JOB}/repliker`, { method: 'POST', body: { rost: VOICE, tagningar: part.map(line => delivered(line)) }, headers: f.worker });
  assert.deepEqual(partial.body.tagningar.map(row => [row.status, row.granskning, row.standard]), part.map(() => ['ny', 'approved', 'hålls']));
  assert.deepEqual(partial.body.halls.sv.map(row => [row.replik, row.rost]).sort(), RECORDED_LINE_IDS.slice(7).map(line => [line, OLD.voiceId]).sort());
  assert.equal(f.saves.length, 0, 'the old standards stay');
  for (const [i, line] of RECORDED_LINE_IDS.entries()) assert.equal(f.standard(line), old[i].id);
  // De nya tagningarna heter take-2 bredvid de gamla.
  assert.equal(f.media.get(replikMediaId(DEALER, sha(takeBytes(part[0])))).classification.recordedSpeech.takeId, 'take-2');
  const full = await f.call(`${JOB}/repliker`, { method: 'POST', body: { rost: VOICE, tagningar: RECORDED_LINE_IDS.map(line => delivered(line)) }, headers: f.worker });
  assert.deepEqual([full.body.halls, full.body.tagningar.map(row => row.standard), f.saves.length], [{}, RECORDED_LINE_IDS.map(() => 'satt'), 1]);
  for (const line of RECORDED_LINE_IDS) assert.equal(f.standard(line), replikMediaId(DEALER, sha(takeBytes(line))));
  // Tagningar gjorda med en annan röst än dealerns nuvarande blir aldrig standard.
  const other = fixture({ bank: bankOf() }); other.put('win');
  const held = await other.call(`${JOB}/repliker`, { method: 'POST', body: { rost: { provider: 'elevenlabs', voiceId: OLD.voiceId, modelId: OLD.modelId }, tagningar: [delivered('win')] }, headers: other.worker });
  assert.deepEqual([held.body.tagningar[0].standard, other.saves.length, other.standard('win')], ['hålls', 0, null]);
});

// 11 Nov 2026, Pamela (Dealer V2.0): talk over the rest alone, with recorded lines and moving speech Av, for a dealer with no
// deal clips. {"klipp": "vila"} with allt builds the talbank of the rest alone; without klipp everything is as before.
test('allt with klipp vila queues a talbank of the rest alone, with or without a GPU-plats; the default still needs deal clips', async () => {
  const send = (f, body) => f.call(`tal/${DEALER}`, { method: 'POST', body, headers: f.session });
  const withPlace = fixture(); withPlace.media.delete(GIV);
  const all = await send(withPlace, { omfang: 'allt', klipp: 'vila' });
  assert.equal(all.status, 202, JSON.stringify(all.body));
  assert.deepEqual(all.body.jobs.map(job => job.kind), ['talbank', 'repliker']);
  const [bank, lines] = withPlace.queued[0].entries;
  assert.deepEqual(bank.request.payload, { dealerId: DEALER, clips: [VILA], rest: { videoId: VILA, frame: 0 }, endpointId: OWN });
  assert.deepEqual(lines.request.payload, { dealerId: DEALER, sprak: 'sv', endpointId: OWN, efter: bank.id });
  // Sätt upp tal (no GPU-plats): the place, then the talbank of the rest alone, then the lines.
  const homeless = fixture({ env: gpu([MAUD]) }); homeless.media.delete(GIV);
  const setup = await send(homeless, { klipp: 'vila', omfang: 'allt' });
  assert.equal(setup.status, 202, JSON.stringify(setup.body));
  assert.deepEqual(setup.body.jobs.map(job => job.kind), ['talplats', 'talbank', 'repliker']);
  const [plats, restBank] = homeless.queued[0].entries;
  assert.deepEqual([restBank.request.payload.clips, restBank.request.payload.efter, restBank.request.payload.endpointId], [[VILA], plats.id, null]);
  // Deal clips and shoe transitions published: the choice still takes the rest alone.
  const full = fixture({ shoe: true });
  assert.equal((await send(full, { omfang: 'allt', klipp: 'vila' })).status, 202);
  assert.deepEqual(full.queued[0].entries[0].request.payload.clips, [VILA]);
  // The rest is still required, and the sentence names the rest, not the deal clips.
  for (const env of [GPU, gpu([MAUD])]) {
    const noRest = fixture({ env }); noRest.media.delete(VILA); noRest.media.delete(GIV);
    assert.deepEqual((await send(noRest, { omfang: 'allt', klipp: 'vila' })).body, { error: 'studio_tal_underlag', text: 'Dealern saknar en publicerad vila. Lägg till vilan först.' });
    assert.equal(noRest.queued.length, 0);
  }
  // Without klipp, or with alla, a dealer without deal clips is refused as before.
  for (const body of [{ omfang: 'allt' }, { omfang: 'allt', klipp: 'alla' }]) {
    for (const env of [GPU, gpu([MAUD])]) {
      const bare = fixture({ env }); bare.media.delete(GIV);
      assert.deepEqual((await send(bare, body)).body, { error: 'studio_tal_underlag', text: 'Dealern saknar publicerade givklipp. Lägg till givklippen först.' });
    }
  }
  // klipp is only for allt and only alla or vila; another key is still refused as before.
  const f = fixture({ bank: bankOf() });
  for (const body of [{ omfang: 'repliker', klipp: 'vila' }, { omfang: 'allt', klipp: 'giv' }, { omfang: 'allt', klipp: null }, { omfang: 'allt', klipp: ['vila'] }]) {
    const refused = await send(f, body);
    assert.deepEqual([refused.status, refused.body], [422, { error: 'studio_tal_klipp', text: 'Välj alla klipp eller bara vilan, och bara när allt ska byggas.' }], JSON.stringify(body));
  }
  for (const body of [{ klipp: 'vila' }, { omfang: 'allt', klipp: 'vila', rost: 'x' }]) assert.equal((await send(f, body)).body.error, 'studio_tal_omfang', JSON.stringify(body));
  assert.equal(f.queued.length, 0);
});
