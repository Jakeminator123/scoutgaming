// Replikjobbets leverans (jobbtypen repliker): det workern (services/studio-worker/kinds/repliker.mjs) och Admin
// (apps/admin/lib/tal-route.mjs) delar. Workern lägger varje färdigt klipp privat i dealerns mediamapp på exakt den sökväg
// som Admin räknar ut ur dealern och klippets sha256, och lämnar listan; Admin tar aldrig en sökväg på workerns ord.
// Ingen I/O.
import { createHash } from 'node:crypto';
import { mediaBlobPath } from './private-media-contract.mjs';

const DEALER = /^[a-z][a-z0-9-]{0,39}$/, SHA = /^[a-f0-9]{64}$/, LINE = /^[a-z][a-z0-9]{1,29}$/;
/**
 * Högst så många tagningar i en leverans: de tio replikerna, repliken för slut budget och de övriga talfack som görs om för
 * röstregeln (alla 18 talfack, SPEECH_SLOT_IDS i packages/presentation/contracts/speech-slot-bindings.mjs). Klippets största
 * storlek är endpointens tak (bake.py).
 */
export const REPLIKER_MAX_TAKES = 18;
export const REPLIKER_MAX_BYTES = 10 * 1024 * 1024;
const invalid = () => { throw Object.assign(new Error('studio_repliker_invalid'), { code: 'studio_repliker_invalid', statusCode: 422 }); };

/** Postens id för en replik: samma dealer och samma bytes ger alltid samma post, så en omsänd leverans registrerar inget nytt. */
export function replikMediaId(dealerId, sha256) {
  if (!DEALER.test(dealerId ?? '') || !SHA.test(sha256 ?? '')) invalid();
  const hex = createHash('sha256').update(`repliker:${dealerId}:${sha256}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${((Number.parseInt(hex[16], 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Klippets enda sökväg i privat Blob: dealerns uppladdningar, som Admins egen uppladdning (studio-upload-service.mjs). */
export function replikMediaPath(dealerId, sha256) {
  return mediaBlobPath(`dealers/${dealerId}/review/uploads`, replikMediaId(dealerId, sha256), sha256, 'mp4');
}

/**
 * Workerns leverans {rost: {provider, voiceId, modelId}, tagningar: [{replik, text, sha256, size, rutor}]}, kontrollerad till
 * formen; innehållet (replikens text, bytes och rutor) prövar Admin mot sin egen källa och mot lagret.
 */
export function validateReplikerDelivery(body) {
  const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const keys = (value, names) => plain(value) && Object.keys(value).sort().join() === [...names].sort().join();
  if (!keys(body, ['rost', 'tagningar']) || !keys(body.rost, ['provider', 'voiceId', 'modelId']) || body.rost.provider !== 'elevenlabs'
    || !/^[A-Za-z0-9]{8,64}$/.test(body.rost.voiceId ?? '') || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(body.rost.modelId ?? '')
    || !Array.isArray(body.tagningar) || !body.tagningar.length || body.tagningar.length > REPLIKER_MAX_TAKES) invalid();
  const seen = new Set();
  const tagningar = body.tagningar.map(row => {
    if (!keys(row, ['replik', 'text', 'sha256', 'size', 'rutor']) || !LINE.test(row.replik ?? '') || seen.has(row.replik)
      || typeof row.text !== 'string' || !row.text || row.text.length > 1000 || !SHA.test(row.sha256 ?? '')
      || !Number.isSafeInteger(row.size) || row.size < 16 || row.size > REPLIKER_MAX_BYTES
      || !Number.isSafeInteger(row.rutor) || row.rutor < 1 || row.rutor > 600) invalid();
    seen.add(row.replik);
    return { replik: row.replik, text: row.text, sha256: row.sha256, size: row.size, rutor: row.rutor };
  });
  return { rost: { provider: 'elevenlabs', voiceId: body.rost.voiceId, modelId: body.rost.modelId }, tagningar };
}
