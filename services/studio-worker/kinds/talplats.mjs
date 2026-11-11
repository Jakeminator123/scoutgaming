// Jobbtypen talplats: dealerns GPU-plats, en egen serverless-endpoint hos RunPod (dealers[].movingEndpoint). Admin köar jobbet
// (POST /admin-app/api/jobs/talplats/<dealer>, apps/admin/lib/talplats-route.mjs) och väljer sättet i payload:
//
//   overta  endpointId: dealerns endpoint i miljövariabeln CROUPIER_STUDIO_MOVING_DRIFT_PROFILES (Maud, Vera). Inget skapas.
//   skapa   referens: endpointen vars inställningar kopieras (Mauds). Jobbet skapar scoutgaming-moving-<dealer> med
//           produktionens image (den enda versionen i docs/operations/images.json som är bokförd för repots release,
//           services/moving-gpu-worker/release.json) och motorns adress i MOVING_CALLBACK_ORIGIN; 0 workers i vila, högst 1.
//           Finns redan en endpoint med det namnet och rätt image tas den över i stället, så en omkörning aldrig skapar en
//           dubblett; med en annan image nekas jobbet.
//
// Sedan läser jobbet tillbaka konfigurationen, workerlistan och hälsan och kontrollerar det motorn kräver
// (services/game/speech/moving/moving-speech-runpod.mjs readV2: workers min 0 eller 1 och max 1, tomgång högst 60 s,
// tidsgräns högst 180 s, en GPU, typen QUEUE, imagen, och motorns adress). Först då lämnas platsen till Admin
// (POST /admin-app/api/jobs/<id>/talplats), som prövar den mot projektet och sparar raden.
//
// RunPods management-API v2 (https://api.runpod.io/v2, docs.runpod.io/api-reference-v2): POST /serverless skapar,
// GET /serverless och /serverless/{id} läser, GET /serverless/{id}/workers listar workers, DELETE /serverless/{id} raderar;
// hälsan är GET https://api.runpod.ai/v2/{id}/health. REST v1 (rest.runpod.io) pensioneras 15 november 2026 och används inte.
//
// Radering: bara en endpoint som det här försöket självt skapade, och bara när den inte uppfyller kraven, när jobbet faller
// innan Admin anropats, eller när Admin slutligt nekat platsen och inget tidigare svar kan ha sparat den. En endpoint som togs
// över (ur miljövariabeln eller med samma namn) raderas aldrig. Är Admins utfall okänt lämnas den skapade endpointen och
// står i journalen: en omkörning tar över den med samma namn.
//
// Kostnad: att skapa en endpoint med 0 workers kostar inget; GPU-tid betalas först när ett jobb körs på den. PLAN och BETALT
// skrivs ändå (0 USD) för skapandet. Nyckeln, signerade adresser och miljövariablernas värden skrivs aldrig i journal, logg
// eller fel.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { MOVING_SPEECH_LIMITS } from '../../game/speech/moving/moving-speech-limits.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
/** Repots filer som jobbet läser med sökväg (Dockerfilen kopierar dem; test/image.test.mjs jämför). */
export const TALPLATS_REPO_FILES = Object.freeze(['docs/operations/images.json', 'services/moving-gpu-worker/release.json']);
export const RUNPOD_MANAGEMENT = 'https://api.runpod.io/v2';
export const RUNPOD_SERVERLESS = 'https://api.runpod.ai/v2';
export const TALPLATS_IMAGE_PACKAGE = 'ghcr.io/jakeminator123/moving-gpu-worker';
/** Talworkerns miljövariabler (docs/environment-variables.json, runpod-gpu-worker) som en kopia får bära; inga hemligheter. */
export const TALPLATS_WORKER_ENV = Object.freeze(['MOVING_CALLBACK_ORIGIN', 'NVIDIA_DRIVER_CAPABILITIES', 'MOVING_BANK_STORE']);
const ENDPOINT = /^[a-z0-9]{8,40}$/, DIGEST = /^sha256:[a-f0-9]{64}$/, SHA = /^[a-f0-9]{64}$/;
const ADMIN_CALL_MS = 60_000, ADMIN_RETRIES = 5, RUNPOD_CALL_MS = 30_000, RUNPOD_TRIES = 3, HEALTH_TRIES = 12, HEALTH_WAIT_MS = 5_000;
// Admins svar som räknats ut ur det sparade projektet: platsen står inte i raden, oavsett vad tidigare försök fick för svar.
const PROJECT_CHECKED = new Set(['studio_talplats_invalid', 'studio_talplats_exists', 'studio_talplats_env_differs', 'studio_talplats_endpoint_taken',
  'studio_talplats_limit', 'studio_dealer_not_found']);

export const failure = (code, detail) => Object.assign(new Error(code), { code, detail: String(detail ?? '').slice(0, 300) });
export const talplatsName = dealerId => `scoutgaming-moving-${dealerId}`;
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

/** Kroppen till POST /v2/serverless: referensens inställningar med jobbets namn, image, motor och 0 workers i vila. */
export function talplatsCreateBody(reference, { dealerId, image, motor }) {
  const variables = reference.env ?? {};
  const unknown = Object.keys(variables).filter(key => !TALPLATS_WORKER_ENV.includes(key)).sort();
  if (unknown.length) throw failure('talplats_referens_ogiltig', `referensen har miljövariabler som en kopia inte bär: ${unknown.join(', ')}`);
  const idle = reference.workers?.idleTimeout;
  // RunPod godtar tomgång 1–3600 s vid skapandet; motorn högst 60.
  if (!Number.isInteger(idle) || idle < 1 || idle * 1000 > MOVING_SPEECH_LIMITS.providerIdleMs) throw failure('talplats_referens_ogiltig', `referensens tomgång ${idle} s (krävs 1–${MOVING_SPEECH_LIMITS.providerIdleMs / 1000})`);
  if (!isRecord(reference.scaling) || typeof reference.scaling.type !== 'string') throw failure('talplats_referens_ogiltig', 'referensen saknar skalning');
  const gpu = reference.gpu;
  const args = typeof reference.args === 'string' && !['', '{}'].includes(reference.args.trim()) ? reference.args : null;
  // Endpointens egna variabler hos RunPod (talworkerns miljö), inte workerns: referensens kända namn och motorns adress.
  const endpointVariables = Object.fromEntries([...Object.entries(variables).filter(([key]) => TALPLATS_WORKER_ENV.includes(key)), [TALPLATS_WORKER_ENV[0], motor]]);
  return {
    name: talplatsName(dealerId), type: 'QUEUE', image,
    gpu: { pools: [...gpu.pools], count: 1,
      ...(Array.isArray(gpu.excludedTypes) && gpu.excludedTypes.length ? { excludedTypes: [...gpu.excludedTypes] } : {}),
      ...(Array.isArray(gpu.allowedCudaVersions) && gpu.allowedCudaVersions.length ? { allowedCudaVersions: [...gpu.allowedCudaVersions] }
        : typeof gpu.minCudaVersion === 'string' ? { minCudaVersion: gpu.minCudaVersion } : {}) },
    workers: { min: 0, max: 1, idleTimeout: idle },
    scaling: { ...reference.scaling },
    timeout: reference.timeout,
    flashboot: reference.flashboot ?? 'OFF',
    dataCenterIds: [...reference.dataCenterIds],
    env: endpointVariables,
    ...(Number.isInteger(reference.disk) && reference.disk > 0 ? { disk: reference.disk } : {}),
    ...(typeof reference.registry === 'string' && reference.registry ? { registry: reference.registry } : {}),
    ...(Array.isArray(reference.ports) && reference.ports.length ? { ports: [...reference.ports] } : {}),
    ...(args ? { args } : {}),
    ...(Array.isArray(reference.cmd) && reference.cmd.length ? { cmd: [...reference.cmd] } : {}),
    ...(Array.isArray(reference.entrypoint) && reference.entrypoint.length ? { entrypoint: [...reference.entrypoint] } : {}),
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

/** Proven byter ut nätet (fetchImpl), filerna (image) och väntan (sleep). */
export function createTalplatsKind({ fetchImpl = fetch, image = talplatsRepoImage, sleep = wait, retryMs = 15_000, healthWaitMs = HEALTH_WAIT_MS } = {}) {
  return async function runTalplats({ job, journal, signal, env = {} }) {
    const p = job.payload, origin = env.CROUPIER_PUBLIC_ORIGIN, adminToken = env.STUDIO_WORKER_ADMIN_TOKEN, key = env.STUDIO_WORKER_RUNPOD_API_KEY;
    const missing = [!origin || !adminToken ? 'Admin (STUDIO_WORKER_ADMIN_TOKEN och CROUPIER_PUBLIC_ORIGIN)' : null, !key ? 'RunPod-nyckeln (STUDIO_WORKER_RUNPOD_API_KEY)' : null].filter(Boolean);
    if (missing.length) throw failure('talplats_nyckel_saknas', `saknas i jobbtjänsten: ${missing.join(', ')}`);
    if ((p.endpointId === null) === (p.referens === null) || ![p.endpointId, p.referens].filter(Boolean).every(id => ENDPOINT.test(id))) throw failure('talplats_payload_ogiltig', 'endpointId eller referens');
    const name = talplatsName(p.dealerId), headers = { authorization: `Bearer ${key}`, accept: 'application/json' };
    // created: id:t som det här försöket skapade (bara den raderas någonsin); createUncertain: POST skickades utan säkert svar.
    let created = null, createUncertain = false, adminReached = false, adminUncertain = false, adminFinal = null, body = null;

    try {
      const bound = await journal.step('image', 'Produktionens image för repots release', async () => image());
      let endpointId, mode;
      if (p.endpointId) {
        // Övertagande: dealerns endpoint i miljövariabeln, oförändrad hos RunPod.
        endpointId = p.endpointId; mode = 'overta';
      } else {
        const reference = await journal.step('referens', 'Förlagan för den nya platsen', async () => {
          const value = await runpod('GET', `${RUNPOD_MANAGEMENT}/serverless/${p.referens}`);
          const gaps = talplatsShortcomings(value, { endpointId: p.referens, image: bound, motor: p.motor, eu: true });
          if (gaps.length) throw failure('talplats_referens_ogiltig', `referensen ${p.referens} uppfyller inte kraven: ${gaps.join(', ')}`);
          return value;
        });
        body = talplatsCreateBody(reference, { dealerId: p.dealerId, image: bound, motor: p.motor });
        const existing = await journal.step('namn', `Finns ${name} redan?`, () => byName(name));
        if (existing.length > 1) throw failure('talplats_namn_dubblett', `${existing.length} endpoints heter ${name}; ta bort de överflödiga för hand`);
        if (existing.length === 1) {
          if (existing[0].image !== bound) throw failure('talplats_namn_upptaget', `endpointen ${existing[0].id} heter ${name} men har en annan image; byt eller ta bort den för hand`);
          endpointId = existing[0].id; mode = 'namn';
          await journal.note(`Endpointen ${endpointId} heter redan ${name} och har rätt image: den tas över, ingen ny skapas.`);
        } else {
          mode = 'skapa';
          await journal.plan({ step: 'skapa', model: 'runpod-serverless', credits: 0,
            note: `USD: endpointen ${name} med 0 workers i vila (högst 1) kostar inget; GPU-tid betalas först när ett jobb körs på den` });
          endpointId = await journal.step('skapa', 'Skapa endpointen hos RunPod', () => create(body));
          await journal.paid({ step: 'skapa', model: 'runpod-serverless', credits: 0, taskId: endpointId, note: 'USD: skapandet kostar 0; 0 workers i vila' });
          await journal.note(`Endpointen ${endpointId} (${name}) är skapad som kopia av ${p.referens}.`);
        }
      }

      // Läs tillbaka: konfigurationen, workerlistan och hälsan, som motorn läser dem.
      const checked = await journal.step('kontroll', 'Läs tillbaka endpointen och hälsan', async () => {
        const value = await runpod('GET', `${RUNPOD_MANAGEMENT}/serverless/${endpointId}`);
        const gaps = talplatsShortcomings(value, { endpointId, name: mode === 'overta' ? null : name, image: bound, motor: p.motor,
          workersMin: mode === 'skapa' ? [0] : [0, 1], eu: mode !== 'overta' });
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
      const how = mode === 'overta' ? 'övertagen ur miljövariabeln' : mode === 'namn' ? 'övertagen (fanns redan med namnet)' : `skapad som kopia av ${p.referens}`;
      return { summary: `GPU-platsen för ${p.dealerId} är klar: endpointen ${endpointId} (${checked.name ?? name}), ${how}. 0 workers i vila kostar inget; GPU-tid betalas per jobb.` };
    } catch (error) {
      // Ett osäkert skapande: endpointen med namnet är den här körningens (ett talplats-jobb åt gången i miljön).
      if (!created && createUncertain) {
        try { const found = await byName(name, AbortSignal.timeout(RUNPOD_CALL_MS)); if (found.length === 1) created = found[0].id; } catch { /* lämnas till journalen nedan */ }
        if (!created) await journal.note(`RunPod svarade inte säkert på skapandet av ${name}. Kontrollera listan hos RunPod; en omkörning tar över en endpoint med namnet.`).catch(() => {});
      }
      if (created) await cleanup(created).catch(() => {});
      throw error;
    }

    // Raderingen följer regeln överst: aldrig när Admin kan ha sparat platsen.
    async function cleanup(id) {
      const refusedForGood = adminFinal !== null && (!adminUncertain || PROJECT_CHECKED.has(adminFinal));
      if (adminReached && !refusedForGood) {
        await journal.note(`Endpointen ${id} (${name}) lämnas kvar: Admins svar är okänt. Kör jobbet igen (det tar över den) eller ta bort den hos RunPod.`);
        return;
      }
      try {
        const value = await runpod('GET', `${RUNPOD_MANAGEMENT}/serverless/${id}`, { abort: AbortSignal.timeout(RUNPOD_CALL_MS), missingOk: true });
        // id:t kommer ur skapandets svar eller ur namnlistan; läsningen bekräftar att det fortfarande är en talplats.
        if (value !== null && (value.id !== id || typeof value.name !== 'string' || !value.name.startsWith(name))) throw failure('talplats_radering_nekad', 'endpointen är inte den jobbet skapade');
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
        // Okänt utfall: finns endpointen med namnet nu är den vår, annars försöks inget mer (en omkörning tar över den).
        const found = await byName(request.name).catch(() => null);
        if (found?.length === 1) { created = found[0].id; createUncertain = false; return found[0].id; }
        throw failure('talplats_runpod_osakert', `RunPod svarade ${response ? `HTTP ${response.status}` : 'inte'} på skapandet`);
      }
    }

    async function byName(wanted, abort = null) {
      const found = [];
      let cursor = null;
      for (let page = 0; page < 10; page += 1) {
        const value = await runpod('GET', `${RUNPOD_MANAGEMENT}/serverless?limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, abort ? { abort } : {});
        const list = Array.isArray(value?.endpoints) ? value.endpoints : null;
        if (!list) throw failure('talplats_runpod_osakert', 'listan över endpoints går inte att läsa');
        found.push(...list.filter(item => item?.name === wanted && ENDPOINT.test(item.id ?? '')));
        cursor = value.pagination?.hasNextPage === true && typeof value.pagination.nextCursor === 'string' ? value.pagination.nextCursor : null;
        if (!cursor) return found;
      }
      throw failure('talplats_runpod_osakert', 'listan över endpoints är längre än väntat');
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

    // Admins talplatsväg med servernyckeln; ett tillfälligt fel (nätet, 502–504, studio_talplats_retry) försöks igen.
    async function callAdmin(payload) {
      const url = talplatsAdminUrl(origin, job.id);
      for (let attempt = 0; ; attempt += 1) {
        signal.throwIfAborted();
        let response = null, data = null;
        adminReached = true;
        try {
          response = await fetchImpl(url, { method: 'POST', redirect: 'error', headers: { authorization: `Bearer ${adminToken}`, accept: 'application/json', 'content-type': 'application/json' },
            body: JSON.stringify(payload), signal: AbortSignal.any([signal, AbortSignal.timeout(ADMIN_CALL_MS)]) });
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
