// Uppladdningen från webbläsaren (lib/media/uploads.mjs på servern): mät filen, kontrollera att den har
// koordinatfilens sha256, be om en klienttoken, lägg filen direkt i privat Blob och be servern läsa
// tillbaka och registrera den. Bara filen går webbläsare → Blob; routerna tar emot liten JSON.
// Beroendena kan bytas i prov (fetch, put, measure).
import { skapaUrl } from '../base-path.mjs';

const KEY = /^croupier\/skapa\/media\/([0-9a-f]{64})\.([a-z0-9]+)$/;

async function post(fetchImpl, url, body, signal) {
  const response = await fetchImpl(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  let value = null;
  try { value = await response.json(); } catch { /* svaret visas nedan */ }
  if (!response.ok) throw new Error(typeof value?.error === 'string' ? value.error : `Uppladdningen svarade ${response.status}.`);
  if (!value || typeof value !== 'object') throw new Error('Uppladdningen gav inget giltigt svar.');
  return value;
}

/**
 * Laddar upp `file` till den logiska sökvägen `path`. `expectedSha256` är koordinatfilens sha256; en
 * annan fil nekas innan något skickas. Returnerar {path, entry} ur medieindexet.
 */
export async function uploadMedia({ file, path, contentType, expectedSha256 = null }, {
  measure, fetchImpl = fetch, putImpl = async (...args) => (await import('@vercel/blob/client')).put(...args), signal, onStep = () => {}, onProgress,
} = {}) {
  onStep('Mäter filen…');
  const measured = await measure(file, contentType);
  signal?.throwIfAborted();
  if (expectedSha256 && measured.sha256 !== expectedSha256) {
    throw new Error(`Filen har inte koordinatfilens sha256 (${measured.sha256.slice(0, 12)}… i stället för ${expectedSha256.slice(0, 12)}…). Välj exakt den fil som koordinatfilen pekar på.`);
  }
  const target = { path, sha256: measured.sha256, size: file.size, contentType };
  const grant = await post(fetchImpl, skapaUrl('/api/media/uploads'), target, signal);
  const match = typeof grant.key === 'string' ? KEY.exec(grant.key) : null;
  if (!match || match[1] !== measured.sha256) throw new Error('Uppladdningens mål kunde inte verifieras.');
  if (!grant.exists) {
    if (typeof grant.clientToken !== 'string' || !grant.clientToken) throw new Error('Uppladdningens behörighet kunde inte verifieras.');
    onStep('Laddar upp…');
    const stored = await putImpl(grant.key, file, { access: 'private', token: grant.clientToken, contentType, multipart: file.size > 5 * 1024 * 1024, abortSignal: signal, onUploadProgress: onProgress });
    if (stored?.pathname !== grant.key) throw new Error('Filens privata mål kunde inte verifieras.');
  }
  onStep('Kontrollerar filen i lagret…');
  const { width, height, fps, frames, durationMs, hasAudio } = measured;
  const committed = await post(fetchImpl, skapaUrl('/api/media/uploads/commit'), { ...target, measured: { width, height, fps, frames, durationMs, hasAudio } }, signal);
  if (committed.path !== path || committed.entry?.sha256 !== measured.sha256) throw new Error('Filen är uppladdad men indexsvaret kunde inte verifieras. Ladda om sidan.');
  return committed;
}
