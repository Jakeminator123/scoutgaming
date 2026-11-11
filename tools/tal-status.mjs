#!/usr/bin/env node
// Tal: en källa per sak (docs/media/TAL-KALLOR.md). Läsande lägesbild över dealerns tal: röst, inspelade repliker,
// talbank, driftprofil, workerns release och image, i repot, Render, Vercel, RunPod, ElevenLabs och Neon, med en
// kontroll per sak som OK eller AVVIKER. Dealerns GPU-plats (endpoint) läses som motorn läser den: dealerns rad i
// projektet (dealers[].movingEndpoint) först, miljövariabeln CROUPIER_STUDIO_MOVING_DRIFT_PROFILES som reserv; en rad
// och en variabel som säger olika saker visas som AVVIKER. Dealerns endpoint jämförs också med repots mall för en ny plats
// (services/moving-gpu-worker/endpoint.json): GPU-pooler, datacenter, tomgång och tidsgräns.
//
//   node tools/tal-status.mjs [--dealer <id>] [--json] [--env-file <fil>]
//
// Bara läsning: GET mot Render, Vercel, RunPod och ElevenLabs, och SELECT i en READ ONLY-transaktion mot Neon
// (SCOUTGAMING_MAIN_APP_URL). Driftläget räknas med motorns egen controller över en lagring som bara läser, så inget
// skrivs och ingen rad låses. Nycklarna läses ur processmiljön och .env.local (denna checkout, sedan huvudcheckouten);
// med --env-file bara ur den filen. Inga värden skrivs ut: bara id:n, namn och digester förkortade till 12 tecken.
// Avslutskod 0 = allt OK, 1 = minst en avvikelse, 2 = något kunde inte läsas.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { MOVING_DRIFT_DEALER_ID, MOVING_DRIFT_MAX_PROFILES, movingDriftConfiguration, movingDriftConfigurationWithBank, movingDriftDealerProfile } from '../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import { movingSpeechDocumentEndpoints, movingSpeechProfiles } from '../packages/presentation/server/moving-speech-endpoints.mjs';
import { publicMovingDriftStatus } from '../packages/presentation/contracts/moving-drift/moving-drift-admin.mjs';
import { createMovingDriftController } from '../services/game/speech/moving/moving-drift-controller.mjs';
import { notesVoice } from '../services/studio-worker/tools/tal-upload.mjs';
import { TALPLATS_TEMPLATE_FILE, talplatsTemplate } from '../services/studio-worker/kinds/talplats.mjs';

const toolRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const TIMEOUT_MS = 20_000;
const USAGE = 'Användning: node tools/tal-status.mjs [--dealer <id>] [--json] [--env-file <fil>]';
const WORKER_IMAGE = 'ghcr.io/jakeminator123/moving-gpu-worker';
const HEX64 = /^[a-f0-9]{64}$/;
// Variablerna som läses hos Render och Vercel (aldrig lokalt). Bara de här hämtas, en i taget.
export const ENGINE_VARIABLES = Object.freeze(['CROUPIER_MOVING_SPEECH_IMAGE', 'CROUPIER_MOVING_SPEECH_RELEASE_SHA256',
  'CROUPIER_STUDIO_MOVING_DRIFT_PROFILES', 'CROUPIER_MOVING_SPEECH_BANK_RECORDS']);
export const VERCEL_PROFILES = 'CROUPIER_STUDIO_MOVING_DRIFT_PROFILES';

// ---- Små hjälpare ------------------------------------------------------------------------------------------------

/** En digest (64 hex, gärna med prefix) förkortad till 12 tecken; annat ger null. */
export const short = value => /([a-f0-9]{64})/.exec(String(value ?? '').toLowerCase())?.[1].slice(0, 12) ?? null;
/** Digesten i en referens till workerns image (ghcr.io/jakeminator123/moving-gpu-worker@sha256:…), annars null. */
export function imageDigest(ref) {
  const m = /^ghcr\.io\/jakeminator123\/moving-gpu-worker(?::[\w][\w.-]*)?@sha256:([a-f0-9]{64})$/.exec(String(ref ?? '').trim().toLowerCase());
  return m ? m[1] : null;
}
const isWorkerImage = ref => String(ref ?? '').trim().toLowerCase().startsWith(WORKER_IMAGE);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const canonical = value => JSON.stringify(value, (key, inner) => plain(inner) ? Object.fromEntries(Object.keys(inner).sort().map(k => [k, inner[k]])) : inner);
const day = ms => Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '?';
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const cleanText = value => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 60);
const DEALER_ID = MOVING_DRIFT_DEALER_ID;
const RUNPOD_ID = /^[a-z0-9]{8,40}$/;

const MODES = { off: 'Av', saving: 'Sparläge', warm: 'Varm' };
const WORKER_STATES = { off: 'ingen worker igång', starting: 'workern startar', loading: 'workern laddar', ready: 'workern är redo',
  stopping: 'workern stängs', error: 'fel', unknown: 'okänt' };
const REASONS = {
  drift_runtime_unavailable: 'motorn är inte ansluten till driftstyrningen',
  drift_observation_stale: 'motorns senaste koll av endpointen är för gammal',
  drift_observation_missing: 'motorn har inte kollat endpointen',
  drift_catalogue_changed: 'motorn kör med en annan driftprofil än den Render anger',
  drift_release_mismatch: 'workern kör en annan release eller talbank än profilen',
  drift_capacity_exceeded: 'fler än en worker kör',
  drift_worker_unknown: 'workerns läge är okänt',
  drift_profile_mismatch: 'workern kör en annan profil',
  drift_warm_coverage_missing: 'budget för varm drift saknas',
  drift_warm_unavailable: 'varm drift är inte tillgänglig',
  drift_not_admitting: 'banan tar inte emot',
  drift_busy: 'banan är upptagen',
};
const reasonText = code => (code ? REASONS[code] ?? String(code) : 'okänd orsak');

/** Driftprofilerna i en JSON-text, tolkade som motorn tolkar dem; null utan text; { error } när de inte går att tolka. */
export function parseProfiles(json) {
  if (json === null || json === undefined || json === '') return null;
  try { return movingDriftConfiguration({ CROUPIER_STUDIO_MOVING_DRIFT_API: '1', CROUPIER_STUDIO_MOVING_DRIFT_PROFILES: json }).profiles; }
  catch { return { error: 'driftprofilerna går inte att tolka' }; }
}

const PLACE_ISSUES = {
  moving_speech_endpoint_invalid: 'GPU-platsen i dealerns rad går inte att tolka, så dealern har ingen driftprofil (miljövariabeln används inte för en dealer med rad).',
  moving_speech_endpoint_shared: 'GPU-platsen i dealerns rad pekar på en endpoint som en annan dealer också har, så dealern har ingen driftprofil.',
  moving_speech_endpoint_limit: `Fler än ${MOVING_DRIFT_MAX_PROFILES} dealers har en GPU-plats, så den här dealerns plats används inte.`,
};

/**
 * Dealernas driftprofiler som motorn läser dem: raden i projektet först, Renders miljövariabel som reserv
 * (packages/presentation/server/moving-speech-endpoints.mjs). envProfiles: Renders tolkade profiler, eller null när
 * variabeln saknas (motorn har då ingen driftstyrning och läser inga rader). Radens profil får motorns release.
 */
export function effectiveProfiles({ envProfiles, project, release }) {
  return movingSpeechProfiles({ configuration: Array.isArray(envProfiles) ? { profiles: envProfiles } : null, project, releaseDigest: release });
}

/**
 * Det en endpoint (readRunpodEndpoints) har annorlunda än repots mall (readRepo: template), som korta texter; tom lista =
 * samma GPU-pooler, datacenter, tomgång och tidsgräns. Ordningen i listorna spelar ingen roll.
 */
export function templateDifferences(endpoint, template) {
  const set = list => (Array.isArray(list) ? [...new Set(list)].sort() : []);
  const [pools, wantedPools, centers, wantedCenters] = [endpoint.pools, template.pools, endpoint.dataCenterIds, template.dataCenterIds].map(set);
  const outside = centers.filter(id => !wantedCenters.includes(id)).length, missing = wantedCenters.filter(id => !centers.includes(id)).length;
  return [
    pools.join() === wantedPools.join() ? null : `GPU-pooler ${pools.join(', ') || 'inga'} (mallen ${wantedPools.join(', ')})`,
    outside || missing ? `datacenter: ${outside} utanför mallen, ${missing} av mallens ${wantedCenters.length} saknas` : null,
    endpoint.idle === template.idleTimeout ? null : `tomgång ${endpoint.idle ?? '?'} s (mallen ${template.idleTimeout} s)`,
    endpoint.timeout === template.timeout ? null : `tidsgräns ${Number.isFinite(endpoint.timeout) ? endpoint.timeout / 1000 : '?'} s (mallen ${template.timeout / 1000} s)`,
  ].filter(Boolean);
}

/** dealers[].movingSpeech i projektet: { bankHash, enabled, builtAtMs } eller null. */
export function documentBank(project, dealerId) {
  const bank = (Array.isArray(project?.dealers) ? project.dealers : []).find(d => d?.id === dealerId)?.movingSpeech;
  return plain(bank) && HEX64.test(bank.bankHash ?? '') ? { bankHash: bank.bankHash, enabled: bank.enabled === true, builtAtMs: bank.builtAtMs ?? null } : null;
}

// ---- Rapporten (ren) ------------------------------------------------------------------------------------------------

/**
 * Rapporten ur redan lästa data. Varje källa är data eller { error: '<varför>' }:
 *   repo         { releaseSha256, images: [{ digest, release, created, status }], factoryWorkerImage, template, errors: [] }
 *                (template: repots mall { pools, dataCenterIds, idleTimeout, timeout }, eller saknas: då görs ingen jämförelse)
 *   renderEngine { image, release, profilesJson, bankRecordsJson }   (värdet eller null när variabeln saknas)
 *   vercel       { profilesJson }
 *   runpod       { endpoints: [{ id, name, image, min, max, idle, pools, dataCenterIds, timeout }] }
 *   runpodBalance{ balance }
 *   elevenlabs   { voices: { <voiceId>: { name, category } | null } }   (null = finns inte)
 *   neon         { project, takes: [{ id, classification }] }
 *   drift        { <dealerId>: publicMovingDriftStatus | { error } }
 */
export function buildTalStatus(inputs, { dealer: only = null, generatedAt = null } = {}) {
  const unreadable = [];
  const LABELS = { repo: 'Repot', renderEngine: 'Render croupier-v3', vercel: 'Vercel scoutgaming',
    runpod: 'RunPod (endpoints)', runpodBalance: 'RunPod (saldo)', elevenlabs: 'ElevenLabs', neon: 'Neon' };
  const src = {};
  for (const [name, label] of Object.entries(LABELS)) {
    const value = inputs?.[name];
    if (!plain(value) || typeof value.error === 'string') { unreadable.push({ source: label, reason: value?.error ?? 'inte läst' }); src[name] = null; }
    else src[name] = value;
  }
  for (const reason of src.repo?.errors ?? []) unreadable.push({ source: 'Repot', reason });

  // Driftprofilerna i miljövariabeln: motorns (Render) är reserven som gäller; Vercels jämförs med dem.
  let envProfiles = null;
  const parsedRender = src.renderEngine ? parseProfiles(src.renderEngine.profilesJson) : undefined;
  if (parsedRender?.error) unreadable.push({ source: 'Render croupier-v3', reason: `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES: ${parsedRender.error}` });
  else if (src.renderEngine) envProfiles = parsedRender ?? [];
  let bankRecords = null;
  if (src.renderEngine?.bankRecordsJson) {
    try { const parsed = JSON.parse(src.renderEngine.bankRecordsJson); bankRecords = plain(parsed) ? Object.keys(parsed).filter(id => DEALER_ID.test(id)).sort() : null; }
    catch { bankRecords = null; }
  }

  const release = src.repo?.releaseSha256 ?? null;
  const releaseImages = (src.repo?.images ?? []).filter(image => image.release === release && image.status !== 'raderad' && HEX64.test(image.digest?.replace(/^sha256:/, '') ?? ''))
    .sort((a, b) => String(b.created).localeCompare(String(a.created)));
  const releaseImage = releaseImages[0]?.digest?.replace(/^sha256:/, '') ?? null;
  const renderImage = src.renderEngine ? imageDigest(src.renderEngine.image) : null;
  const renderRelease = src.renderEngine && HEX64.test(src.renderEngine.release ?? '') ? src.renderEngine.release : null;
  const endpoints = src.runpod?.endpoints ?? null;
  const template = plain(src.repo?.template) ? src.repo.template : null;
  const project = src.neon?.project ?? null;
  const takes = src.neon?.takes ?? null;
  const voices = src.elevenlabs?.voices ?? null;
  // De profiler som gäller: dealerns rad i projektet först, miljövariabeln som reserv. Utan Neon syns bara variabeln.
  const rows = project ? movingSpeechDocumentEndpoints(project) : null;
  const resolved = envProfiles !== null && project
    ? effectiveProfiles({ envProfiles: Array.isArray(parsedRender) ? parsedRender : null, project, release: renderRelease }) : null;
  const profiles = resolved ? resolved.configuration.profiles : envProfiles;
  const placeIssues = new Map((resolved?.issues ?? []).map(issue => [issue.dealerId, issue.reason]));

  const global = { facts: {}, checks: [] };
  const check = (list, id, status, text) => list.push({ check: id, status, text });

  // Fakta, globalt.
  global.facts.repo = src.repo ? { release: short(release), releaseImage: short(releaseImage), factoryWorkerImage: short(src.repo.factoryWorkerImage) } : null;
  global.facts.render = src.renderEngine ? { image: short(renderImage) ?? (src.renderEngine.image ? 'inte workerns image' : null), release: short(renderRelease),
    profiles: envProfiles?.length ?? null, bankRecords } : null;
  global.facts.places = resolved ? { rows: [...resolved.sources.values()].filter(source => source === 'document').length,
    env: [...resolved.sources.values()].filter(source => source === 'env').length, limit: MOVING_DRIFT_MAX_PROFILES } : null;
  const vercelProfiles = src.vercel ? parseProfiles(src.vercel.profilesJson) : undefined;
  global.facts.vercel = src.vercel ? { profiles: vercelProfiles?.error ? 'går inte att tolka' : vercelProfiles?.length ?? 0 } : null;
  global.facts.runpod = endpoints ? {
    balanceUsd: Number.isFinite(src.runpodBalance?.balance) ? Math.round(src.runpodBalance.balance * 100) / 100 : null,
    endpoints: endpoints.filter(e => isWorkerImage(e.image)).map(e => ({ id: e.id, name: cleanText(e.name), image: short(imageDigest(e.image)) ?? 'utan digest',
      min: e.min ?? null, max: e.max ?? null, idleS: e.idle ?? null, dealer: profiles?.find(p => p.endpointId === e.id)?.dealerId ?? null })),
  } : null;
  global.facts.elevenlabs = voices ? { voices: Object.values(voices).filter(Boolean).length } : null;

  // Kontroll 4, globalt: release och image i repot mot Render och Dealer Factory.
  if (!src.repo || !release) check(global.checks, 'release', 'OLÄST', 'Releasen kunde inte avgöras: release.json kunde inte läsas.');
  else if (!src.renderEngine) check(global.checks, 'release', 'OLÄST', `release.json har ${short(release)}; Render kunde inte läsas.`);
  else if (!renderRelease) check(global.checks, 'release', 'AVVIKER', `release.json har ${short(release)}, men Render saknar CROUPIER_MOVING_SPEECH_RELEASE_SHA256.`);
  else if (renderRelease !== release) check(global.checks, 'release', 'AVVIKER', `release.json har ${short(release)}, men Render har ${short(renderRelease)}.`);
  else check(global.checks, 'release', 'OK', `release.json och Render har samma release ${short(release)}.`);

  if (src.repo && release) {
    const factory = src.repo.factoryWorkerImage?.replace(/^sha256:/, '') ?? null;
    if (!releaseImage) check(global.checks, 'image', 'AVVIKER', `images.json har ingen image för release ${short(release)}: den är inte byggd eller inte bokförd.`);
    else {
      const wrong = [];
      if (src.renderEngine && renderImage !== releaseImage) wrong.push(`Render har ${short(renderImage) ?? (src.renderEngine.image ? 'en annan image' : 'ingen image')}`);
      if (factory !== releaseImage) wrong.push(`Dealer Factory låser ${short(factory) ?? 'ingen image'}`);
      if (wrong.length) check(global.checks, 'image', 'AVVIKER', `images.json anger ${short(releaseImage)} för releasen, men ${wrong.join(' och ')}.`);
      else if (!src.renderEngine) check(global.checks, 'image', 'OLÄST', `images.json och Dealer Factory har ${short(releaseImage)}; Render kunde inte läsas.`);
      else check(global.checks, 'image', 'OK', `images.json, Render och Dealer Factory har samma image ${short(releaseImage)}.`);
    }
  }

  // Kontroll 5: Vercels profiler = Renders.
  if (!src.vercel || envProfiles === null) check(global.checks, 'profiler', 'OLÄST', `Profilerna kunde inte jämföras: ${!src.vercel ? 'Vercel' : 'Render'} kunde inte läsas.`);
  else if (vercelProfiles?.error) check(global.checks, 'profiler', 'AVVIKER', 'Vercels driftprofiler går inte att tolka, så Admin ser inga profiler.');
  else if (canonical(vercelProfiles ?? []) === canonical(envProfiles)) check(global.checks, 'profiler', 'OK', `Vercel och Render har samma driftprofiler i miljövariabeln (${envProfiles.length}).`);
  else check(global.checks, 'profiler', 'AVVIKER', `Vercel och Render har olika driftprofiler i miljövariabeln (${vercelProfiles?.length ?? 0} mot ${envProfiles.length}), så Admin och motorn ser olika endpoints för en dealer utan plats i sin rad.`);

  // Kontroll 9: platserna i dealernas rader kräver att motorn har driftstyrningen på (variabeln får vara tom, []).
  if (rows && src.renderEngine && !parsedRender?.error && (rows.endpoints.size || rows.invalid.length) && !Array.isArray(parsedRender)) {
    check(global.checks, 'platser', 'AVVIKER', 'Dealers har en GPU-plats i sin rad, men Render saknar CROUPIER_STUDIO_MOVING_DRIFT_PROFILES, så motorn läser inga platser. Sätt variabeln till [] när inga profiler ska stå där.');
  }

  // Kontroll 7: endpoints med workerns image utanför profilerna.
  if (endpoints && profiles) {
    const used = new Set(profiles.map(p => p.endpointId));
    const outside = endpoints.filter(e => isWorkerImage(e.image) && !used.has(e.id));
    check(global.checks, 'utanför', 'INFO', outside.length
      ? `Utanför produktionen: ${outside.map(e => `${e.id} (${cleanText(e.name)})`).join(', ')}. De står inte i någon driftprofil.`
      : 'Alla endpoints med workerns image står i en driftprofil.');
  }

  // ---- Per dealer ----
  const dealers = [];
  const projectDealers = Array.isArray(project?.dealers) ? project.dealers.filter(d => typeof d?.id === 'string' && DEALER_ID.test(d.id)) : [];
  const ids = new Set([...projectDealers.map(d => d.id), ...(profiles ?? []).map(p => p.dealerId), ...(envProfiles ?? []).map(p => p.dealerId), ...(takes ?? []).map(t => t.classification?.dealerId).filter(id => DEALER_ID.test(id ?? ''))]);
  const lines = Array.isArray(project?.lines) ? project.lines : [];
  for (const id of [...ids].sort()) {
    if (only && id !== only) continue;
    const doc = projectDealers.find(d => d.id === id) ?? null;
    const voice = plain(doc?.speechProfile?.voice) && typeof doc.speechProfile.voice.voiceId === 'string' ? doc.speechProfile.voice : null;
    const bank = documentBank(project, id);
    const profile = profiles?.find(p => p.dealerId === id) ?? null;
    // Platsen: raden i projektet, Renders och Vercels rad i miljövariabeln för samma dealer.
    const row = rows?.endpoints.get(id) ?? null, rowIssue = placeIssues.get(id) ?? null;
    const envProfile = envProfiles?.find(p => p.dealerId === id) ?? null;
    const vercelProfile = Array.isArray(vercelProfiles) ? vercelProfiles.find(p => p.dealerId === id) ?? null : null;
    const fromRow = resolved?.sources.get(id) === 'document';
    const own = (takes ?? []).filter(t => t.classification?.dealerId === id);
    const kept = own.filter(t => t.classification?.archived !== true);
    if (!voice && !bank && !profile && !kept.length && !row && !rowIssue && !envProfile) {
      if (id === only) dealers.push({ id, facts: {}, checks: [{ check: 'tal', status: 'INFO', text: 'Ingen röst, talbank, driftprofil eller repliker.' }] });
      continue;
    }
    const refs = new Set(lines.filter(l => l?.dealerId === id).flatMap(l => (Array.isArray(l.variants) ? l.variants : []).map(v => v?.videoGenerationId)).filter(Boolean));
    const played = own.filter(t => refs.has(t.id));
    const voiceOf = t => notesVoice(t.classification?.notes)?.voiceId ?? null;
    const byVoice = {};
    for (const t of kept) { const v = voiceOf(t) ?? 'okänd'; byVoice[v] = (byVoice[v] ?? 0) + 1; }
    const envBank = Boolean(profile && HEX64.test(profile.bankHash ?? ''));
    const endpoint = profile && endpoints ? endpoints.find(e => e.id === profile.endpointId) ?? null : null;
    const drift = profile ? inputs?.drift?.[id] ?? null : null;
    const entry = { id, facts: {}, checks: [] };
    const known = voice?.provider === 'elevenlabs' && voices ? voices[voice.voiceId] ?? null : null;
    entry.facts.voice = voice ? { provider: cleanText(voice.provider), voiceId: cleanText(voice.voiceId), name: known ? cleanText(known.name) : null,
      category: known ? cleanText(known.category) : null, modelId: cleanText(voice.modelId) || null, language: cleanText(voice.language) || null,
      state: doc.speechProfile.state === 'enabled' ? 'påslagen' : 'förberedelse' } : null;
    entry.facts.bank = bank ? { bankHash: short(bank.bankHash), enabled: bank.enabled, built: bank.builtAtMs ? day(bank.builtAtMs) : null } : null;
    entry.facts.envBank = bankRecords ? bankRecords.includes(id) : null;
    entry.facts.profile = profile ? { id: profile.id, endpointId: profile.endpointId, release: short(profile.releaseDigest), bank: envBank ? short(profile.bankHash) : 'projektet',
      source: fromRow ? 'dealerns rad' : 'miljövariabeln' } : null;
    entry.facts.endpoint = endpoint ? { name: cleanText(endpoint.name), image: short(imageDigest(endpoint.image)) ?? (isWorkerImage(endpoint.image) ? 'utan digest' : 'inte workerns image'),
      min: endpoint.min ?? null, max: endpoint.max ?? null, idleS: endpoint.idle ?? null } : null;
    entry.facts.takes = takes ? { total: kept.length, played: played.length, byVoice: Object.entries(byVoice).sort((a, b) => b[1] - a[1])
      .map(([v, n]) => ({ voiceId: v === 'okänd' ? null : cleanText(v), name: v !== 'okänd' && voices?.[v] ? cleanText(voices[v].name) : null, takes: n, profile: voice?.voiceId === v })) } : null;
    entry.facts.drift = drift && !drift.error ? { mode: MODES[drift.desired?.mode] ?? 'okänt', worker: WORKER_STATES[drift.observed?.status] ?? 'okänt',
      admission: drift.admission?.allowed === true ? 'öppen' : `stängd (${reasonText(drift.admission?.reasonCode)})`, connected: drift.capabilities?.connected === true } : null;

    // Kontroll 1: rösten finns hos ElevenLabs.
    if (!voice) check(entry.checks, 'röst', 'AVVIKER', 'Talprofilen har ingen sparad röst.');
    else if (voice.provider !== 'elevenlabs') check(entry.checks, 'röst', 'INFO', `Rösten kommer från ${cleanText(voice.provider)}; den kontrolleras inte här.`);
    else if (!voices) check(entry.checks, 'röst', 'OLÄST', `Rösten ${cleanText(voice.voiceId)} kunde inte kontrolleras: ElevenLabs kunde inte läsas.`);
    else if (known) check(entry.checks, 'röst', 'OK', `Rösten ${cleanText(known.name)} (${cleanText(voice.voiceId)}) finns hos ElevenLabs.`);
    else check(entry.checks, 'röst', 'AVVIKER', `Rösten ${cleanText(voice.voiceId)} finns inte hos ElevenLabs, så inget tal kan göras med den.`);

    // Kontroll 2: repliker som spelas är gjorda med talprofilens röst.
    if (!takes || !project) check(entry.checks, 'repliker', 'OLÄST', 'Replikerna kunde inte kontrolleras: Neon kunde inte läsas.');
    else if (!played.length) check(entry.checks, 'repliker', 'OK', 'Inga inspelade repliker spelas.');
    else if (!voice) check(entry.checks, 'repliker', 'AVVIKER', `${count(played.length, 'replik spelas', 'repliker spelas')}, men talprofilen har ingen röst att jämföra med.`);
    else {
      const other = played.filter(t => voiceOf(t) !== voice.voiceId).length;
      check(entry.checks, 'repliker', other ? 'AVVIKER' : 'OK', other
        ? `${other} ${other === 1 ? 'replik som spelas är gjord' : 'repliker som spelas är gjorda'} med en annan eller okänd röst (av ${played.length}).`
        : `Alla ${count(played.length, 'replik', 'repliker')} som spelas är gjorda med talprofilens röst.`);
    }

    // Kontroll 3: driftprofil och talbank hör ihop.
    if (profiles === null) check(entry.checks, 'talbank', 'OLÄST', 'Talbank och driftprofil kunde inte jämföras: Render kunde inte läsas.');
    else if (profile) {
      if (!project) check(entry.checks, 'talbank', 'OLÄST', 'Driftprofilen finns, men talbanken kunde inte läsas: Neon kunde inte läsas.');
      else if (envBank && bank?.enabled && bank.bankHash !== profile.bankHash) check(entry.checks, 'talbank', 'AVVIKER', 'Render och projektet pekar på olika talbanker, så motorn håller dealerns tal avstängt.');
      else if ((bank?.enabled || envBank) && doc?.speechProfile?.state !== 'enabled') check(entry.checks, 'talbank', 'AVVIKER', 'Har driftprofil och talbank, men talprofilen är inte påslagen, så motorn gör inget rörligt tal.');
      else if (bank?.enabled || envBank) check(entry.checks, 'talbank', 'OK', `Har driftprofil (endpoint ${profile.endpointId}) och en talbank som är på.`);
      else if (bank) check(entry.checks, 'talbank', 'AVVIKER', 'Har driftprofil, men talbanken är avstängd.');
      else check(entry.checks, 'talbank', 'AVVIKER', 'Har driftprofil, men ingen talbank.');
    } else if (bank) check(entry.checks, 'talbank', 'AVVIKER', 'Har en talbank men ingen driftprofil, så dealern kan inte tala med läppsynk.');
    else check(entry.checks, 'talbank', 'INFO', 'Ingen talbank och ingen driftprofil: dealern har inget rörligt tal.');

    // Kontroll 10: var dealerns GPU-plats står, och att raden och miljövariabeln inte säger olika saker.
    if (rowIssue) check(entry.checks, 'plats', 'AVVIKER', PLACE_ISSUES[rowIssue] ?? 'GPU-platsen i dealerns rad används inte.');
    else if (row) {
      const other = envProfile && envProfile.endpointId !== row.endpointId ? ['Renders', envProfile.endpointId]
        : vercelProfile && vercelProfile.endpointId !== row.endpointId ? ['Vercels', vercelProfile.endpointId] : null;
      if (other) check(entry.checks, 'plats', 'AVVIKER', `Dealerns rad anger endpoint ${row.endpointId}, men ${other[0]} miljövariabel anger ${other[1]}. Raden gäller; ta bort dealern ur variabeln.`);
      else check(entry.checks, 'plats', 'OK', `GPU-platsen står i dealerns rad (endpoint ${row.endpointId})${envProfile || vercelProfile ? '; miljövariabeln har samma endpoint och behövs inte längre för dealern' : ''}.`);
    } else if (envProfile) check(entry.checks, 'plats', 'INFO', `GPU-platsen står bara i miljövariabeln (endpoint ${envProfile.endpointId}), inte i dealerns rad.${envProfile.id === id.slice(0, 32) ? ''
      : ` Variabelns profil heter ${cleanText(envProfile.id)}; i raden heter profilen som dealern, så driftläget måste sättas igen när platsen flyttas in i raden.`}`);

    // Kontroll 4: profilens release och endpointens image. En plats i raden bär ingen release: motorns egen gäller.
    if (profile) {
      if (fromRow && !renderRelease) check(entry.checks, 'release', 'AVVIKER', 'Platsen står i dealerns rad och följer motorns release, men Render saknar CROUPIER_MOVING_SPEECH_RELEASE_SHA256.');
      else if (!release) check(entry.checks, 'release', 'OLÄST', 'Profilens release kunde inte jämföras: release.json kunde inte läsas.');
      else if (fromRow) check(entry.checks, 'release', profile.releaseDigest === release ? 'OK' : 'AVVIKER', profile.releaseDigest === release
        ? `Platsen i raden följer motorns release, samma som release.json (${short(release)}).`
        : `Platsen i raden följer motorns release ${short(profile.releaseDigest)}, men release.json har ${short(release)}.`);
      else if (profile.releaseDigest === release) check(entry.checks, 'release', 'OK', `Profilen har samma release som release.json (${short(release)}).`);
      else check(entry.checks, 'release', 'AVVIKER', `Profilen har release ${short(profile.releaseDigest) ?? 'utan digest'}, men release.json har ${short(release)}.`);
      if (!endpoints) check(entry.checks, 'image', 'OLÄST', `Endpointen ${profile.endpointId} kunde inte kontrolleras: RunPod kunde inte läsas.`);
      else if (!endpoint) check(entry.checks, 'image', 'AVVIKER', `Endpointen ${profile.endpointId} finns inte på RunPod-kontot.`);
      else if (!releaseImage) check(entry.checks, 'image', 'OLÄST', `Endpointen ${profile.endpointId} kör ${entry.facts.endpoint.image}; images.json har ingen image för releasen att jämföra med.`);
      else if (imageDigest(endpoint.image) === releaseImage) check(entry.checks, 'image', 'OK', `Endpointen ${profile.endpointId} kör imagen ${short(releaseImage)}, som images.json anger för releasen.`);
      else check(entry.checks, 'image', 'AVVIKER', `Endpointen ${profile.endpointId} kör ${entry.facts.endpoint.image}, men images.json anger ${short(releaseImage)} för releasen.`);
      // Kontroll 11: endpointen följer repots mall, som en ny plats skapas ur (Sätt upp tal).
      if (template && endpoint) {
        const differs = templateDifferences(endpoint, template);
        check(entry.checks, 'mall', differs.length ? 'AVVIKER' : 'OK', differs.length
          ? `Endpointen ${profile.endpointId} avviker från repots mall (${TALPLATS_TEMPLATE_FILE}): ${differs.join('; ')}.`
          : `Endpointen ${profile.endpointId} följer repots mall: samma GPU-pooler, datacenter, tomgång och tidsgräns.`);
      }
    }

    // Kontroll 6: driftläge och antagning.
    if (profile && (bank?.enabled || envBank)) {
      if (!drift || drift.error) check(entry.checks, 'driftläge', 'OLÄST', `Driftläget kunde inte läsas${drift?.error ? ` (${cleanText(drift.error)})` : ''}.`);
      else {
        const mode = drift.desired?.mode, label = MODES[mode] ?? 'okänt läge';
        if (mode === 'off') check(entry.checks, 'driftläge', 'AVVIKER', 'Driftläget är Av, så dealern talar inte.');
        // Läget står kvar på en profil som bytt namn (Veras flytt in i raden 11 november): motorn nekar varje försök.
        else if (typeof drift.desired?.profileId === 'string' && drift.desired.profileId !== profile.id) {
          check(entry.checks, 'driftläge', 'AVVIKER', `${label} står på profilen ${cleanText(drift.desired.profileId)}, men dealerns profil är ${cleanText(profile.id)}, så motorn tar inte emot tal. Slå på på kortet Tal skriver om läget.`);
        } else if (drift.admission?.allowed === true) check(entry.checks, 'driftläge', 'OK', `${label}: motorn tar emot tal.`);
        else if (drift.admission?.reasonCode === 'drift_busy') check(entry.checks, 'driftläge', 'OK', `${label}: banan är upptagen just nu och tar emot tal när den är ledig.`);
        else check(entry.checks, 'driftläge', 'AVVIKER', `${label}, men motorn tar inte emot tal: ${reasonText(drift.admission?.reasonCode)}.`);
      }
    }
    dealers.push(entry);
  }

  const all = [...global.checks, ...dealers.flatMap(d => d.checks)];
  const deviations = all.filter(c => c.status === 'AVVIKER').length;
  const warnings = [
    ...global.checks.filter(c => c.status === 'AVVIKER').map(c => ({ file: null, line: null, category: 'avvikelse', detail: `globalt: ${c.text}` })),
    ...dealers.flatMap(d => d.checks.filter(c => c.status === 'AVVIKER').map(c => ({ file: null, line: null, category: 'avvikelse', detail: `${d.id}: ${c.text}` }))),
    ...unreadable.map(u => ({ file: null, line: null, category: 'oläst', detail: `${u.source}: ${u.reason}` })),
  ];
  return {
    schemaVersion: 1, generatedAt, dealer: only,
    global, dealers, unreadable, warnings,
    summary: { ok: all.filter(c => c.status === 'OK').length, deviations, info: all.filter(c => c.status === 'INFO').length, unread: all.filter(c => c.status === 'OLÄST').length },
    exitCode: unreadable.length ? 2 : deviations ? 1 : 0,
  };
}

// ---- Utskrift -------------------------------------------------------------------------------------------------------
const fmtNum = value => (value === null || value === undefined ? '?' : String(value).replace('.', ','));

export function renderText(report) {
  const lines = [`Tal: läget just nu${report.generatedAt ? ` (${report.generatedAt.slice(0, 16).replace('T', ' ')} UTC)` : ''}`, ''];
  const f = report.global.facts;
  const checkLine = c => `  ${c.status.padEnd(7)} ${c.text}`;
  lines.push('Globalt');
  if (f.repo) lines.push(`  Repot: release.json ${f.repo.release ?? '?'}; images.json ${f.repo.releaseImage ? `har imagen ${f.repo.releaseImage} för releasen` : 'har ingen image för releasen'}; Dealer Factory låser ${f.repo.factoryWorkerImage ?? 'ingen image'}`);
  if (f.render) lines.push(`  Render croupier-v3: image ${f.render.image ?? 'saknas'}, release ${f.render.release ?? 'saknas'}, ${count(f.render.profiles ?? 0, 'driftprofil', 'driftprofiler')}, bankkarta ${f.render.bankRecords === null ? 'saknas' : f.render.bankRecords.length ? f.render.bankRecords.join(', ') : 'tom (talbankerna kommer från projektet)'}`);
  if (f.places) lines.push(`  GPU-platser: ${f.places.rows} i dealernas rader, ${f.places.env} bara i miljövariabeln (högst ${f.places.limit})`);
  if (f.vercel) lines.push(`  Vercel scoutgaming: ${typeof f.vercel.profiles === 'number' ? count(f.vercel.profiles, 'driftprofil', 'driftprofiler') : `driftprofilerna ${f.vercel.profiles}`}`);
  if (f.runpod) {
    lines.push(`  RunPod: saldo ${f.runpod.balanceUsd === null ? 'okänt' : `${fmtNum(f.runpod.balanceUsd.toFixed(2))} USD`}, ${count(f.runpod.endpoints.length, 'endpoint', 'endpoints')} med workerns image`);
    for (const e of f.runpod.endpoints) lines.push(`    ${e.id} ${e.name.padEnd(38)} image ${e.image}  min ${fmtNum(e.min)} max ${fmtNum(e.max)} idle ${fmtNum(e.idleS)} s  ${e.dealer ? `driftprofil för ${e.dealer}` : 'utanför produktionen'}`);
  }
  if (f.elevenlabs) lines.push(`  ElevenLabs: ${count(f.elevenlabs.voices, 'röst', 'röster')} kontrollerade`);
  for (const c of report.global.checks) lines.push(checkLine(c));

  for (const d of report.dealers) {
    lines.push('', d.id);
    const v = d.facts.voice;
    lines.push(`  Röst: ${v ? `${v.provider} ${v.voiceId}${v.name ? ` "${v.name}"${v.category ? ` (${v.category})` : ''}` : ''}, modell ${v.modelId ?? '-'}, språk ${v.language ?? '-'}, talprofilen ${v.state}` : 'ingen sparad'}`);
    const b = d.facts.bank;
    lines.push(`  Talbank: ${b ? `${b.bankHash} byggd ${b.built ?? '?'}, ${b.enabled ? 'på' : 'av'}` : 'ingen i projektet'}${d.facts.envBank ? '; finns också i Renders bankkarta' : ''}`);
    const p = d.facts.profile;
    lines.push(`  Driftprofil: ${p ? `${p.id}, endpoint ${p.endpointId}, release ${p.release ?? '?'}, talbank ur ${p.bank === 'projektet' ? 'projektet' : `Render (${p.bank})`}, plats ur ${p.source}` : 'ingen'}`);
    const e = d.facts.endpoint;
    if (e) lines.push(`  Endpoint: ${e.name}, image ${e.image}, min ${fmtNum(e.min)} max ${fmtNum(e.max)} idle ${fmtNum(e.idleS)} s`);
    const t = d.facts.takes;
    if (t) lines.push(`  Repliker: ${count(t.total, 'tagning', 'tagningar')}, ${t.played} spelas${t.byVoice.length ? `; röster: ${t.byVoice.map(x => `${x.voiceId ?? 'okänd'}${x.name ? ` "${x.name}"` : ''}${x.profile ? ' (talprofilens)' : ''} ${x.takes}`).join(', ')}` : ''}`);
    const dr = d.facts.drift;
    if (dr) lines.push(`  Driftläge: ${dr.mode}, ${dr.worker}, antagning ${dr.admission}`);
    for (const c of d.checks) lines.push(checkLine(c));
  }
  if (!report.dealers.length) lines.push('', report.dealer ? `${report.dealer}: hittades inte.` : 'Ingen dealer har röst, talbank, driftprofil eller repliker.');
  const s = report.summary;
  lines.push('', `Sammanfattning: ${s.ok} OK, ${s.deviations} AVVIKER, ${s.info} upplysningar${s.unread ? `, ${s.unread} kunde inte avgöras` : ''}. Inga värden skrevs ut.`);
  if (report.unreadable.length) lines.push(`Kunde inte läsas: ${report.unreadable.map(u => `${u.source} (${u.reason})`).join('; ')}.`);
  return lines.join('\n');
}

// ---- Läsare (tunna, med injicerbart nät och databas) ----------------------------------------------------------------
export class ReadError extends Error { constructor(reason) { super(reason); this.name = 'ReadError'; } }

// Felet bär bara status eller nätkod, aldrig URL, huvud eller svarstext.
async function getJson(fetchImpl, url, { method = 'GET', headers = {}, body } = {}) {
  let response;
  try { response = await fetchImpl(url, { method, headers: { Accept: 'application/json', ...headers }, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) }); }
  catch (error) { throw new ReadError(error?.name === 'TimeoutError' || error?.name === 'AbortError' ? `tidsgräns ${TIMEOUT_MS / 1000} s` : 'nätfel'); }
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  return { status: response.status, ok: response.ok, data };
}
const bearer = key => ({ Authorization: `Bearer ${key}` });
const guard = async work => { try { return await work(); } catch (error) { return { error: error instanceof ReadError ? error.message : 'läsningen avbröts' }; } };

/** Renders variabler, en i taget (GET /v1/services/<id>/env-vars/<namn>); en variabel som inte finns ger null. */
export async function readRenderVariables({ fetchImpl = fetch, key, serviceId, names }) {
  if (!key) throw new ReadError('RENDER_API_KEY saknas');
  const values = {};
  for (const name of names) {
    const res = await getJson(fetchImpl, `https://api.render.com/v1/services/${serviceId}/env-vars/${name}`, { headers: bearer(key) });
    if (res.status === 404) { values[name] = null; continue; }
    if (!res.ok || typeof res.data?.value !== 'string') throw new ReadError(`${name}: HTTP ${res.status}`);
    values[name] = res.data.value;
  }
  return values;
}

/** Vercels produktionsvärde för en variabel: listan ger id:t, sedan läses bara den variabeln. */
export async function readVercelVariable({ fetchImpl = fetch, token, team, project, name }) {
  if (!token) throw new ReadError('VERCEL_TOKEN_SCOUTGAMING saknas');
  const list = await getJson(fetchImpl, `https://api.vercel.com/v10/projects/${project}/env?teamId=${team}`, { headers: bearer(token) });
  if (!list.ok || !Array.isArray(list.data?.envs)) throw new ReadError(`HTTP ${list.status}`);
  const row = list.data.envs.find(e => e?.key === name && Array.isArray(e.target) && e.target.includes('production'));
  if (!row) return null;
  const one = await getJson(fetchImpl, `https://api.vercel.com/v1/projects/${project}/env/${encodeURIComponent(row.id)}?teamId=${team}`, { headers: bearer(token) });
  if (!one.ok || typeof one.data?.value !== 'string') throw new ReadError(`${name}: HTTP ${one.status}`);
  return one.data.value;
}

/** RunPods serverless-endpoints (v2, samma lista som tools/image-inventory.mjs): bara id, namn, image, workers, GPU-pooler,
 * datacenter och tidsgräns (ms). */
export async function readRunpodEndpoints({ fetchImpl = fetch, key }) {
  if (!key) throw new ReadError('RUNPOD_API_KEY_JAKOB_PRIVAT saknas');
  const endpoints = [];
  const names = list => (Array.isArray(list) ? list.filter(item => typeof item === 'string').map(cleanText) : null);
  let cursor = null;
  for (let page = 0; page < 20; page++) {
    const res = await getJson(fetchImpl, `https://api.runpod.io/v2/serverless${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, { headers: bearer(key) });
    if (!res.ok || !Array.isArray(res.data?.endpoints)) throw new ReadError(`HTTP ${res.status}`);
    for (const e of res.data.endpoints) {
      if (!RUNPOD_ID.test(e?.id ?? '')) continue;
      endpoints.push({ id: e.id, name: cleanText(e.name), image: typeof e.image === 'string' ? e.image : null,
        min: Number.isFinite(e.workers?.min) ? e.workers.min : null, max: Number.isFinite(e.workers?.max) ? e.workers.max : null,
        idle: Number.isFinite(e.workers?.idleTimeout) ? e.workers.idleTimeout : null,
        pools: names(e.gpu?.pools), dataCenterIds: names(e.dataCenterIds), timeout: Number.isFinite(e.timeout) ? e.timeout : null });
    }
    if (!res.data.pagination?.hasNextPage) return { endpoints };
    if (!res.data.pagination.nextCursor || res.data.pagination.nextCursor === cursor) throw new ReadError('sidindelningen kunde inte följas');
    cursor = res.data.pagination.nextCursor;
  }
  throw new ReadError('för många sidor');
}

export async function readRunpodBalance({ fetchImpl = fetch, key }) {
  if (!key) throw new ReadError('RUNPOD_API_KEY_JAKOB_PRIVAT saknas');
  const res = await getJson(fetchImpl, 'https://api.runpod.io/graphql', { method: 'POST', headers: { ...bearer(key), 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'query { myself { clientBalance } }' }) });
  const balance = res.data?.data?.myself?.clientBalance;
  if (!res.ok || !Number.isFinite(balance)) throw new ReadError(res.ok ? 'svaret saknar saldo' : `HTTP ${res.status}`);
  return { balance };
}

/** Rösterna hos ElevenLabs, med samma uppslag som motorn (GET /v1/voices/<id>); en röst som inte finns ger null. */
export async function readElevenLabsVoices({ fetchImpl = fetch, key, voiceIds }) {
  if (!key) throw new ReadError('ELEVENLABS_API_KEY saknas');
  const voices = {};
  for (const id of [...new Set(voiceIds)].filter(v => /^[A-Za-z0-9_-]{1,64}$/.test(v))) {
    const res = await getJson(fetchImpl, `https://api.elevenlabs.io/v1/voices/${encodeURIComponent(id)}`, { headers: { 'xi-api-key': key } });
    if (res.ok && res.data?.voice_id === id) voices[id] = { name: cleanText(res.data.name), category: cleanText(res.data.category) };
    else if ([400, 404].includes(res.status)) voices[id] = null;
    else throw new ReadError(`HTTP ${res.status}`);
  }
  return { voices };
}

/** Projektet, de inspelade replikerna och driftraden, i en READ ONLY-transaktion som alltid rullas tillbaka. */
export async function readNeon({ connect, scope }) {
  const client = await connect();
  try {
    await client.query('BEGIN READ ONLY');
    const args = [scope.environmentId, scope.workspaceId];
    const project = (await client.query("SELECT value FROM croupier_studio.documents WHERE environment_id=$1 AND workspace_id=$2 AND kind='project'", args)).rows[0]?.value ?? null;
    const takes = (await client.query("SELECT id, record->'classification' AS classification FROM croupier_studio.media_records WHERE environment_id=$1 AND workspace_id=$2 AND record->'classification' ? 'recordedSpeech'", args)).rows
      .map(row => ({ id: String(row.id), classification: plain(row.classification) ? row.classification : null }));
    const driftRow = (await client.query('SELECT state FROM croupier_studio.moving_drift_control WHERE environment_id=$1', [scope.environmentId])).rows[0]?.state ?? null;
    const nowMs = Number((await client.query('SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS now_ms')).rows[0]?.now_ms);
    return { project, takes, driftRow, nowMs };
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    await client.end().catch(() => {});
  }
}

/** En driftlagring som bara läser: controllerns vy över den redan lästa raden, utan lås och utan skrivning. */
export function readOnlyDriftStore({ row, nowMs, dealerId }) {
  return Object.freeze({ async transact(work) {
    const dealersState = plain(row?.dealers) ? row.dealers : null;
    const previous = dealersState && Object.hasOwn(dealersState, dealerId) ? structuredClone(dealersState[dealerId]) : null;
    return work(previous, nowMs).value;
  } });
}

/** Driftläget per dealer med driftprofil, som Admin räknar det (moving-drift-admin.mjs): en dokumentbank ger profilens bankHash. */
export async function driftStatuses({ profiles, project, row, nowMs }) {
  const result = {};
  const configuration = Object.freeze({ profiles: profiles ?? [] });
  for (const profile of profiles ?? []) {
    try {
      let effective = profile;
      if (!HEX64.test(profile.bankHash ?? '')) {
        const bank = documentBank(project, profile.dealerId);
        if (!bank?.enabled) { result[profile.dealerId] = { error: 'ingen talbank som är på' }; continue; }
        effective = movingDriftDealerProfile(movingDriftConfigurationWithBank(configuration, profile.dealerId, bank.bankHash), profile.dealerId);
      }
      const controller = createMovingDriftController({ store: readOnlyDriftStore({ row, nowMs, dealerId: profile.dealerId }), profiles: [effective],
        capabilities: { connected: true, requireExecutor: true } });
      result[profile.dealerId] = publicMovingDriftStatus(await controller.status());
    } catch (error) { result[profile.dealerId] = { error: typeof error?.code === 'string' ? error.code : 'okänt fel' }; }
  }
  return result;
}

/** Repot: release.json, images.json (releasen per image ur release.json i imagens commit), mallen för en ny plats och Dealer Factorys lås. */
export function readRepo(root = toolRoot, { read = path => readFileSync(resolve(root, path), 'utf8'), gitShow = defaultGitShow(root) } = {}) {
  const out = { releaseSha256: null, images: null, factoryWorkerImage: null, template: null, errors: [] };
  try { const value = JSON.parse(read('services/moving-gpu-worker/release.json')).releaseSha256; out.releaseSha256 = HEX64.test(value ?? '') ? value : null; }
  catch { out.errors.push('services/moving-gpu-worker/release.json kunde inte läsas'); }
  // Mallen prövas som workern prövar den (kinds/talplats.mjs talplatsTemplate).
  try {
    const value = talplatsTemplate(JSON.parse(read(TALPLATS_TEMPLATE_FILE)));
    out.template = { pools: [...value.gpu.pools].sort(), dataCenterIds: [...value.dataCenterIds].sort(), idleTimeout: value.workers.idleTimeout, timeout: value.timeout };
  } catch { out.errors.push(`${TALPLATS_TEMPLATE_FILE} kunde inte läsas`); }
  try {
    const ledger = JSON.parse(read('docs/operations/images.json'));
    out.images = (ledger.versions ?? []).map(v => {
      const worker = (v.tags ?? []).some(tag => /^sha-[0-9a-f]{40}$/.test(tag)) && /^[0-9a-f]{40}$/.test(v.commit ?? '');
      let release = null;
      if (worker && v.status !== 'raderad') {
        try { const value = JSON.parse(gitShow(`${v.commit}:services/moving-gpu-worker/release.json`)).releaseSha256; release = HEX64.test(value ?? '') ? value : null; } catch { release = null; }
      }
      return { digest: v.digest, release, created: v.created ?? null, status: v.status };
    });
  } catch { out.errors.push('docs/operations/images.json kunde inte läsas'); }
  try {
    const text = read('services/studio-worker/dealer-factory/dealer_factory/speech_series.py');
    const block = /DEFAULT_WORKER_IMAGE\s*=\s*\(([^)]*)\)/.exec(text)?.[1] ?? /DEFAULT_WORKER_IMAGE\s*=\s*(.*)/.exec(text)?.[1] ?? '';
    out.factoryWorkerImage = /([0-9a-f]{64})/.exec(block)?.[1] ?? null;
  } catch { out.errors.push('Dealer Factorys speech_series.py kunde inte läsas'); }
  return out;
}

function defaultGitShow(root) {
  return spec => execFileSync('git', ['show', spec], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
}

function gitLine(args, cwd) {
  try { return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim() || null; } catch { return null; }
}
/** Denna checkouts rot och, i en worktree, huvudcheckoutens. */
export function checkoutRoots(cwd = toolRoot) {
  const top = gitLine(['rev-parse', '--show-toplevel'], cwd), common = gitLine(['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd);
  return [...new Set([top && resolve(top), common && dirname(resolve(common)), cwd].filter(Boolean))];
}

/** Nyckelvärden: med envFile bara den filen, annars .env.local i checkoutsen och processmiljön (processmiljön vinner). */
export function loadValues({ envFile = null, roots = checkoutRoots(), processEnv = process.env, read = path => readFileSync(path, 'utf8') } = {}) {
  if (envFile) {
    try { return { values: parseEnv(read(resolve(envFile))), error: null }; }
    catch { return { values: {}, error: 'env-filen kunde inte läsas' }; }
  }
  const merged = {};
  for (const root of [...roots].reverse()) { try { Object.assign(merged, parseEnv(read(resolve(root, '.env.local')))); } catch { /* filen saknas */ } }
  for (const [name, value] of Object.entries(processEnv)) if (/^[A-Z][A-Z0-9_]*$/.test(name) && value) merged[name] = value;
  return { values: merged, error: null };
}

/** pg ur spelmotorns låsta beroenden (denna checkout, sedan huvudcheckouten); TLS mot värdnamnet. tools/tal-budget.mjs ansluter samma väg. */
export function defaultConnect(url, roots = checkoutRoots(), { applicationName = 'tal-status' } = {}) {
  return async () => {
    let pg = null;
    for (const root of roots) { try { pg = createRequire(resolve(root, 'services/game/package.json'))('pg'); break; } catch { /* nästa */ } }
    if (!pg) throw new ReadError('pg saknas i services/game (npm ci där)');
    let parsed;
    try { parsed = new URL(url); } catch { throw new ReadError('SCOUTGAMING_MAIN_APP_URL är ingen databasadress'); }
    for (const parameter of ['sslmode', 'channel_binding', 'sslrootcert']) parsed.searchParams.delete(parameter);
    const client = new pg.Client({ connectionString: parsed.href, ssl: { rejectUnauthorized: true, servername: parsed.hostname },
      connectionTimeoutMillis: TIMEOUT_MS, query_timeout: TIMEOUT_MS, statement_timeout: TIMEOUT_MS, application_name: applicationName });
    client.on('error', () => {});
    try { await client.connect(); }
    catch (error) { throw new ReadError(/^[0-9A-Z]{5}$/.test(String(error?.code ?? '')) ? `SQLSTATE ${error.code}` : `anslutningsfel${error?.code ? ` ${String(error.code).slice(0, 20)}` : ''}`); }
    return client;
  };
}

// ---- Körning --------------------------------------------------------------------------------------------------------
export function parseArgs(argv) {
  const options = { dealer: null, json: false, envFile: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') options.json = true;
    else if (a === '--dealer' && argv[i + 1] && DEALER_ID.test(argv[i + 1])) options.dealer = argv[++i];
    else if (a === '--env-file' && argv[i + 1] && !argv[i + 1].startsWith('--')) options.envFile = argv[++i];
    else throw Object.assign(new Error(USAGE), { usage: true });
  }
  return options;
}

/** Läser alla källor (en källa som inte kan läsas fäller inte de andra), bygger rapporten och skriver ut den. */
export async function runTalStatus(argv, { fetchImpl = fetch, values: given, connect, root = toolRoot, out = line => process.stdout.write(`${line}\n`),
  now = () => new Date(), repo, registry, environments } = {}) {
  const options = parseArgs(argv);
  const loaded = given ? { values: given, error: null } : loadValues({ envFile: options.envFile });
  const env = loaded.values;
  const keys = {
    render: env.RENDER_API_KEY,
    vercel: env.VERCEL_TOKEN_SCOUTGAMING ?? env.VERCEL_TOKEN,
    runpod: env.RUNPOD_API_KEY_JAKOB_PRIVAT,
    elevenlabs: env.ELEVENLABS_API_KEY,
    database: env.SCOUTGAMING_MAIN_APP_URL,
  };
  const services = registry ?? JSON.parse(readFileSync(resolve(root, 'tools/render-services.json'), 'utf8'));
  const production = (environments ?? JSON.parse(readFileSync(resolve(root, 'tools/environments.json'), 'utf8')));
  const main = production.environments.find(item => item.id === 'main');
  const engineId = Object.values(services.services).find(s => s.role === 'engine' && s.production)?.id;
  const missingFile = loaded.error ? { error: loaded.error } : null;

  const inputs = { repo: repo ?? readRepo(root) };
  inputs.renderEngine = missingFile ?? await guard(async () => {
    const v = await readRenderVariables({ fetchImpl, key: keys.render, serviceId: engineId, names: ENGINE_VARIABLES });
    return { image: v.CROUPIER_MOVING_SPEECH_IMAGE, release: v.CROUPIER_MOVING_SPEECH_RELEASE_SHA256, profilesJson: v.CROUPIER_STUDIO_MOVING_DRIFT_PROFILES, bankRecordsJson: v.CROUPIER_MOVING_SPEECH_BANK_RECORDS };
  });
  inputs.vercel = missingFile ?? await guard(async () => ({ profilesJson: await readVercelVariable({ fetchImpl, token: keys.vercel, team: production.vercelTeam, project: main.vercel.projectId, name: VERCEL_PROFILES }) }));
  inputs.runpod = missingFile ?? await guard(() => readRunpodEndpoints({ fetchImpl, key: keys.runpod }));
  inputs.runpodBalance = missingFile ?? await guard(() => readRunpodBalance({ fetchImpl, key: keys.runpod }));
  inputs.neon = missingFile ?? await guard(async () => {
    if (!keys.database) throw new ReadError('SCOUTGAMING_MAIN_APP_URL saknas');
    return readNeon({ connect: connect ?? defaultConnect(keys.database), scope: main.scope });
  });
  const voiceIds = (Array.isArray(inputs.neon?.project?.dealers) ? inputs.neon.project.dealers : [])
    .map(d => d?.speechProfile?.voice).filter(v => v?.provider === 'elevenlabs' && typeof v.voiceId === 'string').map(v => v.voiceId);
  inputs.elevenlabs = missingFile ?? await guard(() => readElevenLabsVoices({ fetchImpl, key: keys.elevenlabs, voiceIds }));
  // Driftläget räknas för de profiler som gäller (raden först), med motorns release för en plats i raden.
  const envProfiles = inputs.renderEngine.error ? null : parseProfiles(inputs.renderEngine.profilesJson);
  const profiles = inputs.neon.error || envProfiles?.error ? null : effectiveProfiles({ envProfiles, project: inputs.neon.project,
    release: inputs.renderEngine.release }).configuration.profiles;
  inputs.drift = Array.isArray(profiles)
    ? await driftStatuses({ profiles, project: inputs.neon.project, row: inputs.neon.driftRow, nowMs: inputs.neon.nowMs }) : {};

  const report = buildTalStatus(inputs, { dealer: options.dealer, generatedAt: now().toISOString() });
  out(options.json ? JSON.stringify(report, null, 2) : renderText(report));
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runTalStatus(process.argv.slice(2)).then(report => { process.exitCode = report.exitCode; }, error => {
    // Felet bär aldrig nycklar: de finns bara i anropens huvuden.
    process.stderr.write(`${error?.usage ? error.message : 'tal-status avbröts.'}\n`);
    process.exitCode = 2;
  });
}
