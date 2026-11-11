// Väntande raderingar i Admin (Jakob 11 november 2026: "jag har haft problem att radera saker"). Ta bort tar bort valet
// direkt, men filen i Blob raderas först när inget annat pekar på den, tidigast en kvart efter Ta bort
// (lib/layer-asset-deletion.mjs). Gamla Admin återupptog dem varje minut; nya Admin gör det här: skalet kör
// POST /api/layer-assets/cleanup när en sida öppnas och varje minut medan något väntar, och Material visar varje
// fil som väntar, vad som håller den och Försök igen. Här finns förfrågan och texterna; inga React-delar.
import { labUrl } from '../../../lib/lab-url.mjs';

export const CLEANUP_PATH = '/api/layer-assets/cleanup';
/** Händelsen på window efter varje körning, med svaret som detail (Materials lista lyssnar). */
export const CLEANUP_EVENT = 'admin-pending-deletions';
export const CLEANUP_INTERVAL_MS = 60_000;

/** Kör städningen; med id prövas bara den filen. Svarar {materials, clips}. */
export async function runCleanup(id, fetchImpl = fetch) {
  const response = await fetchImpl(labUrl(CLEANUP_PATH), { method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(id ? { id } : {}) });
  const value = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(value?.materials)) throw Error('Det gick inte att pröva raderingen just nu. Försök igen om en stund.');
  return { materials: value.materials, clips: Number.isSafeInteger(value.clips) ? value.clips : 0 };
}

/** Antalet som väntar: material och klipp. */
export const pendingCount = report => (report?.materials?.length ?? 0) + (report?.clips ?? 0);

const CODES = Object.freeze({
  studio_media_upload_grant_active: 'Väntar en kvart efter Ta bort, så att ingen pågående uppladdning hinner skriva filen igen.',
  studio_media_in_use: 'Något pekar fortfarande på filen.',
  studio_media_owned_elsewhere: 'Filen används också som ett bolags material eller under ett annat namn.',
  studio_media_published: 'En publicering i en annan arbetsyta visar filen.',
  studio_media_delete_coverage_incomplete: 'Allt som kan peka på filen gick inte att läsa just nu.',
  studio_media_delete_retry: 'Filen kunde inte raderas just nu.',
});
const HOLDERS = Object.freeze({
  'forge-profile': id => `dealerprofilen ${id} (sparade scener eller material)`,
  'forge-job': () => 'ett pågående dealerjobb', 'forge-layer-output': () => 'ett pågående dealerjobb',
  'speech-reply': () => 'ett sparat talsvar', 'speech-package': () => 'ett talpaket',
  'runtime-catalog': () => 'klippkatalogen', 'moving-speech': () => 'ett pågående rörligt tal',
  'operator-material': id => `bolaget ${id}s material`, workspace: () => 'en annan arbetsyta',
  speech: id => ({ open_session: 'en öppen talsession', live_lease: 'ett tal som pågår', unresolved_fullfile: 'en oavslutad talbeställning' }[id] ?? 'talet'),
});
const holderText = value => {
  const at = String(value).indexOf(':'), source = at < 0 ? String(value) : String(value).slice(0, at), id = at < 0 ? '' : String(value).slice(at + 1);
  return HOLDERS[source]?.(id) ?? null;
};

/**
 * Varför filen väntar, i en mening. Null när den inte prövats sedan sidan öppnades (skalet prövar högst två i minuten).
 * Okända koder sägs som de är, så att inget hinder blir osynligt.
 */
export function waitingText(row) {
  const codes = Array.isArray(row?.waitingFor) ? row.waitingFor : null;
  if (!codes) return null;
  if (!codes.length) return 'Inget håller filen längre; den raderas vid nästa försök.';
  const reasons = codes.map(code => CODES[code] ?? `Filen kunde inte raderas just nu (${code}).`);
  const holders = [...new Set((row.holders ?? []).map(holderText).filter(Boolean))];
  return `${reasons.join(' ')}${holders.length ? ` Det som håller den: ${holders.join(', ')}.` : ''}`;
}

/** Sammanfattningen överst i listan. */
export function pendingSummary(materials, clips = 0) {
  const parts = [materials ? `${materials} ${materials === 1 ? 'fil' : 'filer'} i Material` : '', clips ? `${clips} ${clips === 1 ? 'klippfil' : 'klippfiler'}` : ''].filter(Boolean);
  return parts.length ? `Borttaget men ännu inte raderat: ${parts.join(' och ')}. Admin försöker igen varje minut medan en sida är öppen.` : '';
}
