// Snabbjobbet: en dealer ur ett foto och/eller en beskrivning (/studio/snabb), som en kedja av Studio-jobb av typen
// snabb med ett steg per jobb (studio-jobs-contract.mjs). Studio-servern (apps/admin/lib/snabb-api.mjs) köar
// kedjan och läser den; workern (services/studio-worker/kinds/snabb.mjs) kör stegen. Läget ligger helt i kön:
// varje jobb bär kedjans id, sitt nummer (nr) och föregående jobb (efter), och sidan räknar bara fram vyn.
//
//   1 plan        gratis: fotot, bibliotekets plan, kostnaden och vad som saknas i drift (artifacts/snabb-plan.json)
//   2 portratt    fotot som identitetsbild, eller ett porträtt ur beskrivningen (betalt utan foto)
//   3 dealer      Dealer Factory, standardvilan, varianter och gest (betalt, tar längst tid)
//   4 klippkarta  klippen i klippkartans fack och leveransen i jobbets mapp
//   5 import      dealern i Admin: klippen, speltid, passning, landningar, vila och fack (Admin-servern kör importen)
//
// Planen köas när sidan går från "Vem är dealern?" till "Så här blir det"; resten köas först när användaren
// trycker Skapa dealern (snabbContinuation), med det tak som API:t räknat ut. Ett steg som lyckats köas aldrig
// igen, och Försök igen fortsätter från första steget som inte lyckats. Inga importer utöver kontraktet,
// klippnivåerna (packages/presentation/contracts/clip-tiers.mjs, ren data) och node:crypto: modulen följer med workerns
// image (packages/studio-registry/server/ och packages/presentation/).
import { createHash } from 'node:crypto';
import { SNABB_STEPS, isStudioJobId, isStudioJobTerminal } from './studio-jobs-contract.mjs';
import { CLIP_TIER_DEFAULT } from '../../presentation/contracts/clip-tiers.mjs';

export const SNABB_KIND = 'snabb';
/**
 * Riktiga (betalda) körningar är öppna sedan importen till Admin är kedjans sista steg. Med false kör sidan bara
 * provläget, där inget betalt skickas, och Studio-servern nekar en riktig kedja med snabb_riktig_stangd.
 */
export const SNABB_RIKTIG_OPPEN = true;
/** Planens fil i planjobbets mapp (skriven av workern, läst av Studio och sidan). */
export const SNABB_PLAN_FILE = 'artifacts/snabb-plan.json';
export const SNABB_PLAN_SCHEMA = 'snabb-plan/1';
/**
 * Dealerns läge mot nästa klippnivå i klippkartans jobbmapp (skrivet av workern efter varje klippkarta, läst av Admin):
 * {schema, omfattning, till, saknas}. saknas är de av nästa nivås klipp som dealern inte har i jobbmotorns tillstånd.
 */
export const SNABB_PAFYLLNING_FILE = 'artifacts/pafyllning.json';
export const SNABB_PAFYLLNING_SCHEMA = 'snabb-pafyllning/1';
/** Stegen som sidan visar, i kedjans ordning. Orden följer ordlistan: Dealer, Klipp, klippkarta. */
export const SNABB_STEG = Object.freeze([
  Object.freeze({ steg: 'plan', rubrik: 'Kontroll och kostnad', text: 'Fotot och beskrivningen läses, kostnaden räknas och allt som behövs kontrolleras.' }),
  Object.freeze({ steg: 'portratt', rubrik: 'Porträtt', text: 'Fotot används som det är; utan foto skapas ett porträtt ur beskrivningen.' }),
  Object.freeze({ steg: 'dealer', rubrik: 'Dealerns klipp', text: 'Giv, kort, sko, vila och gester görs med dealerns ansikte. Det här tar längst tid.' }),
  Object.freeze({ steg: 'klippkarta', rubrik: 'Klippkartan', text: 'Klippen sorteras in i klippkartans fack.' }),
  Object.freeze({ steg: 'import', rubrik: 'Dealern i Admin', text: 'Dealern skapas i Admin, klippen läggs i facken, speltid och passning mäts och vilan ställs in.' }),
]);
if (SNABB_STEG.map(row => row.steg).join() !== SNABB_STEPS.join()) throw new Error('snabb_steps_mismatch');
/** Betalda steg i kedjan (bibliotekets BETALDA för dealern). */
export const SNABB_BETALDA = Object.freeze(['portratt', 'dealer']);

const byNr = (a, b) => Number(a.payload?.nr) - Number(b.payload?.nr) || String(a.createdAt).localeCompare(String(b.createdAt));
const STATUS = Object.freeze({ queued: 'vantar', running: 'pagar', succeeded: 'klart', failed: 'fel', cancelled: 'avbrutet' });

/** Ett jobbs id ur kedjan, steget och försöket: samma begäran två gånger ger samma id (och 409 i kön). */
export function snabbJobId(kedja, steg, forsok) {
  if (!isStudioJobId(kedja) || !SNABB_STEPS.includes(steg) || !Number.isSafeInteger(forsok) || forsok < 1) throw new TypeError('snabb_job_id_invalid');
  const hex = createHash('sha256').update(`snabb:${kedja}:${steg}:${forsok}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16], 16) % 4]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Ett dealer-id ur namnet: gemener, a–z, siffror och enkla bindestreck; ledigt bland `taken`. `accept` (Studio ger
 * isActiveDealerId) nekar ett id som produkten inte godtar för en ny dealer (reserverat eller pensionerat), så att en
 * kedja aldrig betalar för en dealer som importen sedan måste neka.
 */
export function snabbDealerId(etikett, taken = [], { prefix = '', accept = () => true } = {}) {
  const base = String(etikett ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^[^a-z]+/, '');
  const stem = `${prefix}${base || 'dealer'}`.slice(0, 33).replace(/-+$/, '');
  const used = new Set(taken);
  for (let n = 1; n < 1000; n += 1) {
    const id = n === 1 ? stem : `${stem}-${n}`;
    if (!used.has(id) && /^[a-z][a-z0-9-]{1,38}$/.test(id) && accept(id)) return id;
  }
  throw new TypeError('snabb_dealer_id_exhausted');
}

/**
 * Den första planbegäran i en ny kedja; planjobbets id är kedjans id. omfattning är kedjans klippnivå (grund eller utokad,
 * packages/presentation/contracts/clip-tiers.mjs); utan den gör planen utokad.
 */
export function snabbPlanPayload({ kedja, namn, etikett, prov, beskrivning, foto, omfattning }) {
  return { kedja, nr: 1, efter: null, steg: 'plan', namn, etikett, prov, ...(beskrivning ? { beskrivning } : {}), ...(foto ? { foto } : {}), ...(omfattning ? { omfattning } : {}) };
}
/** Kedjans klippnivå enligt planen: den senaste planjobbets omfattning (förvalet, Utökad, när fältet saknas). */
const planensOmfattning = planJobs => planJobs.at(-1)?.payload?.omfattning ?? CLIP_TIER_DEFAULT;

/** Planens fil, kontrollerad: {kostnad:{hogst, forvantat}, steg, tid, saknas, ...} eller null. */
export function readSnabbPlan(value) {
  const count = number => Number.isSafeInteger(number) && number >= 0 && number <= 100_000;
  if (value?.schema !== SNABB_PLAN_SCHEMA || !count(value.kostnad?.hogst) || !count(value.kostnad?.forvantat) || !Array.isArray(value.saknas)
    || !value.saknas.every(row => typeof row === 'string') || typeof value.prov !== 'boolean') return null;
  return value;
}

/** Vyn som sidan visar, räknad ur kedjans jobb (alla snabb-jobb med samma kedja). */
export function snabbChainView(jobs, kedja) {
  const own = (jobs ?? []).filter(job => job?.kind === SNABB_KIND && job.payload?.kedja === kedja).sort(byNr);
  if (!own.length) return null;
  const first = own.find(job => job.payload.steg === 'plan') ?? own[0];
  const latest = steg => own.filter(job => job.payload.steg === steg).at(-1) ?? null;
  const steg = SNABB_STEG.map(row => {
    const job = latest(row.steg);
    return { ...row, status: job ? STATUS[job.status] ?? 'vantar' : 'inte-startat', avbryts: Boolean(job?.cancelRequestedAt && !isStudioJobTerminal(job.status)),
      job: job && { id: job.id, status: job.status, startedAt: job.startedAt ?? null, finishedAt: job.finishedAt ?? null, lastError: job.lastError ?? null,
        progress: job.progress ?? null, files: job.files ?? null } };
  });
  const active = own.some(job => !isStudioJobTerminal(job.status));
  const later = steg.slice(1);
  let lage;
  if (steg[0].status !== 'klart') lage = active ? 'kontroll' : 'stoppad';
  else if (later.every(row => !row.job)) lage = 'redo';
  else if (active) lage = 'pagar';
  else if (steg.every(row => row.status === 'klart')) lage = 'klar';
  else lage = 'stoppad';
  const paid = own.filter(job => job.payload.steg !== 'plan').at(-1)?.payload.tak ?? null;
  return {
    kedja, namn: first.payload.namn, etikett: first.payload.etikett, prov: first.payload.prov === true, foto: first.payload.foto?.typ ?? null,
    omfattning: planensOmfattning(own.filter(job => job.payload.steg === 'plan')),
    skapad: first.createdAt ?? null, lage, tak: paid, avbryts: steg.some(row => row.avbryts), planJobb: steg[0].job?.id ?? null, steg,
    // Alla kedjans jobb, även tidigare försök: sidan summerar BETALT ur deras journaler.
    jobb: own.map(job => ({ id: job.id, steg: job.payload.steg, status: job.status })),
  };
}

/** Talkedjans jobbtyp (studio-jobs-contract.mjs tal): körs av talköraren på en dator med GPU, aldrig av Render-workern. */
export const TAL_KIND = 'tal';

/** Talets jobb-id ur kedjan och försöket: samma begäran två gånger ger samma id (och 409 i kön). */
export function snabbTalJobId(kedja, forsok) {
  if (!isStudioJobId(kedja) || !Number.isSafeInteger(forsok) || forsok < 1) throw new TypeError('snabb_tal_job_id_invalid');
  const hex = createHash('sha256').update(`tal:${kedja}:${forsok}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16], 16) % 4]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Talkedjans jobb för en klar riktig kedja: väntar i kön på GPU-köraren, med `efter` = kedjans senaste lyckade import
 * (dealern och tal-kroppen finns i Admin). jobs är kedjans snabb-jobb, tal dess tidigare tal-jobb. talkroppSaknas är sant
 * när dealern inte har någon tal-kropp (en Grund-kedja som inte fyllts på; snabb-api.mjs räknar det ur omgörningarna).
 * Kastar snabb_inte_klar, snabb_prov, snabb_tal_utan_talkropp eller snabb_tal_pagar (ett tal-jobb är redan köat eller
 * körs). Svarar med {id, payload}.
 */
export function snabbTalJob(jobs, kedja, { sprak = ['sv'], rost, repliker, tal = [], talkroppSaknas = false } = {}) {
  const view = snabbChainView(jobs, kedja);
  if (!view) throw Object.assign(new Error('snabb_not_found'), { code: 'snabb_not_found' });
  if (view.prov) throw Object.assign(new Error('snabb_prov'), { code: 'snabb_prov' });
  if (view.lage !== 'klar') throw Object.assign(new Error('snabb_inte_klar'), { code: 'snabb_inte_klar' });
  // Utan tal-kropp faller GPU-jobbet (tal_talkropp_saknas): nekas här, innan något köas.
  if (talkroppSaknas) throw Object.assign(new Error('snabb_tal_utan_talkropp'), { code: 'snabb_tal_utan_talkropp' });
  const own = (tal ?? []).filter(job => job?.kind === TAL_KIND && job.payload?.kedja === kedja);
  if (own.some(job => !isStudioJobTerminal(job.status))) throw Object.assign(new Error('snabb_tal_pagar'), { code: 'snabb_tal_pagar' });
  const efter = view.steg.find(row => row.steg === 'import')?.job?.id;
  if (!efter) throw Object.assign(new Error('snabb_inte_klar'), { code: 'snabb_inte_klar' });
  const payload = { kedja, efter, namn: view.namn, sprak: [...sprak], ...(rost ? { rost } : {}), ...(repliker ? { repliker: [...repliker] } : {}) };
  return { id: snabbTalJobId(kedja, own.length + 1), payload };
}

/**
 * Jobben som fortsätter kedjan: stegen efter det sista som lyckats, i ordning, med `efter` till föregående
 * jobb. Planen görs om med samma foto, beskrivning och omfattning när den inte lyckades (planIgen: också när den
 * lyckades men inget efter den har köats; omfattning byter då kedjans klippnivå). Kastar snabb_pagar när något
 * fortfarande körs och snabb_klar när allt är klart. Svarar med [{id, payload}].
 */
export function snabbContinuation(jobs, kedja, { tak, planIgen = false, omfattning }) {
  const view = snabbChainView(jobs, kedja);
  if (!view) throw Object.assign(new Error('snabb_not_found'), { code: 'snabb_not_found' });
  if (['kontroll', 'pagar'].includes(view.lage)) throw Object.assign(new Error('snabb_pagar'), { code: 'snabb_pagar' });
  // planIgen: planen görs om ensam (till exempel när det som saknades i drift har tillkommit) innan något betalt köas.
  const start = planIgen && view.lage === 'redo' ? 0 : view.steg.findIndex(row => row.status !== 'klart');
  if (start < 0) throw Object.assign(new Error('snabb_klar'), { code: 'snabb_klar' });
  const own = jobs.filter(job => job?.kind === SNABB_KIND && job.payload?.kedja === kedja);
  const plans = own.filter(job => job.payload.steg === 'plan').sort(byNr), plan = plans[0];
  const niva = omfattning ?? plans.at(-1)?.payload?.omfattning;
  let nr = Math.max(...own.map(job => Number(job.payload.nr) || 0));
  let efter = start === 0 ? null : view.steg[start - 1].job.id;
  // En plan som inte lyckades görs om ensam: kostnaden (tak) finns först när den är klar.
  return (start === 0 ? view.steg.slice(0, 1) : view.steg.slice(start)).map(row => {
    const forsok = own.filter(job => job.payload.steg === row.steg).length + 1;
    const id = snabbJobId(kedja, row.steg, forsok);
    nr += 1;
    const base = { kedja, nr, efter, steg: row.steg, namn: plan.payload.namn, etikett: plan.payload.etikett, prov: plan.payload.prov };
    const payload = row.steg === 'plan'
      ? { ...base, ...(plan.payload.beskrivning ? { beskrivning: plan.payload.beskrivning } : {}), ...(plan.payload.foto ? { foto: plan.payload.foto } : {}), ...(niva ? { omfattning: niva } : {}) }
      : { ...base, tak };
    efter = id;
    return { id, payload };
  });
}
