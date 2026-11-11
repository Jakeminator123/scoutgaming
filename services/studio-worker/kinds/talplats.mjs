// Jobbtypen talplats: dealerns GPU-plats, en egen serverless-endpoint hos RunPod (dealers[].movingEndpoint). Admin köar jobbet
// (POST /admin-app/api/jobs/talplats/<dealer>, apps/admin/lib/talplats-route.mjs) och väljer sättet i payload:
//
//   overta  endpointId: dealerns endpoint i miljövariabeln CROUPIER_STUDIO_MOVING_DRIFT_PROFILES (Maud, Vera). Inget skapas.
//   skapa   endpointId null. Jobbet skapar scoutgaming-moving-<dealer> ur repots mall (services/moving-gpu-worker/endpoint.json:
//           GPU-pooler, datacenter, tomgång, tidsgräns, skalning, flashboot, disk, portar och registry-inloggningens namn)
//           med produktionens image (den enda versionen i docs/operations/images.json som är bokförd för repots release,
//           services/moving-gpu-worker/release.json) och motorns adress i MOVING_CALLBACK_ORIGIN; 0 workers i vila, högst 1.
//           Ingen annan endpoint är förlaga. Imagen är privat på GHCR, så endpointen behöver kontots registry-inloggning:
//           mallen anger dess namn och jobbet läser id:t hos RunPod (GET /v2/registries), som aldrig står i repot.
//           Finns redan en endpoint med det namnet (också med ett tillägg efter ett blanksteg, som " -fb") faller jobbet
//           innan något skapas och rör den inte: den står varken i raden eller variabeln (ett labbs, eller en rest av ett
//           tidigare försök), och ledaren avgör. Så skapar en omkörning aldrig en dubblett och tar aldrig tyst över något.
//
// Sedan läser jobbet tillbaka konfigurationen, workerlistan och hälsan och kontrollerar det motorn kräver
// (services/game/speech/moving/moving-speech-runpod.mjs readV2: workers min 0 eller 1 och max 1, tomgång högst 60 s,
// tidsgräns högst 180 s, en GPU, typen QUEUE, imagen, och motorns adress). Först då lämnas platsen till Admin
// (POST /admin-app/api/jobs/<id>/talplats), som prövar den mot projektet och sparar raden.
//
// RunPods management-API v2 (https://api.runpod.io/v2, docs.runpod.io/api-reference-v2): POST /serverless skapar,
// GET /serverless och /serverless/{id} läser, GET /serverless/{id}/workers listar workers, DELETE /serverless/{id} raderar,
// GET /registries listar registry-inloggningarna ({id, name}); hälsan är GET https://api.runpod.ai/v2/{id}/health. REST v1
// (rest.runpod.io) pensioneras 15 november 2026 och används inte.
//
// Radering: bara en endpoint som det här försöket självt skapade, och bara när den inte uppfyller kraven, när jobbet faller
// innan Admin anropats, eller när Admin slutligt nekat platsen och inget tidigare svar kan ha sparat den. Aldrig en endpoint
// som fanns i kontots lista före skapandet eller en övertagen (ur miljövariabeln), och aldrig en som Admin säger
// hör till en annan dealer. Är Admins utfall okänt lämnas den skapade endpointen och står i journalen; en omkörning stannar
// vid namnet tills ledaren avgjort. När jobbet skapat endpointen bokför det det i sin progress (steget skapad.<endpointId>,
// studioTalplatsCreatedStep).
//
// Ta bort GPU-plats (payload {dealerId, endpointId, bort}, köat av Admins POST /admin-app/api/jobs/talplats/<dealer>/bort):
// raderar dealerns endpoint hos RunPod bara när den inte är skyddad, Admin bekräftar att ingen rad eller profil har den och
// att jobbet i bort skapade just den (GET /admin-app/api/jobs/<id>/talplats), RunPod svarar med exakt det id:t och namnet
// scoutgaming-moving-<dealer>, och endpointen är tom sedan motorn hunnit släppa den (removePlace nedan).
//
// Kostnad: att skapa en endpoint med 0 workers kostar inget; GPU-tid betalas först när ett jobb körs på den. PLAN och BETALT
// skrivs ändå (0 USD) för skapandet. Nyckeln, signerade adresser och miljövariablernas värden skrivs aldrig i journal, logg
// eller fel.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { MOVING_SPEECH_LIMITS } from '../../game/speech/moving/moving-speech-limits.mjs';
import { STUDIO_TALPLATS_SKYDDADE, studioTalplatsCreatedStep } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
/** Repots filer som jobbet läser med sökväg (Dockerfilen kopierar dem; test/image.test.mjs jämför). */
export const TALPLATS_REPO_FILES = Object.freeze(['docs/operations/images.json', 'services/moving-gpu-worker/release.json']);
/** Mallen för en ny GPU-plats, läst med sökväg på samma sätt (Dockerfilen kopierar den; test/image.test.mjs jämför). */
export const TALPLATS_TEMPLATE_FILE = 'services/moving-gpu-worker/endpoint.json';
export const RUNPOD_MANAGEMENT = 'https://api.runpod.io/v2';
export const RUNPOD_SERVERLESS = 'https://api.runpod.ai/v2';
export const TALPLATS_IMAGE_PACKAGE = 'ghcr.io/jakeminator123/moving-gpu-worker';
/** Talworkerns miljövariabler (docs/environment-variables.json, runpod-gpu-worker) som en ny plats får bära; inga hemligheter.
 * Den första, motorns adress, sätter jobbet; mallen får bära de andra. */
export const TALPLATS_WORKER_ENV = Object.freeze(['MOVING_CALLBACK_ORIGIN', 'NVIDIA_DRIVER_CAPABILITIES', 'MOVING_BANK_STORE']);
const ENDPOINT = /^[a-z0-9]{8,40}$/, REGISTRY = /^[a-z0-9]{8,40}$/, DIGEST = /^sha256:[a-f0-9]{64}$/, SHA = /^[a-f0-9]{64}$/;
const ADMIN_CALL_MS = 60_000, ADMIN_RETRIES = 5, RUNPOD_CALL_MS = 30_000, RUNPOD_TRIES = 3, HEALTH_TRIES = 12, HEALTH_WAIT_MS = 5_000;
/**
 * Ta bort GPU-plats väntar så här länge efter Admins ja innan endpointen ens prövas för radering. Motorn läser projektet var
 * 30:e sekund (MOVING_SPEECH_REGISTRY_INTERVAL_MS i services/game/speech/moving/moving-speech-registry.mjs) och stänger då
 * dealerns bana: hennes försök avbryts och den varma workern sätts till 0. Raderas endpointen före det kan ett öppet försök
 * på den aldrig släppas i talets journal (en öppen GPU-session i miljön stoppar allt rörligt tal, postgres-speech-journal.mjs).
 */
export const TALPLATS_REMOVE_SETTLE_MS = 90_000;
/** Sedan ska endpointen vara tom (inga jobb i kö eller pågående, ingen arbetande worker): så många läsningar med väntan emellan. */
const DRAIN_TRIES = 12, DRAIN_WAIT_MS = 15_000;
// Admins svar som räknats ut ur det sparade projektet: platsen står inte i raden, oavsett vad tidigare försök fick för svar.
const PROJECT_CHECKED = new Set(['studio_talplats_invalid', 'studio_talplats_exists', 'studio_talplats_env_differs',
  'studio_talplats_limit', 'studio_dealer_not_found']);
// Admins svar som säger att endpointen används av en annan dealer: den raderas aldrig, hur säkert svaret än är.
const IN_USE = new Set(['studio_talplats_endpoint_taken']);

export const failure = (code, detail) => Object.assign(new Error(code), { code, detail: String(detail ?? '').slice(0, 300) });
export const talplatsName = dealerId => `scoutgaming-moving-${dealerId}`;
/** Namnet hos RunPod är platsens namn, exakt eller med ett tillägg efter ett blanksteg (" -fb"); "…-kevin" är inte "…-kevin-v3". */
export const talplatsSameName = (value, name) => typeof value === 'string' && (value.trim() === name || value.startsWith(`${name} `));
export const talplatsAdminUrl = (origin, jobId) => `${origin}/admin-app/api/jobs/${jobId}/talplats`;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const sorted = list => (Array.isArray(list) ? [...list].sort() : list);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// RunPods feltext utan adresser eller långa tecken­följder (en nyckel eller signatur skulle aldrig hamna i journalen).
const scrub = text => String(text ?? '').replace(/https?:\/\/\S+/g, '<adress>').replace(/[A-Za-z0-9_\-+/=]{24,}/g, '<…>').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 160);

// --- Imagen ------------------------------------------------------------------------------------------------------------------

/** Den enda versionen i images.json som är bokförd för releasen (releaseSha256) och inte raderad, som en låst referens. */
export function talplatsImage({ ledger, releaseSha256 }) {
  if (!SHA.test(releaseSha256 ?? '') || ledger?.schemaVersion !== 1 || ledger.package !== TALPLATS_IMAGE_PACKAGE || !Array.isArray(ledger.versions)) {
    throw failure('talplats_image_saknas', 'docs/operations/images.json eller services/moving-gpu-worker/release.json går inte att läsa');
  }
  const bound = ledger.versions.filter(entry => entry?.releaseSha256 === releaseSha256 && entry.status !== 'raderad' && DIGEST.test(entry.digest ?? ''));
  if (bound.length !== 1) throw failure('talplats_image_saknas', `${bound.length} versioner i images.json är bokförda för releasen ${releaseSha256.slice(0, 12)}… (exakt en krävs)`);
  return `${TALPLATS_IMAGE_PACKAGE}@${bound[0].digest}`;
}

/** Imagen för repots release, ur filerna i workerns image. */
export function talplatsRepoImage(root = ROOT) {
  let ledger, releaseSha256;
  try {
    ledger = JSON.parse(readFileSync(join(root, TALPLATS_REPO_FILES[0]), 'utf8'));
    releaseSha256 = JSON.parse(readFileSync(join(root, TALPLATS_REPO_FILES[1]), 'utf8')).releaseSha256;
  } catch { throw failure('talplats_image_saknas', 'docs/operations/images.json eller services/moving-gpu-worker/release.json går inte att läsa'); }
  return talplatsImage({ ledger, releaseSha256 });
}

// --- Mallen ------------------------------------------------------------------------------------------------------------------

const TEMPLATE_KEYS = Object.freeze(['schemaVersion', 'gpu', 'dataCenterIds', 'workers', 'timeout', 'scaling', 'flashboot', 'disk', 'ports', 'registryName', 'env']);
// Ett ord hos RunPod: GPU-pool, datacenter, CUDA-version, skalningstyp, flashboot eller registry-inloggningens namn.
const WORD = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const words = list => Array.isArray(list) && list.length > 0 && list.length <= 32 && new Set(list).size === list.length
  && list.every(item => typeof item === 'string' && WORD.test(item));

/**
 * Repots mall (TALPLATS_TEMPLATE_FILE) prövad till formen: bara kända fält, med RunPods namn och enheter (tidsgränsen i ms,
 * tomgången i s). Namnet, imagen, motorns adress och workers min/max står inte i mallen; dem sätter jobbet. Det motorn kräver
 * (EU-datacenter, tomgång och tidsgräns inom gränserna, en GPU) prövas på kroppen (talplatsShortcomings). Ger mallen, annars
 * talplats_mall_ogiltig.
 */
export function talplatsTemplate(value) {
  const bad = what => failure('talplats_mall_ogiltig', `${TALPLATS_TEMPLATE_FILE}: ${what}`);
  if (!isRecord(value) || value.schemaVersion !== 1) throw bad('schemaVersion 1 saknas');
  const unknown = Object.keys(value).filter(key => !TEMPLATE_KEYS.includes(key)).sort();
  if (unknown.length) throw bad(`okända fält: ${unknown.join(', ')}`);
  const { gpu, workers, scaling, env = {} } = value;
  if (!isRecord(gpu) || Object.keys(gpu).some(key => !['pools', 'minCudaVersion'].includes(key)) || !words(gpu.pools)
    || (gpu.minCudaVersion !== undefined && !(typeof gpu.minCudaVersion === 'string' && WORD.test(gpu.minCudaVersion)))) throw bad('gpu (pools och eventuellt minCudaVersion)');
  if (!words(value.dataCenterIds)) throw bad('dataCenterIds');
  // RunPod godtar tomgång 1–3600 s vid skapandet; motorns gräns prövas på kroppen.
  if (!isRecord(workers) || Object.keys(workers).join() !== 'idleTimeout' || !Number.isInteger(workers.idleTimeout) || workers.idleTimeout < 1) {
    throw bad('workers ska bara ha idleTimeout (s, minst 1); min och max sätter jobbet');
  }
  if (!Number.isInteger(value.timeout)) throw bad('timeout (ms)');
  if (!isRecord(scaling) || typeof scaling.type !== 'string' || !WORD.test(scaling.type)
    || Object.entries(scaling).some(([key, item]) => key !== 'type' && !(Number.isInteger(item) && item >= 0))) throw bad('scaling (type och heltal)');
  if (value.flashboot !== undefined && !(typeof value.flashboot === 'string' && WORD.test(value.flashboot))) throw bad('flashboot');
  if (value.disk !== undefined && !(Number.isInteger(value.disk) && value.disk > 0 && value.disk <= 500)) throw bad('disk (GB)');
  if (value.ports !== undefined && !(Array.isArray(value.ports) && value.ports.length <= 8
    && value.ports.every(port => typeof port === 'string' && /^\d{1,5}\/(?:http|tcp|udp)$/.test(port)))) throw bad('ports');
  if (value.registryName !== undefined && !(typeof value.registryName === 'string' && WORD.test(value.registryName))) throw bad('registryName');
  // Talworkerns kända namn utom motorns adress, som korta texter; värdena skrivs aldrig i felet.
  const carried = TALPLATS_WORKER_ENV.slice(1);
  if (!isRecord(env)) throw bad('env');
  const refused = Object.keys(env).filter(key => !carried.includes(key) || typeof env[key] !== 'string' || !env[key] || env[key].length > 200
    || /[\u0000-\u001f\u007f]/.test(env[key])).sort();
  if (refused.length) throw bad(`env får bara bära ${carried.join(' och ')} som korta texter (inte ${refused.join(', ')})`);
  return value;
}

/** Mallen ur filen i workerns image, läst som images.json; talplatsCreateBody prövar den. */
export function talplatsRepoTemplate(root = ROOT) {
  try { return JSON.parse(readFileSync(join(root, TALPLATS_TEMPLATE_FILE), 'utf8')); }
  catch { throw failure('talplats_mall_saknas', `${TALPLATS_TEMPLATE_FILE} går inte att läsa`); }
}

// --- Kraven ------------------------------------------------------------------------------------------------------------------

/**
 * Bristerna hos en endpoint (GET /v2/serverless/{id}) mot det motorn kräver och det jobbet bestämmer. Tom lista = godkänd.
 *   image, motor   den bundna imagen och spelmotorns ursprung
 *   workersMin     tillåtna min (motorn: 0 eller 1, varm worker; en ny endpoint: 0)
 *   eu             alla datacenter i EU (EU-*, EUR-*) och minst ett
 */
export function talplatsShortcomings(value, { endpointId = null, name = null, image, motor, workersMin = [0, 1], eu = false }) {
  if (!isRecord(value)) return ['svaret är ingen endpoint'];
  const out = [], workers = value.workers;
  if (endpointId !== null && value.id !== endpointId) out.push('id');
  if (name !== null && value.name !== name) out.push('namnet');
  if (value.type !== undefined && value.type !== 'QUEUE') out.push('typen (QUEUE)');
  if (value.image !== image) out.push('imagen (produktionens image för repots release)');
  if (!isRecord(workers) || !workersMin.includes(workers.min) || workers.max !== 1) out.push(`workers (min ${workersMin.join(' eller ')}, max 1)`);
  if (!isRecord(workers) || !Number.isInteger(workers.idleTimeout) || workers.idleTimeout < 0 || workers.idleTimeout * 1000 > MOVING_SPEECH_LIMITS.providerIdleMs) {
    out.push(`tomgången (högst ${MOVING_SPEECH_LIMITS.providerIdleMs / 1000} s)`);
  }
  if (!Number.isInteger(value.timeout) || value.timeout < 1000 || value.timeout > MOVING_SPEECH_LIMITS.executionMs) out.push(`tidsgränsen (högst ${MOVING_SPEECH_LIMITS.executionMs / 1000} s)`);
  if (!isRecord(value.gpu) || value.gpu.count !== 1 || !Array.isArray(value.gpu.pools) || !value.gpu.pools.length) out.push('GPU (en per worker)');
  if (!isRecord(value.env) || value.env.MOVING_CALLBACK_ORIGIN !== motor) out.push('motorns adress (MOVING_CALLBACK_ORIGIN)');
  if (eu && (!Array.isArray(value.dataCenterIds) || !value.dataCenterIds.length || value.dataCenterIds.some(id => typeof id !== 'string' || !/^EUR?-[A-Z0-9-]+$/.test(id)))) out.push('datacenter i EU');
  return out;
}

/**
 * Kroppen till POST /v2/serverless: mallens inställningar (prövade med talplatsTemplate) med jobbets namn, image, motor och
 * 0 workers i vila, högst 1. registry: registry-inloggningens id hos RunPod för mallens registryName, eller null.
 */
export function talplatsCreateBody(template, { dealerId, image, motor, registry = null }) {
  const { gpu, workers, scaling, env = {} } = talplatsTemplate(template);
  return {
    name: talplatsName(dealerId), type: 'QUEUE', image,
    gpu: { pools: [...gpu.pools], count: 1, ...(gpu.minCudaVersion === undefined ? {} : { minCudaVersion: gpu.minCudaVersion }) },
    workers: { min: 0, max: 1, idleTimeout: workers.idleTimeout },
    scaling: { ...scaling },
    timeout: template.timeout,
    flashboot: template.flashboot ?? 'OFF',
    dataCenterIds: [...template.dataCenterIds],
    // Endpointens egna variabler hos RunPod (talworkerns miljö), inte workerns: mallens kända namn och motorns adress.
    env: { ...env, [TALPLATS_WORKER_ENV[0]]: motor },
    ...(template.disk === undefined ? {} : { disk: template.disk }),
    ...(registry ? { registry } : {}),
    ...(template.ports?.length ? { ports: [...template.ports] } : {}),
  };
}

/** Fälten där den skapade endpointen ska vara exakt det som skickades. */
export function talplatsDiffers(value, body) {
  const pick = item => ({ name: item?.name, image: item?.image, workers: [item?.workers?.min, item?.workers?.max, item?.workers?.idleTimeout], timeout: item?.timeout,
    flashboot: item?.flashboot, pools: sorted(item?.gpu?.pools), count: item?.gpu?.count, dataCenterIds: sorted(item?.dataCenterIds), registry: item?.registry ?? null,
    disk: item?.disk ?? null, scaling: item?.scaling?.type, env: Object.keys(item?.env ?? {}).sort(), origin: item?.env?.MOVING_CALLBACK_ORIGIN });
  const [got, sent] = [pick(value), pick(body)];
  if (body.disk === undefined) got.disk = null;
  return Object.keys(sent).filter(key => !same(got[key], sent[key]));
}

/** Workerlistan (GET /v2/serverless/{id}/workers) som motorn läser den: en körande worker kör exakt imagen. */
export function talplatsWorkerShortcomings(list, { image }) {
  if (!isRecord(list) || !Array.isArray(list.workers) || list.workers.length > 100
    || list.endpointVersion !== null && list.endpointVersion !== undefined && (!Number.isSafeInteger(list.endpointVersion) || list.endpointVersion < 0)) return ['workerlistan går inte att läsa'];
  const running = list.workers.filter(worker => worker?.status === 'RUNNING');
  return running.some(worker => worker.image !== image || worker.isStale !== false) ? ['en körande worker har en annan image'] : [];
}

const HEALTH_WORKERS = ['idle', 'running', 'initializing', 'ready', 'throttled', 'unhealthy'], HEALTH_JOBS = ['completed', 'failed', 'inProgress', 'inQueue', 'retried'];
const counter = value => Number.isSafeInteger(value) && value >= 0;
/** Hälsan som motorn läser den (summarizeMovingWorkerHealth): alla räknare, eller null. */
export function talplatsHealth(value) {
  if (!isRecord(value?.workers) || !isRecord(value?.jobs) || HEALTH_WORKERS.some(key => !counter(value.workers[key])) || HEALTH_JOBS.some(key => !counter(value.jobs[key]))) return null;
  return { workers: Object.fromEntries(HEALTH_WORKERS.map(key => [key, value.workers[key]])), jobs: Object.fromEntries(HEALTH_JOBS.map(key => [key, value.jobs[key]])) };
}

// --- Jobbtypen ---------------------------------------------------------------------------------------------------------------

/** Proven byter ut nätet (fetchImpl), filerna (image, template) och väntan (sleep). */
export function createTalplatsKind({ fetchImpl = fetch, image = talplatsRepoImage, template = talplatsRepoTemplate, sleep = wait, retryMs = 15_000,
  healthWaitMs = HEALTH_WAIT_MS, removeSettleMs = TALPLATS_REMOVE_SETTLE_MS, drainWaitMs = DRAIN_WAIT_MS } = {}) {
  return async function runTalplats({ job, journal, signal, env = {} }) {
    const p = job.payload, origin = env.CROUPIER_PUBLIC_ORIGIN, adminToken = env.STUDIO_WORKER_ADMIN_TOKEN, key = env.STUDIO_WORKER_RUNPOD_API_KEY;
    const missing = [!origin || !adminToken ? 'Admin (STUDIO_WORKER_ADMIN_TOKEN och CROUPIER_PUBLIC_ORIGIN)' : null, !key ? 'RunPod-nyckeln (STUDIO_WORKER_RUNPOD_API_KEY)' : null].filter(Boolean);
    if (missing.length) throw failure('talplats_nyckel_saknas', `saknas i jobbtjänsten: ${missing.join(', ')}`);
    const name = talplatsName(p.dealerId), headers = { authorization: `Bearer ${key}`, accept: 'application/json' };
    // created: id:t som det här försöket skapade (bara den raderas någonsin); createUncertain: POST skickades utan säkert svar.
    // before: varje endpoint-id i kontots lista före skapandet; ingen av dem är någonsin det här försökets, och ingen raderas.
    let created = null, createUncertain = false, adminReached = false, adminUncertain = false, adminFinal = null, body = null, before = null;
    // Ta bort GPU-plats (payload.bort): ett eget förlopp som aldrig skapar något.
    if (p.bort !== undefined) return removePlace();
    // endpointId: dealerns endpoint i miljövariabeln (ta över), eller null (skapa ur mallen).
    if (p.endpointId !== null && !ENDPOINT.test(p.endpointId ?? '')) throw failure('talplats_payload_ogiltig', 'endpointId');
    const untouchable = new Set([p.endpointId].filter(Boolean));
    // Endpoints med platsens namn som inte fanns före skapandet: bara de kan vara det här försökets.
    const fresh = list => list.filter(item => talplatsSameName(item?.name, name) && ENDPOINT.test(item.id ?? '') && !before?.has(item.id) && !untouchable.has(item.id));

    try {
      const bound = await journal.step('image', 'Produktionens image för repots release', async () => image());
      let endpointId, mode;
      if (p.endpointId) {
        // Övertagande: dealerns endpoint i miljövariabeln, oförändrad hos RunPod.
        endpointId = p.endpointId; mode = 'overta';
      } else {
        // Repots mall, prövad som kropp mot det motorn kräver innan något hos RunPod läses eller skapas.
        body = await journal.step('mall', 'Mallen för den nya platsen', async () => {
          const value = await template();
          const draft = talplatsCreateBody(value, { dealerId: p.dealerId, image: bound, motor: p.motor });
          const gaps = talplatsShortcomings(draft, { name, image: bound, motor: p.motor, workersMin: [0], eu: true });
          if (gaps.length) throw failure('talplats_mall_ogiltig', `${TALPLATS_TEMPLATE_FILE} uppfyller inte det motorn kräver: ${gaps.join(', ')}`);
          return value.registryName === undefined ? draft : { ...draft, registry: await registryId(value.registryName) };
        });
        const listed = await journal.step('namn', `Finns ${name} redan?`, () => listEndpoints());
        // En endpoint med namnet som varken står i raden eller variabeln (Admin köade ett skapande) tas aldrig över, ändras
        // eller raderas: ett labbs endpoint eller en rest av ett tidigare försök ser likadana ut härifrån.
        const existing = listed.filter(item => talplatsSameName(item?.name, name));
        if (existing.length) {
          throw failure('talplats_namn_finns', `Det finns redan en GPU-plats med dealerns namn som inte hör till raden (${existing.map(item => String(item.id).slice(0, 40)).join(', ')}); `
            + 'ledaren får avgöra. Inget skapades, ändrades eller togs bort.');
        }
        before = new Set(listed.map(item => item?.id).filter(id => typeof id === 'string'));
        mode = 'skapa';
        await journal.plan({ step: 'skapa', model: 'runpod-serverless', credits: 0,
          note: `USD: endpointen ${name} med 0 workers i vila (högst 1) kostar inget; GPU-tid betalas först när ett jobb körs på den` });
        endpointId = await journal.step('skapa', 'Skapa endpointen hos RunPod', () => create(body));
        await journal.paid({ step: 'skapa', model: 'runpod-serverless', credits: 0, taskId: endpointId, note: 'USD: skapandet kostar 0; 0 workers i vila' });
        // Bokföringen i jobbets progress att just den här endpointen skapades av jobbet: bara då får Ta bort GPU-plats radera den.
        await journal.step(studioTalplatsCreatedStep(endpointId), `Skapad: ${name}`, async () => endpointId);
        await journal.note(`Endpointen ${endpointId} (${name}) är skapad ur repots mall (${TALPLATS_TEMPLATE_FILE}).`);
      }

      // Läs tillbaka: konfigurationen, workerlistan och hälsan, som motorn läser dem.
      const checked = await journal.step('kontroll', 'Läs tillbaka endpointen och hälsan', async () => {
        const value = await runpod('GET', `${RUNPOD_MANAGEMENT}/serverless/${endpointId}`);
        const gaps = talplatsShortcomings(value, { endpointId, name: mode === 'skapa' ? name : null, image: bound, motor: p.motor,
          workersMin: mode === 'skapa' ? [0] : [0, 1], eu: mode === 'skapa' });
        if (mode === 'skapa') gaps.push(...talplatsDiffers(value, body).map(field => `${field} som skickades`));
        gaps.push(...talplatsWorkerShortcomings(await runpod('GET', `${RUNPOD_MANAGEMENT}/serverless/${endpointId}/workers`), { image: bound }));
        if (gaps.length) throw failure('talplats_krav_uppfylls_inte', `endpointen ${endpointId} uppfyller inte det motorn kräver: ${gaps.join(', ')}`);
        const health = await readHealth(endpointId);
        await journal.note(`Endpointen ${endpointId}: min ${value.workers.min}, max ${value.workers.max}, tomgång ${value.workers.idleTimeout} s, tidsgräns ${value.timeout / 1000} s, `
          + `${value.dataCenterIds?.length ?? 0} datacenter; hälsan ${health.workers.running} körande, ${health.workers.idle} vilande, ${health.jobs.inQueue} i kö.`);
        return value;
      });

      // Admin prövar platsen mot projektet och sparar raden.
      const saved = await journal.step('admin', 'Till dealern i Admin', () => callAdmin({ endpointId, templateId: null }));
      if (saved?.done !== true || saved.endpointId !== endpointId) { adminUncertain = true; throw failure('talplats_admin_misslyckades', 'Admin svarade utan done för endpointen'); }
      const how = mode === 'overta' ? 'övertagen ur miljövariabeln' : 'skapad ur repots mall';
      // Admins mening när driftprofilen bytt namn i flytten (Vera): driftläget måste sättas igen.
      const notice = typeof saved.notice === 'string' ? ` ${saved.notice.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 400)}` : '';
      return { summary: `GPU-platsen för ${p.dealerId} är klar: endpointen ${endpointId} (${checked.name ?? name}), ${how}. 0 workers i vila kostar inget; GPU-tid betalas per jobb.${notice}` };
    } catch (error) {
      // Ett osäkert skapande: en ny endpoint med namnet (som inte fanns före) är den här körningens (ett talplats-jobb åt gången i miljön).
      if (!created && createUncertain) {
        try { const found = fresh(await listEndpoints(AbortSignal.timeout(RUNPOD_CALL_MS))); if (found.length === 1) created = found[0].id; } catch { /* lämnas till journalen nedan */ }
        if (!created) await journal.note(`RunPod svarade inte säkert på skapandet av ${name}. Kontrollera listan hos RunPod: en endpoint med namnet stoppar nästa körning tills den tagits bort.`).catch(() => {});
      }
      if (created) await cleanup(created).catch(() => {});
      throw error;
    }

    // Ta bort GPU-plats. Admin har redan tagit bort platsen ur dealerns rad. Endpointen raderas bara när alla fyra håller:
    //   1. den är inte skyddad (STUDIO_TALPLATS_SKYDDADE: Maud, Vera och två endpoints som gjordes för hand),
    //   2. Admin bekräftar nu att ingen rad eller profil har den och att jobbet i payload.bort självt skapade just den,
    //   3. RunPod svarar med exakt det id:t och exakt namnet scoutgaming-moving-<dealer> (inte talplatsSameName: inget tillägg),
    //   4. motorn har hunnit släppa den (TALPLATS_REMOVE_SETTLE_MS) och hälsan visar den tom: inga jobb i kö eller pågående och
    //      ingen arbetande worker. Ett försök som pågår när platsen tas bort får alltså avslutas på den.
    // Annars raderas ingenting och jobbet faller med orsaken i journalen. Ingen endpoint skapas eller ändras här.
    async function removePlace() {
      const endpointId = p.endpointId;
      if (!ENDPOINT.test(endpointId ?? '') || STUDIO_TALPLATS_SKYDDADE.includes(endpointId)) throw failure('talplats_radering_nekad', `endpointen ${endpointId} är skyddad eller ogiltig och raderas aldrig`);
      await journal.step('admin', 'Admin: platsen är borttagen ur dealerns rad', async () => {
        const answer = await callAdmin(null, { method: 'GET' });
        if (answer?.radera !== true || answer.endpointId !== endpointId || answer.dealerId !== p.dealerId || answer.namn !== name) {
          throw failure('talplats_radering_nekad', 'Admin bekräftade inte raderingen');
        }
      });
      const value = await journal.step('lasa', `Läs ${endpointId} hos RunPod`, () => runpod('GET', `${RUNPOD_MANAGEMENT}/serverless/${endpointId}`, { missingOk: true }));
      if (value === null) {
        await journal.note(`Endpointen ${endpointId} finns inte hos RunPod; inget att radera.`);
        return { summary: `GPU-platsen för ${p.dealerId} är borttagen. Endpointen ${endpointId} fanns redan inte hos RunPod.` };
      }
      if (!isRecord(value) || value.id !== endpointId || value.name !== name) {
        throw failure('talplats_radering_nekad', `endpointen ${endpointId} heter inte ${name} hos RunPod; den lämnas orörd`);
      }
      await journal.step('tom', 'Vänta tills platsen är tom', async () => {
        await sleep(removeSettleMs, undefined, { signal });
        for (let attempt = 1; ; attempt += 1) {
          const { jobs, workers } = await readHealth(endpointId);
          if (jobs.inQueue + jobs.inProgress + workers.running === 0) return;
          if (attempt >= DRAIN_TRIES) {
            throw failure('talplats_radering_upptagen', `endpointen ${endpointId} är inte tom (${jobs.inQueue} jobb i kö, ${jobs.inProgress} pågår, `
              + `${workers.running} arbetande workers); den lämnas orörd`);
          }
          await sleep(drainWaitMs, undefined, { signal });
        }
      });
      await journal.step('radera', `Radera ${name} hos RunPod`, () => runpod('DELETE', `${RUNPOD_MANAGEMENT}/serverless/${endpointId}`, { missingOk: true, tries: 1 }));
      await journal.note(`Endpointen ${endpointId} (${name}) är raderad hos RunPod. Jobbet ${p.bort} skapade den.`);
      return { summary: `GPU-platsen för ${p.dealerId} är borttagen och endpointen ${endpointId} (${name}) raderad hos RunPod.` };
    }

    // Raderingen följer regeln överst: aldrig när Admin kan ha sparat platsen eller säger att en annan dealer har den.
    async function cleanup(id) {
      // De skyddade fyra raderas aldrig, inte heller här (ett svar från RunPod med ett av deras id är aldrig jobbets endpoint).
      if (before?.has(id) || untouchable.has(id) || STUDIO_TALPLATS_SKYDDADE.includes(id)) { await journal.note(`Endpointen ${id} fanns före jobbet och rörs inte.`); return; }
      if (IN_USE.has(adminFinal)) { await journal.note(`Endpointen ${id} (${name}) lämnas kvar: Admin säger att den hör till en annan dealer. Ledaren får avgöra.`); return; }
      const refusedForGood = adminFinal !== null && (!adminUncertain || PROJECT_CHECKED.has(adminFinal));
      if (adminReached && !refusedForGood) {
        await journal.note(`Endpointen ${id} (${name}) lämnas kvar: Admins svar är okänt. Står den i dealerns rad (kortet Tal: klar) är den dealerns; annars ta bort den hos RunPod innan jobbet körs igen.`);
        return;
      }
      try {
        const value = await runpod('GET', `${RUNPOD_MANAGEMENT}/serverless/${id}`, { abort: AbortSignal.timeout(RUNPOD_CALL_MS), missingOk: true });
        // id:t kommer ur skapandets svar eller ur namnlistan; läsningen bekräftar att det fortfarande är en talplats.
        if (value !== null && (value.id !== id || !talplatsSameName(value.name, name))) throw failure('talplats_radering_nekad', 'endpointen är inte den jobbet skapade');
        if (value !== null) await runpod('DELETE', `${RUNPOD_MANAGEMENT}/serverless/${id}`, { abort: AbortSignal.timeout(RUNPOD_CALL_MS), missingOk: true, tries: 1 });
        await journal.note(`Endpointen ${id} (${name}) som jobbet skapade är borttagen igen.`);
      } catch (error) {
        await journal.note(`Endpointen ${id} (${name}) som jobbet skapade kunde inte tas bort (${error?.code ?? 'fel'}); ta bort den hos RunPod.`);
      }
    }

    // POST /v2/serverless. 429 och 4xx: inget skapades. Inget svar eller 5xx: okänt, och listan avgör (en dubblett skapas aldrig).
    async function create(request) {
      for (let attempt = 1; ; attempt += 1) {
        signal.throwIfAborted();
        let response = null;
        createUncertain = true;
        try {
          response = await fetchImpl(`${RUNPOD_MANAGEMENT}/serverless`, { method: 'POST', redirect: 'error', headers: { ...headers, 'content-type': 'application/json' },
            body: JSON.stringify(request), signal: AbortSignal.any([signal, AbortSignal.timeout(RUNPOD_CALL_MS)]) });
        } catch (error) { if (signal.aborted) throw error; }
        const data = response ? await response.json().catch(() => null) : null;
        if (response?.ok) {
          // Ett id i svaret är vår endpoint (den städas om något sedan faller); utan id avgör namnlistan.
          if (ENDPOINT.test(data?.id ?? '')) { created = data.id; createUncertain = false; }
          if (!created || data.name !== request.name) throw failure('talplats_runpod_osakert', `RunPod svarade ${created ? `med ett annat namn för ${created}` : 'utan endpointens id'}`);
          return data.id;
        }
        if (response && response.status < 500) {
          createUncertain = false;
          if (response.status === 429 && attempt < RUNPOD_TRIES) { await sleep(retryAfter(response), undefined, { signal }); continue; }
          throw failure('talplats_runpod_nekade', `RunPod skapade inte endpointen: HTTP ${response.status}${problem(data)}`);
        }
        // Okänt utfall: finns en ny endpoint med namnet nu är den vår, annars försöks inget mer (den stoppar nästa körning).
        const found = await listEndpoints().then(fresh).catch(() => null);
        if (found?.length === 1) { created = found[0].id; createUncertain = false; return found[0].id; }
        throw failure('talplats_runpod_osakert', `RunPod svarade ${response ? `HTTP ${response.status}` : 'inte'} på skapandet`);
      }
    }

    // Kontots endpoints (GET /v2/serverless, sida för sida): {id, name, …} för var och en.
    function listEndpoints(abort = null) { return listAll(`${RUNPOD_MANAGEMENT}/serverless?limit=1000`, 'endpoints', 'endpoints', abort); }

    // Registry-inloggningens id för mallens namn (GET /v2/registries): exakt en med namnet. Id:t skickas bara i kroppen till
    // RunPod, aldrig i journalen.
    async function registryId(registryName) {
      const found = (await listAll(`${RUNPOD_MANAGEMENT}/registries`, 'registries', 'registry-inloggningar')).filter(item => item.name === registryName);
      if (found.length !== 1) throw failure('talplats_registry_saknas', `RunPod har ${found.length} registry-inloggningar med namnet ${registryName} som mallen anger (exakt en krävs)`);
      if (!REGISTRY.test(found[0].id)) throw failure('talplats_registry_saknas', `registry-inloggningen ${registryName} har ett id som inte går att läsa`);
      return found[0].id;
    }

    // En lista hos RunPod (sida för sida): svarets fält field, med {id, …} för var och en.
    async function listAll(url, field, label, abort = null) {
      const found = [];
      let cursor = null;
      for (let page = 0; page < 10; page += 1) {
        const value = await runpod('GET', cursor ? `${url}${url.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(cursor)}` : url, abort ? { abort } : {});
        const list = Array.isArray(value?.[field]) ? value[field] : null;
        if (!list || list.some(item => !isRecord(item) || typeof item.id !== 'string')) throw failure('talplats_runpod_osakert', `listan över ${label} går inte att läsa`);
        found.push(...list);
        cursor = value.pagination?.hasNextPage === true && typeof value.pagination.nextCursor === 'string' ? value.pagination.nextCursor : null;
        if (!cursor) return found;
      }
      throw failure('talplats_runpod_osakert', `listan över ${label} är längre än väntat`);
    }

    // En läsning eller radering hos RunPod. 429 och 5xx försöks igen; missingOk ger null för 404.
    async function runpod(method, url, { abort = signal, missingOk = false, tries = RUNPOD_TRIES } = {}) {
      for (let attempt = 1; ; attempt += 1) {
        abort.throwIfAborted();
        let response = null;
        try { response = await fetchImpl(url, { method, redirect: 'error', headers, signal: AbortSignal.any([abort, AbortSignal.timeout(RUNPOD_CALL_MS)]) }); }
        catch (error) { if (abort.aborted) throw error; }
        if (response && missingOk && response.status === 404) { await response.body?.cancel(); return null; }
        if (response?.ok) {
          if (method !== 'GET') { await response.body?.cancel(); return null; }
          const data = await response.json().catch(() => undefined);
          if (data === undefined) throw failure('talplats_runpod_osakert', 'RunPod svarade inte med JSON');
          return data;
        }
        const data = response ? await response.json().catch(() => null) : null;
        if ((!response || response.status === 429 || response.status >= 500) && attempt < tries) { await sleep(response ? retryAfter(response) : 5_000, undefined, { signal: abort }); continue; }
        throw failure(response && response.status < 500 && response.status !== 429 ? 'talplats_runpod_nekade' : 'talplats_runpod_osakert',
          `RunPod ${method} svarade ${response ? `HTTP ${response.status}` : 'inte'}${problem(data)}`);
      }
    }

    // Hälsan på serverless-adressen; en ny endpoint kan behöva en stund innan den svarar.
    async function readHealth(endpointId) {
      for (let attempt = 1; ; attempt += 1) {
        signal.throwIfAborted();
        let value = null;
        try {
          const response = await fetchImpl(`${RUNPOD_SERVERLESS}/${endpointId}/health`, { method: 'GET', redirect: 'error', headers, signal: AbortSignal.any([signal, AbortSignal.timeout(RUNPOD_CALL_MS)]) });
          value = response.ok ? talplatsHealth(await response.json().catch(() => null)) : (await response.body?.cancel(), null);
        } catch (error) { if (signal.aborted) throw error; }
        if (value) return value;
        if (attempt >= HEALTH_TRIES) throw failure('talplats_krav_uppfylls_inte', `hälsan för endpointen ${endpointId} gick inte att läsa`);
        await sleep(healthWaitMs, undefined, { signal });
      }
    }

    // Admins talplatsväg med servernyckeln; ett tillfälligt fel (nätet, 502–504, studio_talplats_retry) försöks igen. GET är
    // borttagningens fråga (ingen kropp).
    async function callAdmin(payload, { method = 'POST' } = {}) {
      const url = talplatsAdminUrl(origin, job.id);
      for (let attempt = 0; ; attempt += 1) {
        signal.throwIfAborted();
        let response = null, data = null;
        adminReached = true;
        try {
          response = await fetchImpl(url, { method, redirect: 'error', headers: { authorization: `Bearer ${adminToken}`, accept: 'application/json',
            ...(method === 'POST' ? { 'content-type': 'application/json' } : {}) }, ...(method === 'POST' ? { body: JSON.stringify(payload) } : {}),
          signal: AbortSignal.any([signal, AbortSignal.timeout(ADMIN_CALL_MS)]) });
          data = await response.json().catch(() => null);
        } catch (error) { adminUncertain = true; if (signal.aborted) throw error; }
        // Ett svar utan Admins egen felkod (en proxy, ett avbrutet svar) kan ha kommit efter en sparning.
        if (response && !response.ok && typeof data?.error !== 'string') adminUncertain = true;
        const transient = !response || [502, 503, 504].includes(response.status) && data?.error !== 'studio_talplats_unconfigured';
        if (transient && attempt < ADMIN_RETRIES) { await sleep(retryMs, undefined, { signal }); continue; }
        if (response?.ok) return data;
        const final = response && typeof data?.error === 'string' && (response.status < 500 || data.error === 'studio_talplats_unconfigured');
        if (final) adminFinal = data.error;
        throw failure(final ? 'talplats_admin_nekade' : 'talplats_admin_misslyckades', `${data?.detail ?? data?.error ?? `Admin svarade ${response?.status ?? 'inte'}`}`);
      }
    }
  };
}

function retryAfter(response) {
  const seconds = Number(response.headers?.get?.('retry-after'));
  return Number.isFinite(seconds) && seconds >= 0 ? Math.min(60, seconds) * 1000 : 10_000;
}
const problem = data => (isRecord(data) && (data.title || data.detail) ? `: ${scrub([data.title, data.detail].filter(Boolean).join(' – '))}` : '');
