// Studio-jobb från webbläsaren: köa, läsa och avbryta via /studio/api/jobs med den inloggade
// Admin-sessionen (kakan bo_jwt, samma ursprung). Används av Admin; Ny dealer på /skapa/snabb har en
// egen klient med samma regler (apps/video-studio/lib/snabb/client.mjs). Inga importer, så modulen
// fungerar i webbläsaren och i proven.
// Orden följer ordlistan: Jobb, Köat, Körs, Klart, Misslyckades, Avbrutet.

export const STUDIO_JOBS_URL = '/studio/api/jobs';
const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const STATUS_TEXT = Object.freeze({ queued: 'Köat', running: 'Körs', succeeded: 'Klart', failed: 'Misslyckades', cancelled: 'Avbrutet' });
const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);
const MESSAGES = Object.freeze({
  studio_job_invalid: 'Jobbet har ett ogiltigt underlag.',
  studio_job_kind_unknown: 'Den jobbtypen finns inte.',
  studio_job_payload_too_large: 'Jobbets underlag är för stort.',
  studio_job_not_found: 'Jobbet finns inte.',
  studio_job_finished: 'Jobbet är redan avslutat.',
  studio_job_file_missing: 'Filen finns inte (ännu).',
  studio_job_storage_unavailable: 'Jobbens lager är inte konfigurerat här.',
  studio_job_storage_failed: 'Jobbens lager svarade inte. Försök igen.',
  studio_migration_required: 'Jobbkön är inte installerad ännu.',
  studio_login_required: 'Din session har gått ut. Logga in igen.',
  studio_request_rejected: 'Du saknar behörighet till jobben.',
});

export class StudioJobRequestError extends Error {
  constructor(message, status = 0, code = null) { super(message); this.name = 'StudioJobRequestError'; this.status = status; this.code = code; }
}
export function studioJobErrorMessage(status, code) {
  if (typeof code === 'string' && Object.hasOwn(MESSAGES, code)) return MESSAGES[code];
  if (status === 401) return MESSAGES.studio_login_required;
  if (status === 403) return MESSAGES.studio_request_rejected;
  if (status === 404) return MESSAGES.studio_job_not_found;
  return 'Jobben svarade inte' + (status ? ` (${status})` : '') + '. Försök igen.';
}
/** Statusordet för listan; ett begärt avbrott som workern ännu inte hunnit med visas som "Avbryts". */
export function studioJobStatusText(job) {
  if (!job || !Object.hasOwn(STATUS_TEXT, job.status)) return 'Okänt';
  return job.cancelRequestedAt && !TERMINAL.has(job.status) ? 'Avbryts' : STATUS_TEXT[job.status];
}
export const isStudioJobDone = job => Boolean(job && TERMINAL.has(job.status));

async function call(fetchImpl, url, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetchImpl(url, { method, credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
      headers: { accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  } catch {
    if (signal?.aborted) throw new StudioJobRequestError('Begäran avbröts.', 408);
    throw new StudioJobRequestError(studioJobErrorMessage(0));
  }
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new StudioJobRequestError(studioJobErrorMessage(response.status, result?.error), response.status, result?.error ?? null);
  return result;
}
const jobOf = result => {
  if (!result?.job || !ID.test(result.job.id ?? '')) throw new StudioJobRequestError('Svaret saknade jobbet.');
  return result.job;
};
const jobUrl = (base, id) => {
  if (typeof id !== 'string' || !ID.test(id)) throw new StudioJobRequestError(MESSAGES.studio_job_not_found, 404, 'studio_job_not_found');
  return `${base}/${id}`;
};

/** Köar ett jobb; svarar med jobbet (status queued) och adresserna till dess filer. */
export async function enqueueStudioJob({ kind, payload }, { fetchImpl = fetch, signal, base = STUDIO_JOBS_URL } = {}) {
  return jobOf(await call(fetchImpl, base, { method: 'POST', body: { kind, payload }, signal }));
}
export async function readStudioJob(id, { fetchImpl = fetch, signal, base = STUDIO_JOBS_URL } = {}) {
  return jobOf(await call(fetchImpl, jobUrl(base, id), { signal }));
}
export async function listStudioJobs({ fetchImpl = fetch, signal, base = STUDIO_JOBS_URL } = {}) {
  const result = await call(fetchImpl, base, { signal });
  if (!Array.isArray(result?.jobs)) throw new StudioJobRequestError('Svaret saknade jobblistan.');
  return result.jobs;
}
/** Begär avbrytning; jobbet visas som "Avbryts" tills workern har stoppat det. */
export async function cancelStudioJob(id, { fetchImpl = fetch, signal, base = STUDIO_JOBS_URL } = {}) {
  return jobOf(await call(fetchImpl, `${jobUrl(base, id)}/cancel`, { method: 'POST', body: {}, signal }));
}
