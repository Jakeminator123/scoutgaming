// The job journal: workspace/runway/<yyyy-mm-dd>/<job>/{request,submit,task,download}.json,
// output.<ext>, output.sha256 and manifest.v3.json. Server only.
//
// request.json is written before anything is sent and never changes; its sha256 is the
// approval token. submit.json is created exclusively ('wx') in state "sending" before the
// paid POST, so a crash mid-send leaves "sending", which reads as an unknown outcome.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256Bytes } from '../v3/measure.mjs';
import { JOB_ID, readJson } from './paths.mjs';

export const FILES = Object.freeze({
  request: 'request.json', submit: 'submit.json', task: 'task.json', download: 'download.json', manifest: 'manifest.v3.json', outputSha: 'output.sha256',
});
export const TERMINAL = new Set(['SUCCEEDED', 'FAILED', 'CANCELLED']);
// Only a submit that definitely reached nothing paid may be sent again.
export const RESUBMITTABLE = new Set(['not_sent', 'rejected']);

export const STATUS_LABELS = Object.freeze({
  planned: 'Planerad', sending: 'Skickas', not_sent: 'Ej skickad', rejected: 'Avvisad', unknown: 'Osäker',
  submitted: 'Skickad', pending: 'Köad', throttled: 'Väntar på plats', running: 'Körs', succeeded: 'Klar hos Runway',
  done: 'Hämtad', failed: 'Misslyckad', cancelled: 'Avbruten',
});

export async function readJob(dir) {
  let requestBytes;
  try { requestBytes = await readFile(join(dir, FILES.request)); }
  catch (error) { if (error?.code === 'ENOENT') return null; throw error; }
  const requestText = requestBytes.toString('utf8');
  let request;
  try { request = JSON.parse(requestText); } catch { request = null; }
  const [submit, task, download] = await Promise.all([FILES.submit, FILES.task, FILES.download].map(name => readJson(join(dir, name)).catch(() => null)));
  return { request, requestText, requestSha256: sha256Bytes(requestBytes), submit, task, download };
}

/** One status for the panel. `sending` tells whether this process is sending it right now. */
export function effectiveStatus(job, { sending = false } = {}) {
  const submit = job.submit;
  if (!submit) return 'planned';
  if (submit.status === 'sending') return sending ? 'sending' : 'unknown';
  if (submit.status !== 'submitted') return ['not_sent', 'rejected', 'unknown'].includes(submit.status) ? submit.status : 'unknown';
  if (job.download) return 'done';
  const status = job.task?.status;
  if (!status) return 'submitted';
  return { PENDING: 'pending', THROTTLED: 'throttled', RUNNING: 'running', SUCCEEDED: 'succeeded', FAILED: 'failed', CANCELLED: 'cancelled' }[status] ?? 'submitted';
}

export async function listJobDirs(layout) {
  let days;
  try { days = await readdir(layout.runway, { withFileTypes: true }); } catch { return []; }
  const out = [];
  for (const day of days) {
    if (!day.isDirectory() || !/^\d{4}-\d{2}-\d{2}$/.test(day.name)) continue;
    let jobs;
    try { jobs = await readdir(join(layout.runway, day.name), { withFileTypes: true }); } catch { continue; }
    for (const job of jobs) {
      const match = job.isDirectory() ? JOB_ID.exec(job.name) : null;
      if (match && `${match[1]}-${match[2]}-${match[3]}` === day.name) out.push({ jobId: job.name, dir: join(layout.runway, day.name, job.name) });
    }
  }
  return out.sort((a, b) => b.jobId.localeCompare(a.jobId));
}

/** Every {"$ref": {...}} placeholder in a body, with a setter to swap in the real URI. */
export function collectRefs(body) {
  const found = [];
  const visit = (value, set) => {
    if (Array.isArray(value)) value.forEach((item, index) => visit(item, next => { value[index] = next; }));
    else if (value && typeof value === 'object') {
      if (Object.keys(value).length === 1 && value.$ref && typeof value.$ref === 'object') found.push({ ref: value.$ref, set });
      else for (const key of Object.keys(value)) visit(value[key], next => { value[key] = next; });
    }
  };
  visit(body, () => { throw new Error('Body kan inte vara en referens.'); });
  return found;
}

/** Replace any occurrence of the key in a text that is about to be stored or shown. */
export function redactor(key) {
  const secret = typeof key === 'string' ? key.trim() : '';
  return text => {
    let out = String(text ?? '');
    if (secret.length >= 8) out = out.split(secret).join('[hemlig]');
    return out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/g, 'Bearer [hemlig]');
  };
}
