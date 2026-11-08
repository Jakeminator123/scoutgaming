// Snabbjobbet från sidan /studio/snabb: anropen till Admins jobbväg /admin-app/api/jobs/snabb (apps/admin/lib/
// snabb-api.mjs) med den inloggade Admin-sessionen (kakan bo_jwt, samma ursprung, som Admins jobbklient i
// apps/admin/client/admin/lib/jobs.mjs). Sidan skickar namn, beskrivning och foto; servern bygger och köar kedjan, och läget ligger i
// kön, så en omladdning läser bara kedjan igen. Enda importen är klippnivåernas kontrakt (ren data utan importer), så
// modulen körs likadant i webbläsaren och i proven.

import { CLIP_TIERS, CLIP_TIER_LABELS, CLIP_TIER_TEXT } from '../../../../packages/presentation/contracts/clip-tiers.mjs';

export const SNABB_URL = '/admin-app/api/jobs/snabb';
export const JOBS_URL = '/admin-app/api/jobs';
const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

/** Statusorden på sidan (kedjans vy, packages/studio-registry/server/snabb-chain.mjs). */
export const SNABB_STATUS_TEXT = Object.freeze({ vantar: 'Väntar', pagar: 'Pågår', klart: 'Klart', fel: 'Fel', avbrutet: 'Avbrutet', 'inte-startat': 'Väntar' });

const MESSAGES = Object.freeze({
  snabb_foto_ogiltig: 'Fotot ska vara en JPEG- eller PNG-bild på högst 4 MB.',
  snabb_foto_saknas: 'Fotot finns inte längre. Ladda upp det igen.',
  snabb_ogiltig: 'Ange ett namn och ett foto eller en beskrivning.',
  snabb_riktig_stangd: 'Riktiga körningar är avstängda just nu. Använd provkörningen så länge.',
  snabb_not_found: 'Snabbjobbet finns inte.',
  snabb_pagar: 'Ett steg körs redan. Vänta tills det är klart.',
  snabb_klar: 'Dealern är redan klar.',
  snabb_plan_saknas: 'Planen kunde inte läsas. Försök igen om en stund.',
  snabb_saknas_i_drift: 'Något som behövs saknas i drift. En riktig körning kan inte starta förrän det finns.',
  studio_conflict: 'Någon startade samma steg nyss. Läs in sidan igen.',
  studio_migration_required: 'Jobbkön är inte installerad ännu.',
  studio_job_storage_unavailable: 'Jobbens lager är inte konfigurerat här.',
  studio_job_storage_failed: 'Jobbens lager svarade inte. Försök igen.',
  studio_job_file_missing: 'Filen finns inte (ännu).',
  snabb_inte_klar: 'Klipp kan göras om först när dealern är klar i Admin.',
  snabb_prov: 'En provkörning har ingen dealer i Admin att göra om klipp för.',
  snabb_dealer_upptagen: 'Dealern i Admin skapades inte av det här snabbjobbet.',
  snabb_for_manga_forsok: 'Kedjan har gjorts om för många gånger. Börja om med en ny dealer.',
  snabb_omgor_ogiltig: 'Välj ett till åtta klipp att göra om.',
  snabb_omfattning_ogiltig: 'Välj Grund eller Utökad.',
  snabb_omfattning_last: 'Omfattningen går inte att byta längre, eftersom dealern redan har börjat göras. När den är klar kan du fylla på Grund till Utökad.',
  snabb_pafyllning_ingen: 'Det finns inget att fylla på för den här dealern.',
  snabb_pafyllning_saknas: 'Dealern kan inte fyllas på just nu.',
});

/** Kedjans klippnivåer, deras namn och vad som ingår, ur kontraktet (clip-tiers.mjs): sidan skickar alltid en av dem. */
export const SNABB_OMFATTNINGAR = CLIP_TIERS;
export const SNABB_OMFATTNING_LABELS = CLIP_TIER_LABELS;
export const SNABB_OMFATTNING_TEXT = CLIP_TIER_TEXT;
const omfattningOf = value => {
  if (!SNABB_OMFATTNINGAR.includes(value)) throw new SnabbRequestError(MESSAGES.snabb_omfattning_ogiltig, 400, 'snabb_omfattning_ogiltig');
  return value;
};

export class SnabbRequestError extends Error {
  constructor(message, status = 0, code = null) { super(message); this.name = 'SnabbRequestError'; this.status = status; this.code = code; }
}
export function snabbErrorMessage(status, code) {
  if (typeof code === 'string' && Object.hasOwn(MESSAGES, code)) return MESSAGES[code];
  if (status === 401) return 'Din session har gått ut. Logga in i Admin igen.';
  if (status === 403) return 'Du saknar behörighet. Logga in i Admin med ett administratörskonto.';
  if (status === 404) return MESSAGES.snabb_not_found;
  if (status === 413) return MESSAGES.snabb_foto_ogiltig;
  return `Servern svarade inte${status ? ` (${status})` : ''}. Försök igen.`;
}

async function call(fetchImpl, url, { method = 'GET', body, raw, contentType, signal, accept = 'application/json' } = {}) {
  let response;
  const headers = { accept, ...(raw ? { 'Content-Type': contentType } : body === undefined ? {} : { 'Content-Type': 'application/json' }) };
  try {
    response = await fetchImpl(url, { method, credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal, headers,
      ...(raw ? { body: raw } : body === undefined ? {} : { body: JSON.stringify(body) }) });
  } catch {
    if (signal?.aborted) throw new SnabbRequestError('Begäran avbröts.', 408);
    throw new SnabbRequestError(snabbErrorMessage(0));
  }
  if (accept !== 'application/json') {
    if (!response.ok) throw new SnabbRequestError(snabbErrorMessage(response.status), response.status);
    return response;
  }
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    // En kod som sidan inte känner har serverns egen mening (studio-jobs-api.mjs lägger den i felsvaret).
    const text = typeof result?.error === 'string' && !Object.hasOwn(MESSAGES, result.error) && typeof result?.message === 'string' && result.message ? result.message : snabbErrorMessage(response.status, result?.error);
    throw new SnabbRequestError(text, response.status, result?.error ?? null);
  }
  return result;
}
const chainOf = result => {
  if (!result?.kedja || !ID.test(result.kedja.kedja ?? '')) throw new SnabbRequestError('Svaret saknade snabbjobbet.');
  return result.kedja;
};
const chainUrl = (kedja, suffix = '') => {
  if (typeof kedja !== 'string' || !ID.test(kedja)) throw new SnabbRequestError(MESSAGES.snabb_not_found, 404, 'snabb_not_found');
  return `${SNABB_URL}/${kedja}${suffix}`;
};
const jobUrl = (id, suffix) => {
  if (typeof id !== 'string' || !ID.test(id)) throw new SnabbRequestError(MESSAGES.snabb_not_found, 404, 'snabb_not_found');
  return `${JOBS_URL}/${id}${suffix}`;
};

/** Fotot (JPEG eller PNG) till en ny jobbmapp; svarar med {jobb, sha256, size, typ}. */
export async function uploadSnabbPhoto(blob, { fetchImpl = fetch, signal } = {}) {
  const type = blob?.type === 'image/png' ? 'image/png' : 'image/jpeg';
  const result = await call(fetchImpl, `${SNABB_URL}/foto`, { method: 'POST', raw: blob, contentType: type, signal });
  if (!ID.test(result?.foto?.jobb ?? '')) throw new SnabbRequestError('Svaret saknade fotot.');
  return result.foto;
}
/**
 * Ny kedja: köar bara planen (gratis). {etikett, beskrivning?, foto?, prov, omfattning}. omfattning skickas alltid (grund
 * eller utokad): utan fältet gör servern utokad, och det ska aldrig hända av misstag.
 */
export async function createSnabbChain({ etikett, beskrivning, foto, prov, omfattning }, { fetchImpl = fetch, signal } = {}) {
  const body = { etikett, prov: prov === true, omfattning: omfattningOf(omfattning), ...(beskrivning ? { beskrivning } : {}), ...(foto ? { foto } : {}) };
  return chainOf(await call(fetchImpl, SNABB_URL, { method: 'POST', body, signal }));
}
export async function readSnabbChain(kedja, { fetchImpl = fetch, signal } = {}) {
  return chainOf(await call(fetchImpl, chainUrl(kedja), { signal }));
}
export async function listSnabbChains({ fetchImpl = fetch, signal } = {}) {
  const result = await call(fetchImpl, SNABB_URL, { signal });
  if (!Array.isArray(result?.kedjor)) throw new SnabbRequestError('Svaret saknade listan.');
  return { kedjor: result.kedjor, riktigOppen: result.riktigOppen === true, takMinst: Number.isSafeInteger(result.takMinst) ? result.takMinst : null };
}
/**
 * Skapa dealern och Försök igen: servern köar stegen efter det sista som lyckats. omfattning skickas alltid; en annan än
 * kedjans planerar om (gratis) innan något betalt har köats, och efter det svarar servern snabb_omfattning_last.
 */
export async function proceedSnabbChain(kedja, { omfattning }, { fetchImpl = fetch, signal } = {}) {
  return chainOf(await call(fetchImpl, chainUrl(kedja, '/fortsatt'), { method: 'POST', body: { omfattning: omfattningOf(omfattning) }, signal }));
}
export async function cancelSnabbChain(kedja, { fetchImpl = fetch, signal } = {}) {
  return chainOf(await call(fetchImpl, chainUrl(kedja, '/cancel'), { method: 'POST', body: {}, signal }));
}
/**
 * Gör om eller lägg till enskilda klipp för en klar dealer. send false (förval): bara kostnaden, inget köas och inget
 * betalt. send true: omgörningen köas, och de nya klippen läggs in i Admin som utkast när den är klar.
 * Svarar med {klipp, kostnad:{hogst, forvantat, rader}, kedja?}.
 */
export async function omgorSnabbKlipp(kedja, { klipp, send = false }, { fetchImpl = fetch, signal } = {}) {
  const result = await call(fetchImpl, chainUrl(kedja, '/omgor'), { method: 'POST', body: { klipp, send: send === true }, signal });
  if (!Number.isSafeInteger(result?.kostnad?.hogst)) throw new SnabbRequestError('Svaret saknade kostnaden.');
  return { klipp: result.klipp, kostnad: result.kostnad, ...(send === true ? { kedja: chainOf(result) } : {}) };
}
/**
 * Påfyllningen av en klar Grund-dealer till Utökad (kedjans pafyllning: omgörningen med klippen niva:utokad). Utan
 * bekraftad bara priset (send false, inget köas); bekraftad: true köar den, och sidan sätter det först efter Bekräfta.
 */
export async function pafyllSnabbKedja(chain, { bekraftad = false } = {}, options = {}) {
  const pafyllning = chain?.pafyllning;
  if (!pafyllning?.kan || !Array.isArray(pafyllning.klipp) || !pafyllning.klipp.length) throw new SnabbRequestError(MESSAGES.snabb_pafyllning_saknas, 409, 'snabb_pafyllning_saknas');
  return omgorSnabbKlipp(chain.kedja, { klipp: pafyllning.klipp, send: bekraftad === true }, options);
}
/**
 * Priset per omfattning ur kedjans plan (snabb-plan.json nivaer.{grund,utokad}.{hogst, forvantat, fack}), eller null när
 * planen inte finns än eller saknar nivåerna (en plan från före nivåerna): sidan visar då valen utan siffror.
 */
export function snabbNivaPris(plan) {
  const nivaer = plan?.nivaer;
  if (!nivaer || typeof nivaer !== 'object') return null;
  const rows = SNABB_OMFATTNINGAR.map(niva => {
    const row = nivaer[niva];
    return Number.isSafeInteger(row?.hogst) && Number.isSafeInteger(row?.forvantat)
      ? [niva, { hogst: row.hogst, forvantat: row.forvantat, fack: Number.isSafeInteger(row.fack) ? row.fack : null }] : null;
  });
  return rows.every(Boolean) ? Object.fromEntries(rows) : null;
}
/** Adressen till en fil i ett jobbs mapp (bilder visas direkt; video hämtas som blob, se artifactBlob). */
export const snabbArtifactUrl = (jobId, name) => jobUrl(jobId, `/files/artifacts/${encodeURIComponent(name)}`);
/** Planens fil (snabb-plan.json) i planjobbets mapp. */
export async function readSnabbPlan(planJob, { fetchImpl = fetch, signal } = {}) {
  return call(fetchImpl, snabbArtifactUrl(planJob, 'snabb-plan.json'), { signal });
}
/** Jobbets journal: steg, PLAN och BETALT, artefakter, sammanfattning och fel. */
export async function readSnabbJournal(jobId, { fetchImpl = fetch, signal } = {}) {
  return call(fetchImpl, jobUrl(jobId, '/files/journal.json'), { signal });
}
/** En fil som blob (video spelas då upp utan Range-stöd i filvägen). */
export async function snabbArtifactBlob(jobId, name, { fetchImpl = fetch, signal } = {}) {
  return (await call(fetchImpl, snabbArtifactUrl(jobId, name), { signal, accept: '*/*' })).blob();
}

/** Credits enligt journalernas BETALT-rader (det som faktiskt kostat). */
/**
 * Till och från bord (Dealer kommer in / går ut) som dealersteget inte levererade: dealerstegets journal laddar upp
 * till-bord.mp4 och fran-bord.mp4 när klippen finns (kinds/snabb.mjs). Svarar riktningarna som saknas ('till bord',
 * 'från bord'), tom lista när båda finns, och null innan dealersteget har en journal med förhandsvisningen.
 */
export function tillbordSaknas(journal) {
  const files = journal?.artifacts ?? [];
  if (!files.some(row => row?.name === 'vila.mp4')) return null;
  return [['till-bord.mp4', 'till bord'], ['fran-bord.mp4', 'från bord']].filter(([name]) => !files.some(row => row?.name === name)).map(([, text]) => text);
}

export function paidCredits(journals) {
  return (journals ?? []).flatMap(journal => journal?.entries ?? []).filter(entry => entry?.type === 'BETALT' && Number.isFinite(entry.credits))
    .reduce((sum, entry) => sum + entry.credits, 0);
}

const CODE_TEXT = Object.freeze({
  snabb_kostnadstak: 'Steget skulle kosta mer än det godkända beloppet och startades inte.',
  snabb_foto_saknas: 'Fotot fanns inte i jobbets mapp. Börja om med fotot.',
  snabb_plan_saknas: 'Planen fanns inte i jobbtjänsten. Börja om från början.',
  snabblage_requirements_missing: 'Något som steget behöver saknas i jobbtjänsten',
  studio_bank_missing: 'Filmbanken saknas i lagret (croupier/bank/paow/).',
  studio_bank_file_mismatch: 'En fil i filmbanken stämmer inte med BANK.json.',
  studio_bank_manifest_invalid: 'Filmbankens BANK.json är ogiltig.',
  studio_bank_storage_failed: 'Filmbanken kunde inte läsas ur lagret.',
  studio_bank_storage_unavailable: 'Jobbtjänsten når inte lagret med filmbanken.',
  studio_job_cancelled: 'Avbrutet.',
  studio_job_chain_stopped: 'Steget före lyckades inte, så det här startade aldrig.',
  studio_worker_shutdown: 'Jobbtjänsten startades om mitt i steget. Försök igen återupptar utan ny kostnad för det som redan är klart.',
  studio_job_stale: 'Jobbtjänsten slutade svara mitt i steget (troligen en omstart). Försök igen återupptar utan ny kostnad för det som redan är klart.',
  studio_job_timeout: 'Steget tog för lång tid och stoppades. Försök igen återupptar utan ny kostnad för det som redan är klart.',
  studio_job_storage_failed: 'Jobbens lager svarade inte. Försök igen.',
  snabb_import_nyckel_saknas: 'Nyckeln för importen till Admin saknas (STUDIO_WORKER_ADMIN_TOKEN i jobbtjänsten och i Admin, CROUPIER_PUBLIC_ORIGIN i jobbtjänsten).',
});
/** Felet i ett steg (job.lastError: "kod: text") som en mening för sidan. */
export function snabbStepError(lastError) {
  if (typeof lastError !== 'string' || !lastError) return null;
  const [code, ...rest] = lastError.split(': ');
  const detail = rest.join(': ').trim();
  const text = CODE_TEXT[code];
  if (code === 'snabblage_requirements_missing') return `${text}: ${detail.replace(/^saknas:\s*/, '')}.`;
  if (/nyckelprov/.test(detail)) return 'Referensbilden klarade inte kontrollen (dealern måste gå att skilja från bakgrunden). Prova ett annat foto: rakt framifrån, jämnt ljus och en enkel bakgrund.';
  if (text) return text;
  if (['snabb_steg_ej_klart', 'snabblage_step_failed', 'snabb_import_misslyckades'].includes(code) && detail) return detail.endsWith('.') || detail.endsWith(')') ? detail : `${detail}.`;
  return detail ? `Steget misslyckades: ${detail}` : 'Steget misslyckades.';
}

/** Lobbybild och lobbyloop ur grundloopen (Admins automatiska väg, POST /admin-app/api/dealers/lobby-media/auto) med sessionen. */
export async function requestSnabbLobbyMedia(dealerId, { fetchImpl = fetch, signal } = {}) {
  return call(fetchImpl, '/admin-app/api/dealers/lobby-media/auto', { method: 'POST', body: { dealerId }, signal });
}

/** Länkarna i Admin för en färdig dealer: dealerns klipp, och sidan där Sätt vid bord ger dealern ett spelbord. */
export function snabbAdminLinks(namn) {
  const id = encodeURIComponent(namn);
  return Object.freeze({ dealer: `/admin/dealers/${id}`, spelbord: `/admin/dealers/${id}/anvands` });
}
