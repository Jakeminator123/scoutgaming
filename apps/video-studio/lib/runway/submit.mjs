// One paid Runway POST (start a task). Server only.
//
// Why this file exists next to apps/studio/lib/runway-client.mjs: the product client
// keeps its submitTask() private and has no video_to_video, which the recommended
// dealer recipe (aleph2) needs. The client is product code on main and is not changed
// from this branch. So the studio has this one generic submit, and imports the
// client's RUNWAY_API_BASE, RUNWAY_API_VERSION, RunwayError and TASK_ID instead of
// copying them: host, API version, error shape (statusCode/code/submitUnknown) and the
// accepted task id then stay identical to the product client. Uploads, polling and
// downloads still go through the product client itself (asset, task, download).
//
// The rules are the client's rules for paid POSTs: no automatic retry, ever. Only a
// definite 4xx rejection proves nothing was started. A timeout or network error, 408,
// 5xx, an unreadable body and a 2xx without a usable task id may all hide a running,
// billed task, so they are reported as submitUnknown.
import { RUNWAY_API_BASE, RUNWAY_API_VERSION, RunwayError, TASK_ID } from '../../../studio/lib/runway-client.mjs';

export const PAID_ENDPOINTS = Object.freeze(['/v1/text_to_image', '/v1/image_to_video', '/v1/video_to_video', '/v1/avatar_videos']);
const MIN_KEY_LENGTH = 16;

const safeText = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 500) : '';
const unknown = detail => new RunwayError(`Runway gav inget säkert svar (${detail}); jobbet kan ha startats. Kontrollera Runway-portalen och koppla task-ID.`,
  { status: 503, code: 'runway_submit_unknown', submitUnknown: true });

/**
 * POST one task. Resolves {taskId, estimatedCredits}; rejects with RunwayError
 * (submitUnknown true when the outcome cannot be known).
 */
export async function submitTask(path, body, { key, fetchImpl = fetch, timeoutMs = 90_000, baseUrl = RUNWAY_API_BASE } = {}) {
  if (!PAID_ENDPOINTS.includes(path)) throw new RunwayError('Okänd Runway-endpoint.', { status: 422, code: 'runway_bad_endpoint' });
  if (typeof key !== 'string' || key.trim().length < MIN_KEY_LENGTH) throw new RunwayError('RUNWAY_API_KEY saknas.', { status: 503, code: 'runway_key_missing' });
  let payload;
  try { payload = JSON.stringify(body); } catch { throw new RunwayError('Payloaden kunde inte kodas.', { status: 422, code: 'runway_bad_body' }); }
  let response;
  try {
    response = await fetchImpl(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key.trim()}`, 'X-Runway-Version': RUNWAY_API_VERSION, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: payload, signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
    });
  } catch { throw unknown('inget svar i tid'); }
  let text;
  try { text = await response.text(); }
  catch {
    if (response.ok || response.status >= 500 || response.status === 408) throw unknown(`svaret bröts, HTTP ${response.status}`);
    throw Object.assign(new RunwayError(`Runway-svaret kunde inte läsas (HTTP ${response.status}).`, { status: 422, code: 'runway_unreadable' }), { httpStatus: response.status });
  }
  let data = null, parsed = true;
  try { data = text ? JSON.parse(text) : null; } catch { parsed = false; }
  if (!response.ok) {
    if (response.status >= 500 || response.status === 408) throw unknown(`HTTP ${response.status}`);
    const issues = Array.isArray(data?.issues) ? ` ${safeText(JSON.stringify(data.issues))}` : '';
    const detail = (safeText(data?.error ?? data?.message ?? text) || `HTTP ${response.status}`) + issues;
    const code = response.status === 401 || response.status === 403 ? 'runway_unauthorized' : response.status === 429 ? 'runway_rate_limited' : response.status === 402 ? 'runway_credits' : 'runway_request_failed';
    throw Object.assign(new RunwayError(`Runway avvisade anropet: ${detail.slice(0, 800)}`, { status: 422, code }), { httpStatus: response.status });
  }
  if (!parsed) throw unknown(`oläsbart svar, HTTP ${response.status}`);
  if (typeof data?.id !== 'string' || !TASK_ID.test(data.id)) throw unknown('svaret saknade giltigt task-ID');
  const credits = data?.estimatedCost?.credits;
  return { taskId: data.id, estimatedCredits: Number.isFinite(credits) ? credits : null };
}
