// Studio-jobben över HTTP (/admin-app/api/jobs). Samma Admin-session, scope, origin och CSRF-regler som
// övriga native Studio-vägar (dealer-forge-api.mjs): rollen admin eller superadmin i Studios scope,
// skrivningar bara från samma ursprung. Kön är migrering 025; utan den svarar vägarna 503
// studio_migration_required. Workern (services/studio-worker) kör jobben.
//
//   GET  /admin-app/api/jobs                        de senaste jobben, nyast först
//   POST /admin-app/api/jobs                        {kind, payload} → 201 {job}
//   GET  /admin-app/api/jobs/<id>                   status, steg och filadresserna nedan
//   GET  /admin-app/api/jobs/<id>/files/<namn>      journal.json, PAKET.md eller artifacts/<fil>, ur privat Blob
//   POST /admin-app/api/jobs/<id>/cancel            begär avbrytning → 202 {job}
//   /admin-app/api/jobs/snabb/…                     snabbjobbet (/studio/snabb): kedjan av jobb, se snabb-api.mjs
//   POST /admin-app/api/jobs/<id>/import            bara jobbtjänsten, med servernyckeln: snabbjobbets import (snabb-import-route.mjs)
//   GET|POST /admin-app/api/jobs/talbank/<dealer>    dealerns talbank: läget och Bygg talbank (talbank-route.mjs)
//   GET|POST /admin-app/api/jobs/<id>/talbank        bara jobbtjänsten, med servernyckeln: klippen och den färdiga banken
//   POST /admin-app/api/jobs/tal/<dealer>            dealerns tal från en knapp: {omfang: allt | repliker} → 202 {jobs} (tal-route.mjs)
//   GET|POST /admin-app/api/jobs/tal/<dealer>        rörligt tal på eller av: läget och {rorligt: pa | av | auto} (dealers/rorligt-tal.mjs)
//   GET|POST /admin-app/api/jobs/<id>/repliker       bara jobbtjänsten, med servernyckeln: replikjobbets underlag och färdiga klipp
//   GET|POST /admin-app/api/jobs/talplats/<dealer>   dealerns GPU-plats: läget och köningen av jobbet som skapar eller tar över den (talplats-route.mjs)
//   POST /admin-app/api/jobs/talplats/<dealer>/bort  Ta bort GPU-plats (talplats-route.mjs)
//   GET|POST /admin-app/api/jobs/<id>/talplats       bara jobbtjänsten, med servernyckeln: dealerns skapade GPU-plats, och för en
//                                                    borttagning Admins bekräftelse före raderingen (talplats-route.mjs)
import { canonicalStudioJson, StudioStorageError, validateActor, validateStudioScope } from '../../../packages/studio-registry/server/document-contract.mjs';
import { STUDIO_JOB_KINDS, StudioJobError, isStudioJobFileName, isStudioJobId, studioJobBlobKey, validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { createStudioJobBlob } from '../../../packages/studio-registry/server/studio-job-blob.mjs';
import { assertNativeStudioRequest, nativeStudioErrorResponse, studioNativeRuntime } from './studio-native-runtime.mjs';
import { normalizeNativeStudioRequest } from './studio-native-request.mjs';
import { readStudioDocumentJson } from './studio-document-api.mjs';
import { createStudioJobStore } from './studio-jobs-store.mjs';
import { SNABB_MESSAGES, createSnabbApi } from './snabb-api.mjs';
import { createSnabbImportRoute } from './snabb-import-route.mjs';
import { TALBANK_MESSAGES, createTalbankRoutes, talbankRuntime } from './talbank-route.mjs';
import { createTalRoutes, talRuntime } from './tal-route.mjs';
import { createTalplatsRoutes } from './talplats-route.mjs';

const headers = Object.freeze({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
const json = (value, status = 200) => Response.json(value, { status, headers });
const fail = (code, status) => { throw new StudioStorageError(code, status); };

// Jobbens egna koder får en läsbar text; övriga fel går till Studios vanliga felsvar.
const MESSAGES = Object.freeze({
  studio_job_invalid: 'Jobbet har ett ogiltigt underlag.',
  studio_job_kind_unknown: 'Den jobbtypen finns inte.',
  studio_job_kind_chain: 'Den jobbtypen köas bara från sin egen sida.',
  studio_job_payload_too_large: 'Jobbets underlag är för stort.',
  studio_job_not_found: 'Jobbet finns inte.',
  studio_job_finished: 'Jobbet är redan avslutat.',
  studio_job_file_invalid: 'Filen finns inte.',
  studio_job_file_missing: 'Filen finns inte (ännu).',
  studio_job_storage_unavailable: 'Jobbens lager är inte konfigurerat här.',
  studio_job_storage_failed: 'Jobbens lager svarade inte. Försök igen.',
  studio_migration_required: 'Jobbkön är inte installerad i databasen ännu (migrering 025).',
  ...SNABB_MESSAGES,
  ...TALBANK_MESSAGES,
});
function jobsErrorResponse(error) {
  const code = typeof error?.code === 'string' ? error.code : null;
  if ((error instanceof StudioJobError || error instanceof StudioStorageError) && code && Object.hasOwn(MESSAGES, code)) {
    const status = [400, 404, 409, 413, 422, 503].includes(error.statusCode) ? error.statusCode : 503;
    return json({ error: code, message: MESSAGES[code], ...(error.detail && status === 400 ? { detail: error.detail } : {}) }, status);
  }
  return nativeStudioErrorResponse(error);
}

/** Adresserna som Admin och /studio läser jobbets filer genom; aldrig lagrets privata URL. */
export function studioJobFiles(base, job) {
  return Object.freeze({ journal: `${base}/${job.id}/files/journal.json`, package: `${base}/${job.id}/files/PAKET.md` });
}

export function createStudioJobsApi({ authorize, config, repository, store, blob, env = process.env, dealerIds = null, snabbOptions = {}, importer = null, talbank = null, tal = null } = {}) {
  if (typeof authorize !== 'function' || !config || !['/api/admin', '/admin-app/api/admin'].includes(config.apiBase)) fail('studio_invalid_configuration', 503);
  const scope = validateStudioScope(config.scope), base = `${config.apiBase === '/api/admin' ? '/api' : '/admin-app/api'}/jobs`;
  const jobs = store ?? createStudioJobStore({ repository, scope });
  const files = blob ?? createStudioJobBlob({ env, client: () => import('@vercel/blob') });
  // Snabbjobbets nya dealer-id får inte krocka med en dealer som redan finns i projektet.
  const projectDealerIds = dealerIds ?? (async () => {
    const project = (await repository.readDocument('project'))?.value;
    return [...(project?.dealers ?? []).map(row => row.id), ...(project?.dealerTrash ?? []).map(row => row.dealer?.id).filter(Boolean)];
  });
  const snabb = createSnabbApi({ jobs, files, dealerIds: projectDealerIds, base, ...snabbOptions });
  const snabbImport = createSnabbImportRoute({ jobs, files, env,
    importer: importer ?? (() => { throw Object.assign(new Error('studio_snabb_import_unavailable'), { code: 'studio_snabb_import_unavailable', statusCode: 503 }); }) });
  // Talbanken: runtime ger projektet, katalogen och sparningen (talbankRuntime); utan den svarar vägarna 503.
  const unavailable = () => fail('studio_native_unavailable', 503);
  // Talet (Sätt upp tal, talbanken och replikerna från en knapp, och rörligt tal på eller av): utan runtime svarar vägarna 503.
  const talRoutes = createTalRoutes({ jobs, env, runtime: tal
    ?? { loadProject: unavailable, inventory: unavailable, saveProject: unavailable, getMedia: unavailable, registerStored: unavailable, measure: unavailable, movingDrift: null } });
  // GPU-platsen: samma runtime som talbanken (projektet, katalogen och sparningen); Ta bort GPU-plats stänger av talet med talets Stäng av.
  const talplatsRoutes = createTalplatsRoutes({ jobs, env, runtime: talbank ?? { loadProject: unavailable, inventory: unavailable, saveProject: unavailable },
    ...(tal ? { stangAv: talRoutes.stangAv } : {}) });
  // En sparad talbank slår på rörligt tal när regeln tillåter (dealers/rorligt-tal.mjs); bara med talets runtime.
  const talbankRoutes = createTalbankRoutes({ jobs, env, ...(tal ? { afterBank: talRoutes.afterBank } : {}), runtime: talbank
    ?? { loadProject: unavailable, inventory: unavailable, mediaRecords: unavailable, saveProject: unavailable, readers: unavailable } });
  async function principal(request) {
    const session = await authorize(request);
    if (!session || !['admin', 'superadmin'].includes(session.role)
      || canonicalStudioJson(validateStudioScope(session.scope)) !== canonicalStudioJson(scope)) fail('studio_request_rejected', 403);
    return Object.freeze({ actor: validateActor(session.user), role: session.role });
  }
  const withFiles = job => ({ ...job, files: studioJobFiles(base, job) });
  async function requireReady() { if (!await jobs.ready()) fail('studio_migration_required', 503); }

  async function file(id, name, method) {
    const job = await jobs.get(id);
    if (!job) fail('studio_job_not_found', 404);
    const found = await files.get(studioJobBlobKey(id, name));
    if (!found) fail('studio_job_file_missing', 404);
    const response = { ...headers, 'Content-Type': found.contentType,
      // Arbetsmaterial från en worker visas aldrig som aktivt innehåll på produktens ursprung.
      'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Disposition': name.startsWith('artifacts/') ? `attachment; filename="${name.slice('artifacts/'.length)}"` : 'inline',
      ...(found.size === null ? {} : { 'Content-Length': String(found.size) }) };
    if (method === 'HEAD') { await found.stream.cancel?.().catch(() => {}); return new Response(null, { status: 200, headers: response }); }
    return new Response(found.stream, { status: 200, headers: response });
  }

  return Object.freeze({ async handle(request) {
    try {
      request = normalizeNativeStudioRequest(request, config); assertNativeStudioRequest(request, config);
      const url = new URL(request.url);
      if (url.pathname !== base && !url.pathname.startsWith(`${base}/`)) fail('studio_job_not_found', 404);
      const parts = url.pathname.slice(base.length).split('/').filter(Boolean);
      // Jobbtjänstens import har ingen session: servernyckeln och jobbet självt prövas i routen (snabb-import-route.mjs).
      if (request.method === 'POST' && parts.length === 2 && parts[1] === 'import') return await snabbImport.handle(request, parts[0]);
      // Talbankjobbets klipp och färdiga bank: samma servernyckel, prövas i talbank-route.mjs.
      if (parts.length === 2 && parts[1] === 'talbank' && parts[0] !== 'talbank') return await talbankRoutes.worker(request, parts[0]);
      // Jobbets skapade GPU-plats: samma servernyckel, prövas i talplats-route.mjs.
      if (parts.length === 2 && parts[1] === 'talplats' && parts[0] !== 'talplats') return await talplatsRoutes.worker(request, parts[0]);
      // Replikjobbets underlag och färdiga klipp: samma servernyckel, prövas i tal-route.mjs.
      if (parts.length === 2 && parts[1] === 'repliker' && parts[0] !== 'tal') return await talRoutes.worker(request, parts[0]);
      const first = await principal(request);
      const read = ['GET', 'HEAD'].includes(request.method);
      if (!read && (request.headers.get('origin') !== url.origin || !['same-origin', 'none'].includes(request.headers.get('sec-fetch-site')))) fail('studio_request_rejected', 403);
      if (!read && request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD, POST' } });

      if (parts.length === 0) {
        if (read) { await requireReady(); return json({ jobs: (await jobs.list()).map(withFiles) }); }
        const body = await readStudioDocumentJson(request);
        const job = validateStudioJobRequest(body);
        // En kedjetyp (snabb) köas bara av sin egen väg, som väljer stegen och taket; aldrig av webbläsaren här.
        if (STUDIO_JOB_KINDS[job.kind]?.direct === false) throw new StudioJobError('studio_job_kind_chain', 400);
        await requireReady();
        // Sessionen kontrolleras igen precis före skrivningen, som i övriga Admin-vägar.
        const current = await principal(request);
        if (current.actor !== first.actor || current.role !== first.role) fail('studio_request_rejected', 403);
        return json({ job: withFiles(await jobs.enqueue(job, { actor: first.actor })) }, 201);
      }
      if (parts[0] === 'snabb') {
        await requireReady();
        if (!read) {
          const current = await principal(request);
          if (current.actor !== first.actor || current.role !== first.role) fail('studio_request_rejected', 403);
        }
        return await snabb.handle({ request, parts: parts.slice(1), read, actor: first.actor });
      }
      if (parts[0] === 'talbank') {
        await requireReady();
        if (!read) {
          const current = await principal(request);
          if (current.actor !== first.actor || current.role !== first.role) fail('studio_request_rejected', 403);
        }
        return await talbankRoutes.session({ parts: parts.slice(1), read, actor: first.actor });
      }
      if (parts[0] === 'talplats') {
        await requireReady();
        // Samma behörighet som Bygg tal: sessionen prövas igen precis före köningen.
        if (!read) {
          const current = await principal(request);
          if (current.actor !== first.actor || current.role !== first.role) fail('studio_request_rejected', 403);
        }
        return await talplatsRoutes.session({ parts: parts.slice(1), read, actor: first.actor });
      }
      if (parts[0] === 'tal') {
        await requireReady();
        // Läsningen är rörligt tals läge för kortet Tal; den skriver ingenting.
        if (read) return await talRoutes.session({ parts: parts.slice(1), read: true, actor: first.actor });
        const body = await readStudioDocumentJson(request);
        const current = await principal(request);
        if (current.actor !== first.actor || current.role !== first.role) fail('studio_request_rejected', 403);
        return await talRoutes.session({ parts: parts.slice(1), body, actor: first.actor });
      }
      const id = parts[0];
      if (!isStudioJobId(id)) fail('studio_job_not_found', 404);
      if (read && parts.length === 1) {
        await requireReady();
        const job = await jobs.get(id);
        if (!job) fail('studio_job_not_found', 404);
        return json({ job: withFiles(job) });
      }
      if (read && parts.length >= 3 && parts[1] === 'files') {
        const name = parts.slice(2).join('/');
        if (!isStudioJobFileName(name)) fail('studio_job_file_invalid', 404);
        await requireReady();
        return await file(id, name, request.method);
      }
      if (!read && parts.length === 2 && parts[1] === 'cancel') {
        await requireReady();
        const current = await principal(request);
        if (current.actor !== first.actor || current.role !== first.role) fail('studio_request_rejected', 403);
        return json({ job: withFiles(await jobs.requestCancel(id, { actor: first.actor })) }, 202);
      }
      if (read) fail('studio_job_not_found', 404);
      return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } });
    } catch (error) { return jobsErrorResponse(error); }
  } });
}

/** Bordsstandarden för en filmbank, levande ur Admins bordsmanifest (samma läsning som Dealer Studio): skapas vid första anropet. */
function standardPlacementOf(runtime) {
  // Promisen sparas (inte tjänsten): två samtidiga första anrop delar samma tjänst. Ett misslyckat bygge görs om nästa gång.
  let forge = null;
  return async bank => {
    forge ??= import('./dealers/dealer-forge-service.mjs').then(module => module.createDealerForgeService({ repository: runtime.repository,
      scope: validateStudioScope(runtime.config?.scope), env: process.env, mutationTransaction: runtime.mutationTransaction,
      gamePolicy: runtime.gamePolicy, videoRegistry: runtime.videoRegistry, validateProjectBindings: runtime.validateProjectBindings }));
    let service;
    try { service = await forge; } catch (error) { forge = null; throw error; }
    return service.studio.bankTableStandard(bank);
  };
}

let apiPromise;
async function nativeJobsApi() {
  apiPromise ??= studioNativeRuntime().then(runtime => createStudioJobsApi({ authorize: runtime.authorize, config: runtime.config, repository: runtime.repository,
    snabbOptions: { standardPlacement: standardPlacementOf(runtime) },
    importer: async files => (await import('./dealers/snabb-import.mjs')).createSnabbImport({ runtime, jobBlob: files }),
    talbank: talbankRuntime(runtime), tal: talRuntime(runtime) }))
    .catch(error => { apiPromise = undefined; throw error; });
  return apiPromise;
}
export async function handleStudioJobsRequest(request) {
  try { return await (await nativeJobsApi()).handle(request); }
  catch (error) { return jobsErrorResponse(error); }
}
