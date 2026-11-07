// Snabbjobbets sista steg, importen till Admin, som workern anropar (services/studio-worker/kinds/snabb.mjs):
//
//   POST /admin-app/api/jobs/<id>/import   Authorization: Bearer <STUDIO_WORKER_ADMIN_TOKEN>
//
// Ingen Admin-session och ingen webbläsare: servernyckeln visar att anropet kommer från jobbtjänsten, och jobbet
// självt bär resten. Det måste vara ett körande snabbjobb med steget import, utan begärd avbrytning, vars föregående
// jobb (efter) är kedjans lyckade klippkarta. Aktören är den som köade kedjan. Importen
// (apps/admin/lib/dealers/snabb-import.mjs) använder Admins egna serverfunktioner och gör en begränsad del per
// anrop; workern anropar igen tills svaret är {done: true}. Provkörningen skapar inget i Admin: anropet visar bara
// att vägen och nyckeln fungerar.
import { createHash, timingSafeEqual } from 'node:crypto';
import { isStudioJobId } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { SNABB_KIND } from '../../../packages/studio-registry/server/snabb-chain.mjs';
import { logStudioServerFailure } from './studio-error-log.mjs';
import { snabbDealerBinding } from './snabb-binding.mjs';

const headers = Object.freeze({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
const answer = (value, status = 200) => Response.json(value, { status, headers });
const refusal = (error, status, detail = null) => answer({ error, ...(detail ? { detail } : {}) }, status);
const digest = value => createHash('sha256').update(String(value)).digest();
/** Tidskonstant jämförelse av nycklarna (lika långa sammandrag, så längden läcker inte heller). */
export function sameWorkerToken(given, expected) {
  return typeof given === 'string' && typeof expected === 'string' && expected.length >= 32 && timingSafeEqual(digest(given), digest(expected));
}
// Underliggande fel som går över av sig själva: ett lås, en upptagen mätning, en samtidig skrivning eller ett lager som
// inte svarade. De blir studio_snabb_import_retry (503), och workern försöker igen efter en stund.
// Bara uttryckligen tillfälliga koder: ett permanent konfigurationsfel (till exempel ett lager som saknas) ska synas
// med sin orsak, inte bli fem omförsök.
const RETRYABLE = /(?:_busy|_timeout)$|^studio_conflict$|^studio_storage_unavailable$|^studio_job_storage_failed$|^studio_media_bytes_unavailable$|^studio_media_storage_unavailable$|^studio_media_registry_unavailable$|^studio_dealer_registry_unavailable$/;
export const isRetryableImportError = error => error?.statusCode === 423 || (typeof error?.reason === 'string' && RETRYABLE.test(error.reason));
/** Hur länge ett anrop får arbeta; routens maxDuration (app/api/jobs) ligger väl över. */
export const SNABB_IMPORT_BUDGET_MS = 45_000;

/**
 * jobs är jobbkön (studio-jobs-store.mjs), files jobbens Blob, importer(files) ger snabbimporten
 * (createSnabbImport med Admins runtime). env bär STUDIO_WORKER_ADMIN_TOKEN.
 */
export function createSnabbImportRoute({ jobs, files, importer, env = process.env, budgetMs = SNABB_IMPORT_BUDGET_MS } = {}) {
  let created = null;
  return Object.freeze({
    async handle(request, id) {
      const expected = env.STUDIO_WORKER_ADMIN_TOKEN?.trim() ?? '';
      if (expected.length < 32) return refusal('studio_snabb_import_unconfigured', 503, 'STUDIO_WORKER_ADMIN_TOKEN saknas i Admin.');
      const header = request.headers.get('authorization') ?? '';
      if (!sameWorkerToken(header.startsWith('Bearer ') ? header.slice(7).trim() : '', expected)) return refusal('studio_request_rejected', 401);
      if (!isStudioJobId(id)) return refusal('studio_job_not_found', 404);
      if (!await jobs.ready()) return refusal('studio_migration_required', 503);
      const job = await jobs.get(id);
      if (!job || job.kind !== SNABB_KIND || job.payload?.steg !== 'import') return refusal('studio_job_not_found', 404);
      if (job.status !== 'running' || job.cancelRequestedAt) return refusal('studio_snabb_import_not_running', 409, 'Importsteget körs inte (avslutat eller avbrutet).');
      const previous = isStudioJobId(job.payload.efter) ? await jobs.get(job.payload.efter) : null;
      if (!previous || previous.kind !== SNABB_KIND || previous.payload?.steg !== 'klippkarta' || previous.payload?.kedja !== job.payload.kedja
        || previous.status !== 'succeeded') return refusal('studio_snabb_import_no_delivery', 409, 'Kedjans klippkarta är inte klar.');
      if (job.payload.prov === true) {
        return answer({ done: true, phase: 'klar', counts: {}, warnings: [], summary: 'Provkörning: importvägen till Admin svarar och nyckeln stämmer. Inget skapades i Admin.' });
      }
      // Före varje skrivning: jobbet körs fortfarande och ingen har bett om avbrytning.
      const stillAuthorized = async () => { const current = await jobs.get(id); return current?.status === 'running' && !current.cancelRequestedAt; };
      try {
        created ??= await importer(files);
        const result = await created.run({ leveransJobId: previous.id, dealer: { id: job.payload.namn, label: job.payload.etikett }, actor: job.createdBy,
          budgetMs, signal: request.signal, stillAuthorized, binding: snabbDealerBinding({ files, kedja: job.payload.kedja, dealerId: job.payload.namn }) });
        return answer(result);
      } catch (error) {
        const retry = isRetryableImportError(error);
        const code = retry ? 'studio_snabb_import_retry' : typeof error?.code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(error.code) ? error.code : 'studio_snabb_import_failed';
        const status = retry ? 503 : [400, 403, 404, 408, 409, 413, 422, 503].includes(error?.statusCode) ? error.statusCode : 503;
        // Serverfel loggas med kod (aldrig hemligheter); svaret till workern bär bara kod och mening.
        if (status === 503) { try { logStudioServerFailure(error?.cause ?? error, { method: 'POST', route: '/admin-app/api/jobs/import' }); } catch { /* svaret går ändå */ } }
        return answer({ error: code, ...(typeof error?.detail === 'string' && error.detail ? { detail: error.detail } : {}),
          ...(error?.phase ? { phase: error.phase } : {}), ...(Array.isArray(error?.problems) ? { problems: error.problems.slice(0, 20) } : {}) }, status);
      }
    },
  });
}
