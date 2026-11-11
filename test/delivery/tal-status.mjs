import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ENGINE_VARIABLES, buildTalStatus, driftStatuses, effectiveProfiles, imageDigest,parseArgs, readNeon, readRenderVariables, readRepo, readRunpodEndpoints, readVercelVariable, renderText,
  runTalStatus, short, templateDifferences } from '../../tools/tal-status.mjs';
import { takeNotes } from '../../services/studio-worker/tools/tal-upload.mjs';

// Påhittade värden. Inget nät och ingen databas: källorna är attrapper.
const R = 'a1'.repeat(32), OLD_R = 'd4'.repeat(32), IMG = 'b2'.repeat(32), OLD_IMG = 'c3'.repeat(32), BANK = 'e5'.repeat(32), SOURCES = 'f6'.repeat(32);
const ref = digest => `ghcr.io/jakeminator123/moving-gpu-worker@sha256:${digest}`;
const T1 = '11111111-1111-4111-8111-111111111111', T2 = '22222222-2222-4222-8222-222222222222', T3 = '33333333-3333-4333-8333-333333333333';
const SECRETS = ['rp_SECRET_runpod_value', 'sk_SECRET_eleven', 'blob_SECRET_token', 'postgres://user:pw_SECRET@host/db'];
const profile = (dealerId, endpointId, extra = {}) => ({ id: dealerId, label: dealerId, dealerId, endpointId, releaseDigest: R, bankHash: 'document', ...extra });
const notes = voiceId => takeNotes('Hej och välkommen', voiceId ? { provider: 'elevenlabs', voiceId, modelId: 'eleven_multilingual_v2' } : null);
const take = (id, voiceId, extra = {}) => ({ id, classification: { dealerId: 'maud', situation: 'hello', recordedSpeech: { language: 'sv' }, notes: notes(voiceId), ...extra } });

function base() {
  const profiles = [profile('maud', 'bo8xu23swg5cmr')];
  return {
    repo: { releaseSha256: R, factoryWorkerImage: IMG, errors: [], images: [
      { digest: `sha256:${IMG}`, release: R, created: '2026-11-10T18:13:45Z', status: 'i bruk' },
      { digest: `sha256:${OLD_IMG}`, release: OLD_R, created: '2026-11-09T04:01:42Z', status: 'i bruk' }] },
    renderEngine: { image: ref(IMG), release: R, profilesJson: JSON.stringify(profiles), bankRecordsJson: '{}' },
    // Samma profiler i en annan nyckelordning: samma JSON.
    vercel: { profilesJson: JSON.stringify(profiles.map(p => Object.fromEntries(Object.entries(p).reverse()))) },
    runpod: { endpoints: [
      { id: 'bo8xu23swg5cmr', name: 'scoutgaming-moving-maud', image: ref(IMG), min: 0, max: 1, idle: 60, env: { KEY: SECRETS[0] } },
      { id: '7rc53e1qr8cefa', name: 'scoutgaming-moving-kevin-v3', image: ref(OLD_IMG), min: 0, max: 1, idle: 60 },
      { id: 'zz11yy22xx33ww', name: 'annan-tjanst', image: 'runpod/base:1.0', min: 0, max: 2, idle: 5 }] },
    runpodBalance: { balance: 41.237 },
    elevenlabs: { voices: { VoiceMaud01: { name: 'Maud', category: 'cloned' } } },
    neon: {
      project: {
        dealers: [
          { id: 'maud', speechProfile: { state: 'enabled', voice: { provider: 'elevenlabs', voiceId: 'VoiceMaud01', modelId: 'eleven_multilingual_v2', language: 'sv', settings: { apiKey: SECRETS[1] } } },
            movingSpeech: { schemaVersion: 1, bankHash: BANK, sourceSetSha256: SOURCES, enabled: true, jobId: null, builtAtMs: Date.parse('2026-11-08T12:00:00Z'),
              record: { pathname: 'croupier/media/dealers/maud/moving-bank/x.json', url: `https://blob.example/x?token=${SECRETS[2]}` } } },
          { id: 'astrid' },
        ],
        lines: [{ dealerId: 'maud', eventId: 'speak.other', variants: [
          { id: 'maud.speak.other.standard', videoGenerationId: null },
          { id: 'maud.speak.other.slot-hello', videoGenerationId: T1 },
          { id: 'maud.speak.other.slot-bye', videoGenerationId: T2 }] }],
      },
      takes: [take(T1, 'VoiceMaud01'), take(T2, 'VoiceMaud01'), take(T3, null)],
      driftRow: null, nowMs: 0,
    },
    drift: { maud: { desired: { mode: 'saving', profileId: 'maud', endsAtMs: null }, observed: { status: 'off', atMs: 1, reasonCode: null },
      admission: { allowed: true, reasonCode: null }, capabilities: { connected: true, allowedModes: ['off', 'saving'], reasonCode: null } } },
  };
}
const statusOf = (report, id, dealer = 'maud') => (dealer ? report.dealers.find(d => d.id === dealer).checks : report.global.checks).find(c => c.check === id);

test('allt stämmer: bara OK och upplysningar, avslutskod 0', () => {
  const report = buildTalStatus(base());
  assert.equal(report.exitCode, 0);
  assert.deepEqual(report.unreadable, []);
  assert.equal(report.summary.deviations, 0);
  for (const c of [...report.global.checks, ...report.dealers.flatMap(d => d.checks)]) assert.ok(['OK', 'INFO'].includes(c.status), `${c.check}: ${c.text}`);
  assert.deepEqual(report.dealers.map(d => d.id), ['maud'], 'en dealer utan röst, talbank, profil och repliker visas inte');
  assert.match(statusOf(report, 'repliker').text, /Alla 2 repliker som spelas är gjorda med talprofilens röst/);
  assert.equal(statusOf(report, 'profiler', null).status, 'OK');
});

test('kontroll 1: rösten finns hos ElevenLabs; annan leverantör är ingen avvikelse', () => {
  const missing = base(); missing.elevenlabs.voices.VoiceMaud01 = null;
  assert.equal(statusOf(buildTalStatus(missing), 'röst').status, 'AVVIKER');
  const other = base(); other.neon.project.dealers[0].speechProfile.voice.provider = 'cartesia';
  const report = buildTalStatus(other);
  assert.equal(statusOf(report, 'röst').status, 'INFO');
  assert.match(statusOf(report, 'röst').text, /cartesia/);
  const none = base(); delete none.neon.project.dealers[0].speechProfile;
  assert.equal(statusOf(buildTalStatus(none), 'röst').status, 'AVVIKER');
  assert.equal(statusOf(buildTalStatus(none), 'repliker').status, 'AVVIKER');
});

test('kontroll 2: repliker som spelas med en annan eller okänd röst är en avvikelse; ej kopplade räknas inte', () => {
  const inputs = base();
  inputs.neon.takes = [take(T1, 'AnnanRost99'), take(T2, null), take(T3, 'AnnanRost99')];
  const report = buildTalStatus(inputs);
  const c = statusOf(report, 'repliker');
  assert.equal(c.status, 'AVVIKER');
  assert.match(c.text, /^2 repliker som spelas är gjorda med en annan eller okänd röst/);
  assert.equal(report.exitCode, 1);
  const takes = report.dealers[0].facts.takes;
  assert.equal(takes.total, 3);
  assert.equal(takes.played, 2);
  const one = base(); one.neon.takes = [take(T1, 'AnnanRost99'), take(T2, 'VoiceMaud01')];
  assert.match(statusOf(buildTalStatus(one), 'repliker').text, /^1 replik som spelas är gjord med en annan/);
  const unplayed = base(); unplayed.neon.project.lines = [];
  assert.equal(statusOf(buildTalStatus(unplayed), 'repliker').status, 'OK');
});

test('kontroll 3: driftprofil kräver talbank som är på, och talbank kräver driftprofil', () => {
  const off = base(); off.neon.project.dealers[0].movingSpeech.enabled = false;
  assert.match(statusOf(buildTalStatus(off), 'talbank').text, /avstängd/);
  const none = base(); delete none.neon.project.dealers[0].movingSpeech;
  assert.equal(statusOf(buildTalStatus(none), 'talbank').status, 'AVVIKER');
  const orphan = base(); orphan.renderEngine.profilesJson = orphan.vercel.profilesJson = JSON.stringify([profile('vera', '1pt07624s5iqfg')]);
  const report = buildTalStatus(orphan);
  assert.equal(statusOf(report, 'talbank').status, 'AVVIKER');
  assert.match(statusOf(report, 'talbank').text, /ingen driftprofil/);
  assert.equal(statusOf(report, 'talbank', 'vera').status, 'AVVIKER', 'vera har profil men ingen talbank');
  const conflict = base(); conflict.renderEngine.profilesJson = conflict.vercel.profilesJson = JSON.stringify([profile('maud', 'bo8xu23swg5cmr', { bankHash: '9'.repeat(64) })]);
  assert.match(statusOf(buildTalStatus(conflict), 'talbank').text, /olika talbanker/);
  const preparing = base(); preparing.neon.project.dealers[0].speechProfile.state = 'preparation';
  assert.match(statusOf(buildTalStatus(preparing), 'talbank').text, /talprofilen är inte påslagen/);
  const envBank = base(); delete envBank.neon.project.dealers[0].movingSpeech;
  envBank.renderEngine.profilesJson = envBank.vercel.profilesJson = JSON.stringify([profile('maud', 'bo8xu23swg5cmr', { bankHash: BANK })]);
  assert.equal(statusOf(buildTalStatus(envBank), 'talbank').status, 'OK', 'en bank i Renders profil räknas');
});

test('kontroll 4: release.json = profilen = Render, och images.json = Render = endpointens image', () => {
  const render = base(); render.renderEngine.release = OLD_R;
  assert.equal(statusOf(buildTalStatus(render), 'release', null).status, 'AVVIKER');
  const prof = base(); prof.renderEngine.profilesJson = prof.vercel.profilesJson = JSON.stringify([profile('maud', 'bo8xu23swg5cmr', { releaseDigest: OLD_R })]);
  assert.match(statusOf(buildTalStatus(prof), 'release').text, new RegExp(`release ${OLD_R.slice(0, 12)}, men release\\.json har ${R.slice(0, 12)}`));
  const image = base(); image.renderEngine.image = ref(OLD_IMG);
  assert.match(statusOf(buildTalStatus(image), 'image', null).text, /Render har c3c3c3c3c3c3/);
  const factory = base(); factory.repo.factoryWorkerImage = OLD_IMG;
  assert.match(statusOf(buildTalStatus(factory), 'image', null).text, /Dealer Factory låser c3c3c3c3c3c3/);
  const unbuilt = base(); unbuilt.repo.images = unbuilt.repo.images.filter(i => i.release !== R);
  assert.match(statusOf(buildTalStatus(unbuilt), 'image', null).text, /ingen image för release/);
  const endpoint = base(); endpoint.runpod.endpoints[0].image = ref(OLD_IMG);
  assert.equal(statusOf(buildTalStatus(endpoint), 'image').status, 'AVVIKER');
  const gone = base(); gone.runpod.endpoints.shift();
  assert.match(statusOf(buildTalStatus(gone), 'image').text, /finns inte på RunPod-kontot/);
});

test('kontroll 5: Vercels profiler ska vara samma JSON som Renders', () => {
  const inputs = base(); inputs.vercel.profilesJson = JSON.stringify([profile('maud', 'zz11yy22xx33ww')]);
  assert.equal(statusOf(buildTalStatus(inputs), 'profiler', null).status, 'AVVIKER');
  const missing = base(); missing.vercel.profilesJson = null;
  assert.equal(statusOf(buildTalStatus(missing), 'profiler', null).status, 'AVVIKER');
});

test('kontroll 6: Av är en avvikelse för en dealer med talbank; upptagen bana är det inte', () => {
  const off = base(); off.drift.maud.desired.mode = 'off';
  assert.equal(statusOf(buildTalStatus(off), 'driftläge').status, 'AVVIKER');
  const closed = base(); closed.drift.maud.admission = { allowed: false, reasonCode: 'drift_runtime_unavailable' };
  assert.match(statusOf(buildTalStatus(closed), 'driftläge').text, /Sparläge, men motorn tar inte emot tal: motorn är inte ansluten/);
  const busy = base(); busy.drift.maud.admission = { allowed: false, reasonCode: 'drift_busy' };
  assert.equal(statusOf(buildTalStatus(busy), 'driftläge').status, 'OK');
  const unread = base(); unread.drift = { maud: { error: 'drift_invalid_state' } };
  assert.equal(statusOf(buildTalStatus(unread), 'driftläge').status, 'OLÄST');
  // 11 Nov 2026 (Veras flytt): Sparläge för en profil som bytt namn är en avvikelse, också när antagningen ännu säger öppen.
  const renamed = base(); renamed.drift.maud.desired.profileId = 'maud-gammal';
  const check = statusOf(buildTalStatus(renamed), 'driftläge');
  assert.deepEqual([check.status, /står på profilen maud-gammal, men dealerns profil är maud/.test(check.text)], ['AVVIKER', true]);
});

test('kontroll 7: endpoints utanför produktionen är en upplysning', () => {
  const report = buildTalStatus(base());
  const outside = statusOf(report, 'utanför', null);
  assert.equal(outside.status, 'INFO');
  assert.match(outside.text, /7rc53e1qr8cefa \(scoutgaming-moving-kevin-v3\)/);
  assert.doesNotMatch(outside.text, /zz11yy22xx33ww/, 'en endpoint med annan image är inte workerns');
});

// Dealerns GPU-plats (11 nov 2026): raden i projektet (dealers[].movingEndpoint) läses före miljövariabeln, som motorn gör.
const place = (endpointId, extra = {}) => ({ schemaVersion: 1, endpointId, templateId: null, jobId: null, createdAtMs: 1, ...extra });
const withPlace = (inputs, dealerId, value) => {
  let dealer = inputs.neon.project.dealers.find(d => d.id === dealerId);
  if (!dealer) { dealer = { id: dealerId }; inputs.neon.project.dealers.push(dealer); }
  dealer.movingEndpoint = value;
  return inputs;
};

test('kontroll 10: platsen i dealerns rad gäller före miljövariabeln, och olika endpoints är en avvikelse', () => {
  // Bara variabeln (läget i dag): en upplysning, ingen avvikelse, och profilen är variabelns.
  const today = buildTalStatus(base());
  assert.deepEqual([statusOf(today, 'plats').status, today.dealers[0].facts.profile.source], ['INFO', 'miljövariabeln']);
  assert.deepEqual(today.global.facts.places, { rows: 0, env: 1, limit: 8 });
  assert.match(renderText(today), /GPU-platser: 0 i dealernas rader, 1 bara i miljövariabeln \(högst 8\)/);
  // Samma endpoint i raden och i variabeln (flyttad in): OK, och raden är källan.
  const moved = buildTalStatus(withPlace(base(), 'maud', place('bo8xu23swg5cmr')));
  assert.equal(moved.exitCode, 0);
  assert.deepEqual([statusOf(moved, 'plats').status, moved.dealers[0].facts.profile.source], ['OK', 'dealerns rad']);
  assert.match(statusOf(moved, 'plats').text, /miljövariabeln har samma endpoint och behövs inte längre/);
  assert.match(statusOf(moved, 'release').text, /Platsen i raden följer motorns release, samma som release\.json/);
  assert.deepEqual(moved.global.facts.places, { rows: 1, env: 0, limit: 8 });
  // Olika endpoints: raden gäller (endpointen och imagen kontrolleras mot den), och skillnaden är en avvikelse.
  const differs = buildTalStatus(withPlace(base(), 'maud', place('7rc53e1qr8cefa')));
  assert.equal(differs.exitCode, 1);
  assert.equal(differs.dealers[0].facts.profile.endpointId, '7rc53e1qr8cefa');
  assert.deepEqual([statusOf(differs, 'plats').status, statusOf(differs, 'image').status], ['AVVIKER', 'AVVIKER']);
  assert.match(statusOf(differs, 'plats').text, /Dealerns rad anger endpoint 7rc53e1qr8cefa, men Renders miljövariabel anger bo8xu23swg5cmr\. Raden gäller/);
  // Bara Vercels variabel säger något annat än raden.
  const vercelOnly = withPlace(base(), 'maud', place('bo8xu23swg5cmr'));
  vercelOnly.vercel.profilesJson = JSON.stringify([profile('maud', '7rc53e1qr8cefa')]);
  assert.match(statusOf(buildTalStatus(vercelOnly), 'plats').text, /men Vercels miljövariabel anger 7rc53e1qr8cefa/);
  // En dealer med bara en rad: profil utan att variabeln nämner den; endpointen räknas inte som utanför produktionen.
  const rowOnly = withPlace(base(), 'astrid', place('7rc53e1qr8cefa'));
  const report = buildTalStatus(rowOnly, { dealer: 'astrid' });
  assert.deepEqual([statusOf(report, 'plats', 'astrid').status, report.dealers[0].facts.profile.endpointId, report.dealers[0].facts.profile.release], ['OK', '7rc53e1qr8cefa', short(R)]);
  assert.match(statusOf(buildTalStatus(rowOnly), 'utanför', null).text, /Alla endpoints med workerns image står i en driftprofil/);
});

test('kontroll 10: en rad som inte går att använda ger ingen profil och är en avvikelse; variabeln är ingen reserv för den', () => {
  const broken = buildTalStatus(withPlace(base(), 'maud', { ...place('bo8xu23swg5cmr'), extra: true }));
  assert.equal(broken.dealers[0].facts.profile, null);
  assert.deepEqual([statusOf(broken, 'plats').status, statusOf(broken, 'talbank').status], ['AVVIKER', 'AVVIKER']);
  assert.match(statusOf(broken, 'plats').text, /går inte att tolka/);
  const shared = buildTalStatus(withPlace(base(), 'astrid', place('bo8xu23swg5cmr')), { dealer: 'astrid' });
  assert.match(statusOf(shared, 'plats', 'astrid').text, /en annan dealer också har/);
  // Utan variabeln på Render läser motorn inga rader: en global avvikelse, och raden ger ingen profil.
  const noVariable = withPlace(base(), 'maud', place('bo8xu23swg5cmr'));
  noVariable.renderEngine.profilesJson = null; noVariable.vercel.profilesJson = null;
  const off = buildTalStatus(noVariable);
  assert.equal(statusOf(off, 'platser', null).status, 'AVVIKER');
  assert.equal(off.dealers[0].facts.profile, null);
  // Med en tom lista ([]) räcker raden, och motorns release gäller för den.
  const empty = withPlace(base(), 'maud', place('bo8xu23swg5cmr'));
  empty.renderEngine.profilesJson = '[]'; empty.vercel.profilesJson = '[]';
  const rows = buildTalStatus(empty);
  assert.equal(rows.exitCode, 0, JSON.stringify(rows.warnings));
  assert.equal(statusOf(rows, 'platser', null), undefined);
  assert.deepEqual([rows.dealers[0].facts.profile.source, rows.dealers[0].facts.profile.release], ['dealerns rad', short(R)]);
  // En plats i raden följer motorns release: en annan release på Render än release.json syns på dealern också.
  const rollout = withPlace(base(), 'maud', place('bo8xu23swg5cmr')); rollout.renderEngine.release = OLD_R;
  assert.deepEqual([statusOf(buildTalStatus(rollout), 'release').status, statusOf(buildTalStatus(rollout), 'release', null).status], ['AVVIKER', 'AVVIKER']);
});

test('driftläget räknas för radens profil med motorns release, och profilerna som gäller är radens före variabelns', async () => {
  const project = { dealers: [{ id: 'maud', movingEndpoint: place('rowmaud0001'), movingSpeech: { bankHash: BANK, enabled: true } }, { id: 'vera-v1' }] };
  const resolved = effectiveProfiles({ envProfiles: [profile('maud', 'bo8xu23swg5cmr'), profile('vera-v1', '1pt07624s5iqfg')], project, release: R });
  assert.deepEqual(resolved.configuration.profiles.map(p => [p.dealerId, p.endpointId, p.releaseDigest]), [['vera-v1', '1pt07624s5iqfg', R], ['maud', 'rowmaud0001', R]]);
  assert.deepEqual(resolved.differs, [{ dealerId: 'maud', documentEndpointId: 'rowmaud0001', envEndpointId: 'bo8xu23swg5cmr' }]);
  assert.deepEqual(effectiveProfiles({ envProfiles: null, project, release: R }).configuration.profiles, [], 'utan variabeln läser motorn inga rader');
  const statuses = await driftStatuses({ profiles: resolved.configuration.profiles, project, row: null, nowMs: 1_800_000_000_000 });
  assert.equal(statuses.maud.desired.mode, 'off');
  assert.deepEqual(statuses['vera-v1'], { error: 'ingen talbank som är på' });
});

// Repots mall för en ny GPU-plats (services/moving-gpu-worker/endpoint.json, 11 nov 2026): varje dealers endpoint jämförs med den.
const TEMPLATE = { pools: ['ADA_24', 'AMPERE_48'], dataCenterIds: ['EU-RO-1', 'EU-SE-1', 'EUR-IS-1'], idleTimeout: 60, timeout: 180000 };
const withTemplate = (endpoint = {}) => {
  const inputs = base(); inputs.repo.template = TEMPLATE;
  Object.assign(inputs.runpod.endpoints[0], { pools: ['AMPERE_48', 'ADA_24'], dataCenterIds: ['EUR-IS-1', 'EU-SE-1', 'EU-RO-1'], timeout: 180000 }, endpoint);
  return inputs;
};

test('kontroll 11: dealerns endpoint följer repots mall (GPU-pooler, datacenter, tomgång, tidsgräns), annars en avvikelse', () => {
  const same = buildTalStatus(withTemplate());
  assert.deepEqual([statusOf(same, 'mall').status, same.exitCode], ['OK', 0], JSON.stringify(same.warnings));
  assert.match(statusOf(same, 'mall').text, /Endpointen bo8xu23swg5cmr följer repots mall/);
  for (const [endpoint, text] of [[{ pools: ['ADA_24'] }, /GPU-pooler ADA_24 \(mallen ADA_24, AMPERE_48\)/], [{ pools: null }, /GPU-pooler inga/],
    [{ dataCenterIds: ['EU-RO-1', 'EU-SE-1', 'US-KS-2'] }, /datacenter: 1 utanför mallen, 1 av mallens 3 saknas/], [{ dataCenterIds: [] }, /0 utanför mallen, 3 av mallens 3 saknas/],
    [{ idle: 5 }, /tomgång 5 s \(mallen 60 s\)/], [{ timeout: 300000 }, /tidsgräns 300 s \(mallen 180 s\)/]]) {
    const report = buildTalStatus(withTemplate(endpoint));
    assert.deepEqual([statusOf(report, 'mall').status, report.exitCode], ['AVVIKER', 1], JSON.stringify(endpoint));
    assert.match(statusOf(report, 'mall').text, text);
    assert.match(statusOf(report, 'mall').text, /services\/moving-gpu-worker\/endpoint\.json/);
  }
  assert.deepEqual(templateDifferences({ pools: ['A', 'A'], dataCenterIds: ['EU-1'], idle: 1, timeout: 2 }, { pools: ['A'], dataCenterIds: ['EU-1'], idleTimeout: 1, timeout: 2 }), []);
  // Without the template (not read) nothing is compared; without the endpoint the image check already says it.
  assert.equal(statusOf(buildTalStatus(base()), 'mall'), undefined);
  const gone = withTemplate(); gone.runpod.endpoints.shift();
  assert.equal(statusOf(buildTalStatus(gone), 'mall'), undefined);
});

test('repots mall läses som workern prövar den, och endpointlistan bär pooler, datacenter och tidsgräns', async () => {
  const root = resolve(import.meta.dirname, '../..');
  const files = path => readFileSync(resolve(root, path), 'utf8');
  const repo = readRepo(root, { read: files, gitShow: () => { throw new Error('ingen git'); } });
  assert.ok(repo.template && repo.template.dataCenterIds.every(id => /^EUR?-/.test(id)), JSON.stringify(repo.template));
  assert.deepEqual(repo.template.pools, [...repo.template.pools].sort());
  // A template the worker would refuse is not compared with: the repository source counts as unreadable.
  const broken = readRepo(root, { read: path => (path.endsWith('endpoint.json') ? JSON.stringify({ schemaVersion: 1, registry: 'x' }) : files(path)), gitShow: () => '{}' });
  assert.deepEqual([broken.template, broken.errors], [null, ['services/moving-gpu-worker/endpoint.json kunde inte läsas']]);
  const fetchImpl = async () => Response.json({ endpoints: [{ id: 'bo8xu23swg5cmr', name: 'scoutgaming-moving-maud', image: ref(IMG), env: { KEY: SECRETS[0] }, registry: 'registryfixture01',
    gpu: { pools: ['ADA_24', 'AMPERE_48'] }, dataCenterIds: ['EU-RO-1'], timeout: 180000, workers: { min: 0, max: 1, idleTimeout: 60 } }], pagination: { hasNextPage: false } });
  const { endpoints: [read] } = await readRunpodEndpoints({ fetchImpl, key: SECRETS[0] });
  assert.deepEqual(read, { id: 'bo8xu23swg5cmr', name: 'scoutgaming-moving-maud', image: ref(IMG), min: 0, max: 1, idle: 60, pools: ['ADA_24', 'AMPERE_48'], dataCenterIds: ['EU-RO-1'], timeout: 180000 });
});

test('en källa som inte kan läsas fäller inte de andra och ger avslutskod 2', () => {
  const inputs = base(); inputs.runpod = { error: 'HTTP 401' }; inputs.elevenlabs = { error: 'nätfel' };
  const report = buildTalStatus(inputs);
  assert.equal(report.exitCode, 2);
  assert.deepEqual(report.unreadable.map(u => u.source), ['RunPod (endpoints)', 'ElevenLabs']);
  assert.equal(statusOf(report, 'image').status, 'OLÄST');
  assert.equal(statusOf(report, 'röst').status, 'OLÄST');
  assert.equal(statusOf(report, 'repliker').status, 'OK', 'Neon lästes ändå');
  assert.equal(statusOf(report, 'release', null).status, 'OK');
  assert.match(renderText(report), /Kunde inte läsas: RunPod \(endpoints\) \(HTTP 401\); ElevenLabs \(nätfel\)/);
  const deviation = base(); deviation.drift.maud.desired.mode = 'off'; deviation.neon = { error: 'SQLSTATE 28P01' };
  assert.equal(buildTalStatus(deviation).exitCode, 2, 'oläst går före avvikelse');
});

test('ingen hemlighet, inget helt env-värde och ingen hel digest i utskriften', () => {
  const inputs = base();
  inputs.renderEngine.profilesJson = JSON.stringify([profile('maud', 'bo8xu23swg5cmr')]);
  for (const report of [buildTalStatus(inputs), buildTalStatus({ ...inputs, runpod: { error: 'HTTP 401' } })]) {
    for (const text of [renderText(report), JSON.stringify(report)]) {
      for (const secret of SECRETS) assert.ok(!text.includes(secret), `läcker ${secret}`);
      assert.doesNotMatch(text, /[a-f0-9]{64}/, 'en digest skrivs bara med 12 tecken');
      assert.ok(!text.includes(inputs.renderEngine.profilesJson), 'profilernas JSON skrivs inte ut');
      assert.ok(!text.includes('Hej och välkommen'), 'replikernas text skrivs inte ut');
    }
  }
  assert.equal(short(`sha256:${IMG}`), IMG.slice(0, 12));
  assert.equal(imageDigest(ref(IMG)), IMG);
  assert.equal(imageDigest('ghcr.io/annan/image@sha256:' + IMG), null);
});

test('--dealer visar bara den dealern; parseArgs nekar okända flaggor', () => {
  const report = buildTalStatus(base(), { dealer: 'astrid' });
  assert.deepEqual(report.dealers.map(d => [d.id, d.checks[0].status]), [['astrid', 'INFO']]);
  assert.equal(report.exitCode, 0);
  assert.deepEqual(parseArgs(['--dealer', 'maud', '--json', '--env-file', 'x.env']), { dealer: 'maud', json: true, envFile: 'x.env' });
  assert.throws(() => parseArgs(['--dealer', 'Maud!']), /Användning/);
  assert.throws(() => parseArgs(['--apply']), /Användning/);
});

test('driftläget räknas med motorns controller utan att något skrivs', async () => {
  const inputs = base();
  inputs.neon.project.dealers.push({ id: 'vera', movingSpeech: { ...inputs.neon.project.dealers[0].movingSpeech, enabled: false } });
  const statuses = await driftStatuses({ profiles: [profile('maud', 'bo8xu23swg5cmr'), profile('vera', '1pt07624s5iqfg')], project: inputs.neon.project, row: null, nowMs: 1_000 });
  assert.equal(statuses.maud.desired.mode, 'off', 'utan sparat läge är dealern Av');
  assert.equal(statuses.maud.admission.allowed, false);
  assert.deepEqual(statuses.vera, { error: 'ingen talbank som är på' });
});

test('Neon läses i en READ ONLY-transaktion som rullas tillbaka', async () => {
  const sql = [];
  const client = { query: async (text, values) => { sql.push(text); return { rows: /now_ms/.test(text) ? [{ now_ms: '5' }] : [] }; }, end: async () => sql.push('END') };
  const result = await readNeon({ connect: async () => client, scope: { environmentId: 'production', workspaceId: 'croupier' } });
  assert.equal(sql[0], 'BEGIN READ ONLY');
  assert.deepEqual(sql.slice(-2), ['ROLLBACK', 'END']);
  for (const text of sql.slice(1, -2)) assert.match(text, /^SELECT /);
  assert.deepEqual(result, { project: null, takes: [], driftRow: null, nowMs: 5 });
});

test('Render och Vercel läses en variabel i taget, och fel bär aldrig nyckeln', async () => {
  const urls = [];
  const fetchImpl = async (url, init) => {
    urls.push(url);
    assert.equal(init.method, 'GET');
    if (url.endsWith('/NOT_SET')) return new Response('{}', { status: 404 });
    if (url.endsWith('/BROKEN')) return new Response('{"message":"nope"}', { status: 500 });
    if (url.includes('/v10/projects/')) return Response.json({ envs: [{ key: 'X', id: 'a', target: ['production'] }, { key: 'CROUPIER_STUDIO_MOVING_DRIFT_PROFILES', id: 'env_9', target: ['production'] }] });
    if (url.includes('/env/env_9')) return Response.json({ key: 'CROUPIER_STUDIO_MOVING_DRIFT_PROFILES', value: '[]' });
    return Response.json({ key: 'K', value: 'v' });
  };
  assert.deepEqual(await readRenderVariables({ fetchImpl, key: SECRETS[0], serviceId: 'srv-x', names: ['SET', 'NOT_SET'] }), { SET: 'v', NOT_SET: null });
  await assert.rejects(readRenderVariables({ fetchImpl, key: SECRETS[0], serviceId: 'srv-x', names: ['BROKEN'] }), error => !error.message.includes(SECRETS[0]) && /HTTP 500/.test(error.message));
  assert.equal(await readVercelVariable({ fetchImpl, token: SECRETS[1], team: 'team_x', project: 'prj_x', name: 'CROUPIER_STUDIO_MOVING_DRIFT_PROFILES' }), '[]');
  assert.ok(!urls.some(url => /decrypt/.test(url)), 'Vercels lista läses utan decrypt');
});

test('runTalStatus läser alla källor med attrapper och skriver inga nycklar', async () => {
  const inputs = base();
  const values = { RENDER_API_KEY: SECRETS[0], VERCEL_TOKEN_SCOUTGAMING: SECRETS[1], RUNPOD_API_KEY_JAKOB_PRIVAT: SECRETS[2], SCOUTGAMING_MAIN_APP_URL: SECRETS[3] };
  const renderReads = [];
  const fetchImpl = async url => {
    const name = url.split('/').pop();
    if (url.includes('api.render.com')) {
      renderReads.push(name);
      const map = { CROUPIER_MOVING_SPEECH_IMAGE: inputs.renderEngine.image, CROUPIER_MOVING_SPEECH_RELEASE_SHA256: R, CROUPIER_STUDIO_MOVING_DRIFT_PROFILES: inputs.renderEngine.profilesJson,
        CROUPIER_MOVING_SPEECH_BANK_RECORDS: '{}' };
      return Response.json({ key: name, value: map[name] });
    }
    if (url.includes('/v10/projects/')) return Response.json({ envs: [{ key: 'CROUPIER_STUDIO_MOVING_DRIFT_PROFILES', id: 'env_9', target: ['production'] }] });
    if (url.includes('api.vercel.com')) return Response.json({ value: inputs.vercel.profilesJson });
    if (url.includes('/v2/serverless')) return Response.json({ endpoints: inputs.runpod.endpoints.map(e => ({ id: e.id, name: e.name, image: e.image, env: { K: SECRETS[0] }, workers: { min: e.min, max: e.max, idleTimeout: e.idle } })), pagination: { hasNextPage: false } });
    if (url.includes('graphql')) return Response.json({ data: { myself: { clientBalance: 12.5 } } });
    return new Response('{}', { status: 500 });
  };
  const client = { query: async text => ({ rows: /documents/.test(text) ? [{ value: inputs.neon.project }] : /media_records/.test(text) ? inputs.neon.takes : /now_ms/.test(text) ? [{ now_ms: '1000' }] : [] }), end: async () => {} };
  const lines = [];
  const report = await runTalStatus([], { fetchImpl, values, connect: async () => client, repo: inputs.repo, out: line => lines.push(line), now: () => new Date('2026-11-10T20:00:00Z') });
  assert.deepEqual(report.unreadable, [{ source: 'ElevenLabs', reason: 'ELEVENLABS_API_KEY saknas' }]);
  assert.deepEqual(renderReads, [...ENGINE_VARIABLES], 'hos Render läses bara motorns variabler, inget från Studio-workern');
  assert.equal(report.exitCode, 2);
  assert.equal(statusOf(report, 'driftläge').status, 'AVVIKER', 'utan sparat driftläge är maud Av');
  assert.equal(statusOf(report, 'profiler', null).status, 'OK');
  const text = lines.join('\n');
  for (const secret of SECRETS) assert.ok(!text.includes(secret));
  assert.match(text, /saldo 12,50 USD/);
});
