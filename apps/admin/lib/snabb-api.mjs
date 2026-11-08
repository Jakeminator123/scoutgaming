// Snabbjobbet över HTTP (/admin-app/api/jobs/snabb), under samma Admin-session, scope och ursprungsregler som
// övriga jobbvägar (studio-jobs-api.mjs gör kontrollerna innan anropet når hit). Sidan /studio/snabb skickar
// namn, beskrivning och foto; servern bygger kedjan (packages/studio-registry/server/snabb-chain.mjs) och
// köar den som Studio-jobb av typen snabb. Webbläsaren väljer aldrig stegen, och läget ligger i kön.
//
//   POST /admin-app/api/jobs/snabb/foto               fotot som rå bild (JPEG eller PNG, högst 4 MB) → 201 {foto}
//   POST /admin-app/api/jobs/snabb                    {etikett, beskrivning?, foto?, prov, omfattning?} → 201 {kedja}; köar bara planen
//   GET  /admin-app/api/jobs/snabb                    {kedjor, riktigOppen, takMinst}: de senaste kedjorna
//   GET  /admin-app/api/jobs/snabb/<kedja>            {kedja}: stegen med status, jobb och filadresser
//   POST /admin-app/api/jobs/snabb/<kedja>/fortsatt   {omfattning?} Skapa dealern / Försök igen: köar stegen efter det sista som
//                                                  lyckats; en annan omfattning före de betalda stegen gör om planen (gratis)
//
// omfattning är kedjans klippnivå (packages/presentation/contracts/clip-tiers.mjs): grund (det spelet behöver) eller utokad
// (förval: Grund plus vilovarianter, väntbitar, tal-kroppen och fler kandidater). En klar Grund-kedja fylls på till Utökad
// med omgörningen {klipp: ['niva:utokad']}; kedjans vy har den som pafyllning med kostnaden.
//   POST /admin-app/api/jobs/snabb/<kedja>/cancel     begär avbrytning av kedjans oavslutade jobb
//   POST /admin-app/api/jobs/snabb/<kedja>/omgjorda   omgjorda klipp in i Admin (ny klippkarta och import)
//   POST /admin-app/api/jobs/snabb/<kedja>/omgor      {klipp, send?}: gör om eller lägg till enskilda klipp; utan send bara
//                                                  kostnaden, med send köas omgörningen och därefter klippkarta och import
//   POST /admin-app/api/jobs/snabb/<kedja>/tal        {sprak?, rost?, repliker?} → 202 {tal}: talkedjans jobb för en klar dealer;
//                                                  väntar i kön på GPU-köraren (services/studio-worker/tools/tal-korare.mjs)
import { createHash, randomUUID } from 'node:crypto';
import { StudioJobError, SNABB_FOTO_LIMIT, SNABB_FOTO_TYPES, isStudioJobId, isStudioJobTerminal, studioJobBlobKey, validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { SNABB_KIND, SNABB_PAFYLLNING_FILE, SNABB_PAFYLLNING_SCHEMA, SNABB_PLAN_FILE, SNABB_RIKTIG_OPPEN, TAL_KIND, readSnabbPlan, snabbChainView, snabbContinuation, snabbDealerId, snabbJobId, snabbPlanPayload, snabbTalJob } from '../../../packages/studio-registry/server/snabb-chain.mjs';
import { readStudioDocumentJson } from './studio-document-api.mjs';
import { INHERITED_FILM_BANK_ID, STANDARD_FILM_BANK_ID } from '../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import { isNewDealerId } from '../../../packages/presentation/contracts/dealer-identity.mjs';
import { snabbDealerBinding } from './snabb-binding.mjs';
import { OMGOR_GRUPPER, OMGOR_KLIPP, OMGOR_MAX, OMGOR_PAFYLLNING, omgorFack, omgorFilmbank, omgorKlipp, omgorKostnad, omgorNiva, omgorOmfattning, omgorRubrik } from '../../../packages/studio-registry/server/snabb-omgor.mjs';
import { nextClipTier } from '../../../packages/presentation/contracts/clip-tiers.mjs';

/** Felkoderna och texterna som sidan visar (studio-jobs-api.mjs lägger dem i sitt felsvar). */
export const SNABB_MESSAGES = Object.freeze({
  snabb_foto_ogiltig: 'Fotot ska vara en JPEG- eller PNG-bild på högst 4 MB.',
  snabb_foto_saknas: 'Fotot finns inte längre. Ladda upp det igen.',
  snabb_ogiltig: 'Ange ett namn och ett foto eller en beskrivning.',
  snabb_riktig_stangd: 'Riktiga körningar öppnas när importen till Admin är klar. Använd provkörningen så länge.',
  snabb_not_found: 'Snabbjobbet finns inte.',
  snabb_pagar: 'Ett steg körs redan. Vänta tills det är klart.',
  snabb_klar: 'Dealern är redan klar.',
  snabb_plan_saknas: 'Planen kunde inte läsas. Försök igen om en stund.',
  snabb_saknas_i_drift: 'Något som behövs saknas i drift. En riktig körning kan inte starta förrän det finns.',
  snabb_bord_utan_placering: 'Standardbordet har ingen placering för dealerns filmbank i Admin. Lägg in bordets manifest med placeringen som material hos en dealer och försök igen.',
  studio_conflict: 'Någon startade samma steg nyss. Läs in sidan igen.',
  studio_job_name_taken: 'Namnet togs nyss av en annan dealer. Försök igen.',
  snabb_for_manga_forsok: 'Kedjan har gjorts om för många gånger. Börja om med en ny dealer.',
  snabb_inte_klar: 'Omgjorda klipp kan läggas in först när dealern är klar i Admin.',
  snabb_prov: 'En provkörning har ingen dealer i Admin att lägga in klipp i.',
  snabb_dealer_upptagen: 'En dealer med det här id:t finns redan i Admin och skapades inte av det här snabbjobbet. Börja om med ett annat namn.',
  snabb_omgor_ogiltig: 'Välj ett till åtta klipp att göra om.',
  snabb_omfattning_ogiltig: 'Välj Grund eller Utökad.',
  snabb_omfattning_last: 'Omfattningen går bara att byta innan dealern skapas. Fyll på i efterhand i stället.',
  snabb_tal_pagar: 'Talen för den här dealern väntar redan på datorn med grafikkortet eller görs nu.',
  snabb_tal_ogiltig: 'Ange språk (sv eller en), och om du vill en röst och vilka repliker.',
  snabb_tal_utan_talkropp: 'Dealern saknar underlaget för tal. Fyll på till Utökad först.',
  snabb_pafyllning_ingen: 'Det finns inget att fylla på för den här dealern.',
});
/** Jobbtyperna vars namn (payload.namn) är en mapp i jobbtjänstens tillstånd: ett nytt dealer-id får inte krocka med dem. */
const NAME_KINDS = Object.freeze([SNABB_KIND, 'snabblage']);
const fail = (code, status) => { throw new StudioJobError(code, status); };
const IMAGE = Object.freeze({ 'image/jpeg': 'jpg', 'image/png': 'png' });
const headers = Object.freeze({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
const json = (value, status = 200) => Response.json(value, { status, headers });

/** Bildtypen ur de första byten (JPEG, PNG eller WebP), annars null. */
export function snabbImageType(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, index) => bytes[index] === value)) return 'png';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

async function readImage(request) {
  const declared = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!Object.hasOwn(IMAGE, declared)) fail('snabb_foto_ogiltig', 400);
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > SNABB_FOTO_LIMIT)) fail('snabb_foto_ogiltig', 413);
  const reader = request.body?.getReader();
  if (!reader) fail('snabb_foto_ogiltig', 400);
  const chunks = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > SNABB_FOTO_LIMIT) { await reader.cancel(); fail('snabb_foto_ogiltig', 413); }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  const bytes = Buffer.concat(chunks);
  const typ = snabbImageType(bytes);
  if (!typ || typ !== IMAGE[declared] || bytes.length < 1024) fail('snabb_foto_ogiltig', 400);
  return { bytes, typ };
}
async function streamBytes(stream, limit) {
  const chunks = []; let size = 0;
  for await (const chunk of stream) { size += chunk.byteLength; if (size > limit) return null; chunks.push(Buffer.from(chunk)); }
  return Buffer.concat(chunks);
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const plainText = (value, max) => typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= max ? value.trim().replace(/\s+/g, ' ') : null;

/**
 * Snabbjobbets vägar. jobs är jobbkön (studio-jobs-store.mjs), files jobbens Blob (studio-job-blob.mjs),
 * dealerIds de dealers som finns i projektet (ett nytt dealer-id får inte krocka med dem).
 */
// Jakobs beslut 6 november: en riktig kedja får kosta minst så här mycket. Arga Clownen kom till 1 755 av planens
// 1 867 credits, så en omkörning hade kunnat stoppa kedjan. Med grundloopen i wan3 (två kandidater) och spärrens fem
// omförsök på referensbilden (8 credits styck, bara vid behov) är planens högsta 1 970 och det förväntade 1 842, så taket
// ligger kvar på 2 500 (530 credits marginal för omkörningar). Till och från bord (wan3, två kandidater per riktning, 400)
// höjer planens högsta till 2 370 och det förväntade till 2 242, men de är frivilliga: workern kör dem bara när taket
// rymmer dem efter det som redan betalats och resten av dealersteget, och annars blir dealern klar utan dem. Tal-kroppen
// (2026-11-07, två wan3-kandidater à 200) och nyckelbilderna i par (blockens källa förlängd till hela sekunder) höjer
// kedjans högsta (porträtt + dealer) till 2 824 med foto och 2 840 utan (porträttets två gen4_image-bilder à 8) på PAOW,
// så taket blir planens högsta för nya kedjor. Standard 2 (filmbanken astrid2-v1, ett block per -iu-tagning): 2 798 och 2 814.
// Väntbitarna (2026-11-07, tre wan3-kandidater à 100) höjer det till 3 124 och 3 140 på PAOW, 3 098 och 3 114 på Standard 2.
// Till och från bord i helfigur (alltid med: helfigur-ankaret 2 × 8 och fyra wan3-delar à 100, 416; delen mellan VILA och
// ankaret är syntetisk sedan 2026-11-08) ger 3 140 och 3 156 på PAOW, 3 114 och 3 130 på Standard 2.
export const SNABB_TAK_MINST = 2500;

/**
 * Omgjorda klipp till Admin: en klar riktig kedja får en ny klippkarta och en ny import (nya försök av samma steg, med
 * `efter` till kedjans senaste jobb). Klippkartan bygger leveransen ur dealerns filer i jobbtjänsten, där steget omgor
 * (snabblage) har bytt de omgjorda klippen, och importen ersätter dem i dealerns klippkarta som utkast. Inget betalt.
 * Svarar med [{id, payload}].
 */
export function snabbOmgjordaJobs(jobs, kedja) {
  const view = snabbChainView(jobs, kedja);
  if (!view) throw Object.assign(new Error('snabb_not_found'), { code: 'snabb_not_found' });
  if (view.lage !== 'klar') throw Object.assign(new Error('snabb_inte_klar'), { code: 'snabb_inte_klar' });
  if (view.prov) throw Object.assign(new Error('snabb_prov'), { code: 'snabb_prov' });
  const own = jobs.filter(job => job?.kind === SNABB_KIND && job.payload?.kedja === kedja);
  const last = [...own].sort((a, b) => Number(a.payload.nr) - Number(b.payload.nr)).at(-1);
  let nr = Number(last.payload.nr), efter = last.id;
  return ['klippkarta', 'import'].map(steg => {
    const forsok = own.filter(job => job.payload.steg === steg).length + 1, id = snabbJobId(kedja, steg, forsok);
    nr += 1;
    const payload = { kedja, nr, efter, steg, namn: view.namn, etikett: view.etikett, prov: false, tak: Number.isSafeInteger(view.tak) ? view.tak : 0 };
    efter = id;
    return { id, payload };
  });
}

/** Snabblägets jobbtyp: steget omgor gör om klippen i dealerns tillstånd i jobbtjänsten. */
const OMGOR_KIND = 'snabblage';
/** Omgörningens jobb-id ur kedjan och klippkartans försök som väntar på den: samma begäran två gånger ger samma id (409). */
export function snabbOmgorJobId(kedja, forsok) {
  if (!isStudioJobId(kedja) || !Number.isSafeInteger(forsok) || forsok < 1) throw new TypeError('snabb_omgor_job_id_invalid');
  const hex = createHash('sha256').update(`snabb-omgor:${kedja}:${forsok}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16], 16) % 4]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Ett klipp i taget (eller upp till åtta) för en klar riktig kedja: steget omgor i snabblaget (betalt, med send) och efter
 * det samma klippkarta och import som /omgjorda. Klippkartan väntar på omgörningen genom `efter` i kön, så ordningen
 * håller även om workern startar om: lyckas omgörningen läggs de nya klippen in i Admin som utkast, och misslyckas den
 * avbryts klippkartan och importen av kön (Försök igen lägger då in klippen som de är). Svarar med [{id, kind, payload}].
 */
export function snabbOmgorJobs(jobs, kedja, klipp, { filmbank = 'paow' } = {}) {
  const own = jobs.filter(job => job?.kind === SNABB_KIND && job.payload?.kedja === kedja);
  const [klippkarta, importJob] = snabbOmgjordaJobs(jobs, kedja);
  const plan = own.find(job => job.payload.steg === 'plan');
  const id = snabbOmgorJobId(kedja, own.filter(job => job.payload.steg === 'klippkarta').length + 1);
  return [
    { id, kind: OMGOR_KIND, payload: { namn: plan.payload.namn, steg: 'omgor', send: true, klipp: [...klipp], ...(filmbank !== 'paow' ? { filmbank } : {}) } },
    { ...klippkarta, kind: SNABB_KIND, payload: { ...klippkarta.payload, efter: id } },
    { ...importJob, kind: SNABB_KIND },
  ];
}

/** Planens filmbank (snabb-plan.json filmbank; utan fältet PAOW) som registrets profil-id. */
const SNABB_BANK_PROFIL = Object.freeze({ paow: INHERITED_FILM_BANK_ID, astrid2: STANDARD_FILM_BANK_ID });

/**
 * standardPlacement(profilId): bordsstandarden för en filmbank, läst levande ur Admins bordsmanifest (dealer-studio-service.mjs
 * bankTableStandard) som {status, …} eller null när banken inte har någon standard. Utan den prövas inget (prov och tester).
 */
export function createSnabbApi({ jobs, files, dealerIds = async () => [], base = '/admin-app/api/jobs', newId = randomUUID, riktigOppen = SNABB_RIKTIG_OPPEN, standardPlacement = null } = {}) {
  const withFiles = job => ({ ...job, files: { journal: `${base}/${job.id}/files/journal.json`, package: `${base}/${job.id}/files/PAKET.md`, artifacts: `${base}/${job.id}/files/artifacts/` } });
  /**
   * Kedjans vy. rows (kedjans snabb-jobb) och omgorJob (den senaste omgörningen) kan ges av den som redan har dem, och
   * filmbank av den som redan läst planen (omgorKlippen), så att varken kön eller planens fil läses två gånger.
   */
  async function view(kedja, { rows: given = null, omgorJob = null, planInfo: known } = {}) {
    const rows = given ?? await jobs.listChain(SNABB_KIND, kedja);
    const chain = snabbChainView(rows.map(withFiles), kedja);
    if (!chain) fail('snabb_not_found', 404);
    if (chain.prov) return chain;
    // Den senaste omgörningen: jobbet som kedjans senaste klippkarta väntar på (snabbOmgorJobs), när det är en omgörning
    // av kedjans dealer. Facken som sidan kan göra om följer med, så att sidan aldrig väljer något som kontraktet nekar.
    const latest = rows.filter(row => row.payload?.steg === 'klippkarta').sort((a, b) => Number(a.payload.nr) - Number(b.payload.nr)).at(-1);
    const efter = latest?.payload?.efter;
    let omgor = null;
    if (isStudioJobId(efter ?? '') && !rows.some(row => row.id === efter)) {
      const job = omgorJob?.id === efter ? omgorJob : await jobs.get(efter);
      if (job?.kind === OMGOR_KIND && job.payload?.steg === 'omgor' && job.payload?.namn === chain.namn && Array.isArray(job.payload.klipp)) {
        omgor = { id: job.id, status: job.status, lastError: job.lastError ?? null, startedAt: job.startedAt ?? null, finishedAt: job.finishedAt ?? null,
          klipp: job.payload.klipp.map(klipp => ({ klipp, rubrik: omgorRubrik(klipp, job.payload.filmbank ?? 'paow') })), files: withFiles(job).files };
      }
    }
    // Facken med rubrikerna för kedjans filmbank (blockens innehåll skiljer mellan PAOW och Standard 2), i varje läge.
    // Utan läsbar plan (planen inte klar, eller lagret svarar inte) är banken okänd: inga fack, och omgor svarar 503.
    const { filmbank, kandidater } = known !== undefined ? known : await kedjansPlanInfo(chain);
    // Klippnivån: planens, eller nästa nivå när dealern (jobbmotorns tillstånd) har allt som den nivån har.
    const fyll = await fyllLage(chain, rows);
    return { ...chain, omfattning: fyll.till && !fyll.saknas.length ? fyll.till : chain.omfattning, omgor, filmbank, omgorKandidater: kandidater,
      omgorFack: filmbank ? omgorFack(filmbank) : [], omgorGrupper: OMGOR_GRUPPER, pafyllning: pafyllning(chain, fyll, { filmbank, kandidater }),
      talkroppSaknas: fyll.saknas.includes('talkropp') };
  }
  /**
   * Dealerns läge mot nästa klippnivå (clip-tiers.mjs) för en kedja vars plan har en lägre nivå: vad dealern saknar av den
   * nivåns klipp enligt jobbmotorns tillstånd, som steget klippkarta skriver efter dealersteget och varje omgörning
   * (artifacts/pafyllning.json, dealer.mjs pafyllningLage). Admin läser bara den senaste lyckade klippkartans fil. Utan
   * den (ingen klippkarta än, eller en från före nivåerna) saknas allt. Svarar {till, saknas}; till är null för den högsta nivån.
   */
  async function fyllLage(chain, rows) {
    const till = nextClipTier(chain.omfattning);
    if (!till || !OMGOR_PAFYLLNING[till]) return { till: null, saknas: [] };
    const full = OMGOR_PAFYLLNING[till];
    const latest = rows.filter(row => row.payload?.steg === 'klippkarta' && row.status === 'succeeded').sort((a, b) => Number(a.payload.nr) - Number(b.payload.nr)).at(-1);
    const value = latest ? await pafyllningFil(latest.id) : null;
    const saknas = value?.schema === SNABB_PAFYLLNING_SCHEMA && value.till === till && Array.isArray(value.saknas) ? full.filter(k => value.saknas.includes(k)) : [...full];
    return { till, saknas };
  }
  /** Klippkartans fil (ett lyckat jobb ändras aldrig): läst en gång per jobb och sparad, så att vyns poll inte läser om den. */
  const pafyllningCache = new Map();
  async function pafyllningFil(id) {
    if (pafyllningCache.has(id)) return pafyllningCache.get(id);
    let value = null;
    try {
      const found = await files.get(studioJobBlobKey(id, SNABB_PAFYLLNING_FILE));
      const bytes = found ? await streamBytes(found.stream, 64 * 1024) : null;
      value = bytes ? JSON.parse(bytes.toString('utf8')) : null;
    } catch { return null; }
    if (pafyllningCache.size >= 500) pafyllningCache.delete(pafyllningCache.keys().next().value);
    pafyllningCache.set(id, value);
    return value;
  }
  /**
   * Påfyllningen för kedjans vy: omgörningens klipp (niva:<nivå>, ensamt), de klipp som saknas och kostnaden enligt
   * prislistan för just dem; null när inget saknas, för den högsta nivån och när planen (banken) inte går att läsa. kan är
   * sant för en klar riktig kedja, så att omgörningen går att köa.
   */
  function pafyllning(chain, fyll, { filmbank, kandidater }) {
    if (!filmbank || !fyll.till || !fyll.saknas.length) return null;
    const klipp = [`niva:${fyll.till}`];
    return { till: fyll.till, klipp, delar: fyll.saknas.map(k => ({ klipp: k, rubrik: omgorRubrik(k, filmbank) })),
      kostnad: omgorKostnad(klipp, { filmbank, kandidater, delar: fyll.saknas }), kan: chain.lage === 'klar' && !chain.prov };
  }
  /**
   * Kedjans filmbank ur planens fil (snabb-plan.json filmbank; en plan från före Standard 2 saknar fältet och är PAOW) och
   * kandidaterna för grundloopen och tal-kroppen (snabb-plan.json kandidater.beteende), eller {filmbank: null} när planen inte
   * går att läsa. Gissar aldrig PAOW för en plan som inte lästes: då vore en Standard 2-kedjas pris, fack och omgörning fel bank.
   */
  async function kedjansPlanInfo(chain) {
    if (chain.steg[0].job?.status !== 'succeeded') return { filmbank: null, kandidater: null };
    let value = null;
    try { value = await plan(chain); } catch { return { filmbank: null, kandidater: null }; }
    const kandidater = Number.isInteger(value.kandidater?.beteende) ? value.kandidater.beteende : null;
    return { filmbank: omgorFilmbank(value.filmbank ?? 'paow'), kandidater };
  }
  async function plan(chain) {
    const id = chain.steg[0].job?.id;
    const found = id ? await files.get(studioJobBlobKey(id, SNABB_PLAN_FILE)) : null;
    const bytes = found ? await streamBytes(found.stream, 256 * 1024) : null;
    let value = null;
    try { value = bytes ? readSnabbPlan(JSON.parse(bytes.toString('utf8'))) : null; } catch { value = null; }
    if (!value) fail('snabb_plan_saknas', 503);
    return value;
  }

  async function create(request, actor) {
    const body = await readStudioDocumentJson(request);
    const etikett = plainText(body.etikett, 80), beskrivning = body.beskrivning === undefined || body.beskrivning === '' ? null : plainText(body.beskrivning, 2000);
    if (!etikett || (body.beskrivning && !beskrivning) || typeof body.prov !== 'boolean' || (!beskrivning && !body.foto)
      || Object.keys(body).some(key => !['etikett', 'beskrivning', 'foto', 'prov', 'omfattning'].includes(key))) fail('snabb_ogiltig', 400);
    // Klippnivån: grund eller utokad (utan fältet gör planen utokad, som före nivåerna).
    const omfattning = body.omfattning === undefined ? null : omgorOmfattning(body.omfattning);
    if (body.omfattning !== undefined && !omfattning) fail('snabb_omfattning_ogiltig', 400);
    if (!body.prov && !riktigOppen) fail('snabb_riktig_stangd', 422);
    let foto;
    if (body.foto !== undefined) {
      const { jobb, sha256: expected, size, typ } = body.foto ?? {};
      if (!isStudioJobId(jobb) || !Object.hasOwn(SNABB_FOTO_TYPES, typ) || !/^[a-f0-9]{64}$/.test(expected ?? '') || !Number.isSafeInteger(size)) fail('snabb_ogiltig', 400);
      // Fotot ska finnas i den mapp som uppladdningen gav, med exakt de bytes som sidan fick svar om.
      const stored = await files.get(studioJobBlobKey(jobb, `artifacts/foto.${typ}`));
      const bytes = stored ? await streamBytes(stored.stream, SNABB_FOTO_LIMIT) : null;
      if (!bytes || bytes.length !== size || sha256(bytes) !== expected) fail('snabb_foto_saknas', 422);
      foto = { jobb, sha256: expected, size, typ };
    }
    // Planjobbets id är kedjans id; med foto är det mappen som fotot redan ligger i.
    const kedja = foto?.jobb ?? newId();
    // Dealer-id:t är också kedjans mapp i jobbtjänsten: det reserveras i samma transaktion som planen köas, och ett
    // namn som någon tog under tiden ger nästa lediga.
    const taken = [...await dealerIds(), ...await jobs.recentNames(NAME_KINDS)];
    for (let attempt = 0; ; attempt += 1) {
      const namn = snabbDealerId(etikett, taken, { prefix: body.prov ? 'prov-' : '', accept: isNewDealerId });
      const job = validateStudioJobRequest({ kind: SNABB_KIND, payload: snabbPlanPayload({ kedja, namn, etikett, prov: body.prov, beskrivning, foto, omfattning }) });
      try { await jobs.enqueueMany([{ id: kedja, request: job }], { actor, uniqueName: { namn, kinds: NAME_KINDS } }); break; }
      catch (error) { if (error?.code !== 'studio_job_name_taken' || attempt >= 4) throw error; taken.push(namn); }
    }
    return json({ kedja: await view(kedja) }, 201);
  }

  async function proceed(kedja, actor, body = {}) {
    // Bara omfattning läses; andra fält ignoreras som förut (befintliga skript skickar ibland mer).
    const begard = body !== null && typeof body === 'object' && !Array.isArray(body) ? body.omfattning : undefined;
    const niva = begard === undefined ? null : omgorOmfattning(begard);
    if (begard !== undefined && !niva) fail('snabb_omfattning_ogiltig', 400);
    const chain = await view(kedja);
    if (['kontroll', 'pagar'].includes(chain.lage)) fail('snabb_pagar', 409);
    if (chain.lage === 'klar') fail('snabb_klar', 409);
    // En annan omfattning görs om i planen (gratis) och går bara innan något betalt steg har köats: sidan visar den nya
    // planen och kostnaden, och Skapa dealern köar sedan de betalda stegen med den.
    const byt = Boolean(niva) && niva !== chain.omfattning;
    if (byt && chain.steg.slice(1).some(row => row.job)) fail('snabb_omfattning_last', 409);
    let tak = 0, planIgen = byt;
    if (chain.steg[0].status === 'klart' && !byt) {
      // En riktig kedja startar bara när riktiga körningar är öppna och inget saknas i drift. Taket är SNABB_TAK_MINST,
      // eller planens högsta kostnad när den är större; sidan visar båda före Skapa dealern, och workern räknar det
      // som faktiskt betalats mot taket.
      if (!chain.prov && !riktigOppen) fail('snabb_riktig_stangd', 422);
      // Kedjans dealer-id får inte ha tagits av en annan dealer sedan kedjan startade: då köas inget betalt alls.
      // Kedjans egen dealer (claimed eller created) får fortsätta; importen slutför claimed → created.
      if (!chain.prov && (await dealerIds()).includes(chain.namn) && !await snabbDealerBinding({ files, kedja, dealerId: chain.namn }).ours()) fail('snabb_dealer_upptagen', 409);
      const value = await plan(chain);
      // Saknades något när planen gjordes görs kontrollen om (gratis) i stället för att kedjan fastnar: sidan visar
      // den nya planen, och Skapa dealern går när inget längre saknas.
      if (!chain.prov && value.saknas.length && chain.lage === 'redo') planIgen = true;
      // Dealern ska gå att sätta vid standardbordet: bordets manifest (hos vilken dealer som helst) måste ha en placering för
      // kedjans filmbank. Prövas levande innan något betalt köas; saknas den köas inget.
      if (!chain.prov && !planIgen && typeof standardPlacement === 'function') {
        const bank = SNABB_BANK_PROFIL[value.filmbank ?? 'paow'];
        if (!bank) fail('snabb_plan_saknas', 503);
        const standard = await standardPlacement(bank);
        if (standard && standard.status !== 'ready') fail('snabb_bord_utan_placering', 422);
      }
      tak = chain.prov ? 0 : Math.max(SNABB_TAK_MINST, value.kostnad.hogst);
    }
    let entries;
    try { entries = snabbContinuation(await jobs.listChain(SNABB_KIND, kedja), kedja, { tak, planIgen, ...(byt ? { omfattning: niva } : {}) }); }
    catch (error) { if (['snabb_pagar', 'snabb_klar', 'snabb_not_found'].includes(error?.code)) fail(error.code, error.code === 'snabb_not_found' ? 404 : 409); throw error; }
    if (entries.some(row => row.payload.nr > 40)) fail('snabb_for_manga_forsok', 409);
    await jobs.enqueueMany(entries.map(({ id, payload }) => ({ id, request: validateStudioJobRequest({ kind: SNABB_KIND, payload }) })), { actor });
    return json({ kedja: await view(kedja) }, 202);
  }

  // POST /snabb/<kedja>/omgjorda: de omgjorda klippen (steget omgor) in i Admin som utkast. Bara kedjans egen dealer.
  async function omgjorda(kedja, actor) {
    const chain = await view(kedja);
    if (chain.prov) fail('snabb_prov', 409);
    if (chain.lage !== 'klar') fail(['kontroll', 'pagar'].includes(chain.lage) ? 'snabb_pagar' : 'snabb_inte_klar', 409);
    if (!await snabbDealerBinding({ files, kedja, dealerId: chain.namn }).owned()) fail('snabb_dealer_upptagen', 409);
    const entries = snabbOmgjordaJobs(await jobs.listChain(SNABB_KIND, kedja), kedja);
    if (entries.some(row => row.payload.nr > 40)) fail('snabb_for_manga_forsok', 409);
    await jobs.enqueueMany(entries.map(({ id, payload }) => ({ id, request: validateStudioJobRequest({ kind: SNABB_KIND, payload }) })), { actor });
    return json({ kedja: await view(kedja) }, 202);
  }

  // POST /snabb/<kedja>/omgor {klipp, send}: utan send (förval) bara kostnaden enligt prislistan, inget köas; med send köas
  // omgörningen och därefter klippkarta och import. Bara en klar riktig kedja och kedjans egen dealer.
  async function omgorKlippen(kedja, body, actor) {
    // Formen först (utan kedjan); blockens innehåll prövas mot kedjans filmbank nedan.
    const form = Array.isArray(body?.klipp) && body.klipp.length >= 1 && body.klipp.length <= OMGOR_MAX && new Set(body.klipp).size === body.klipp.length
      && body.klipp.every(k => typeof k === 'string' && OMGOR_KLIPP.test(k));
    if (!form || (body.send !== undefined && typeof body.send !== 'boolean') || Object.keys(body).some(key => !['klipp', 'send'].includes(key))) fail('snabb_omgor_ogiltig', 400);
    const rows = await jobs.listChain(SNABB_KIND, kedja), chain = await view(kedja, { rows });
    if (chain.prov) fail('snabb_prov', 409);
    if (chain.lage !== 'klar') fail(['kontroll', 'pagar'].includes(chain.lage) ? 'snabb_pagar' : 'snabb_inte_klar', 409);
    if (!await snabbDealerBinding({ files, kedja, dealerId: chain.namn }).owned()) fail('snabb_dealer_upptagen', 409);
    // Kedjans bank ur planen: går den inte att läsa nekas omgörningen (aldrig PAOW som gissning för en Standard 2-kedja).
    const filmbank = chain.filmbank;
    if (!filmbank) fail('snabb_plan_saknas', 503);
    const klipp = omgorKlipp(body.klipp, { filmbank });
    if (!klipp) fail('snabb_omgor_ogiltig', 400);
    // Kedjans kandidater (som jobbmotorns omgor) och, för en påfyllning, bara det som kedjan fortfarande saknar.
    const kandidater = chain.omgorKandidater ?? undefined;
    // En påfyllning bara till den nivå som kedjans vy erbjuder, och bara när något saknas (annars vore priset 0 medan
    // jobbmotorn gör det den själv hittar).
    const niva = klipp.map(omgorNiva).find(Boolean);
    if (niva && (chain.pafyllning?.till !== niva || !chain.pafyllning.delar.length)) fail('snabb_pafyllning_ingen', 409);
    const kostnad = omgorKostnad(klipp, { filmbank, kandidater, delar: niva ? chain.pafyllning.delar.map(row => row.klipp) : null });
    if (niva && !(kostnad.hogst > 0)) fail('snabb_pafyllning_ingen', 409);
    if (body.send !== true) return json({ klipp, kostnad });
    const entries = snabbOmgorJobs(rows, kedja, klipp, { filmbank });
    if (entries.some(row => row.kind === SNABB_KIND && row.payload.nr > 40)) fail('snabb_for_manga_forsok', 409);
    const queued = await jobs.enqueueMany(entries.map(({ id, kind, payload }) => ({ id, request: validateStudioJobRequest({ kind, payload }) })), { actor });
    // Svaret ur det som redan är läst och det som just köades: ingen ny läsning av kön eller planen.
    const after = [...rows, ...queued.filter(job => job.kind === SNABB_KIND)];
    return json({ kedja: await view(kedja, { rows: after, omgorJob: queued.find(job => job.kind === OMGOR_KIND) ?? null, planInfo: { filmbank, kandidater: chain.omgorKandidater ?? null } }), klipp, kostnad }, 202);
  }

  // POST /snabb/<kedja>/tal: talkedjans jobb (dealerns bakade talklipp) för en klar riktig kedja och kedjans egen dealer.
  // Jobbet väntar i kön tills talköraren på en dator med GPU hämtar det; inget betalt görs här.
  async function tal(kedja, actor, body) {
    if (body === null || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['sprak', 'rost', 'repliker'].includes(key))) fail('snabb_tal_ogiltig', 400);
    const chain = await view(kedja);
    if (chain.prov) fail('snabb_prov', 409);
    if (chain.lage !== 'klar') fail(['kontroll', 'pagar'].includes(chain.lage) ? 'snabb_pagar' : 'snabb_inte_klar', 409);
    if (!await snabbDealerBinding({ files, kedja, dealerId: chain.namn }).owned()) fail('snabb_dealer_upptagen', 409);
    let entry, request;
    try {
      // En Grund-dealer har ingen tal-kropp förrän den fyllts på (kedjans vy räknar det ur omgörningarna).
      const talkroppSaknas = chain.talkroppSaknas === true;
      entry = snabbTalJob(await jobs.listChain(SNABB_KIND, kedja), kedja, { sprak: body.sprak ?? ['sv'], rost: body.rost, repliker: body.repliker, tal: await jobs.listChain(TAL_KIND, kedja), talkroppSaknas });
      request = validateStudioJobRequest({ kind: TAL_KIND, payload: entry.payload });
    } catch (error) {
      if (['snabb_tal_pagar', 'snabb_inte_klar', 'snabb_prov', 'snabb_tal_utan_talkropp'].includes(error?.code)) fail(error.code, 409);
      if (error?.code === 'studio_job_invalid') fail('snabb_tal_ogiltig', 400);
      throw error;
    }
    const [job] = await jobs.enqueueMany([{ id: entry.id, request }], { actor });
    return json({ tal: { ...job, files: { journal: `${base}/${job.id}/files/journal.json`, package: `${base}/${job.id}/files/PAKET.md`, artifacts: `${base}/${job.id}/files/artifacts/` } } }, 202);
  }

  async function cancel(kedja, actor) {
    const own = await jobs.listChain(SNABB_KIND, kedja);
    if (!own.length) fail('snabb_not_found', 404);
    for (const job of own.filter(row => !isStudioJobTerminal(row.status))) {
      try { await jobs.requestCancel(job.id, { actor }); }
      catch (error) { if (error?.code !== 'studio_job_finished') throw error; }
    }
    return json({ kedja: await view(kedja) }, 202);
  }

  return Object.freeze({
    /** parts är sökvägen efter /snabb; read är GET/HEAD; actor är den inloggade (kontrollerad av studio-jobs-api.mjs). */
    async handle({ request, parts, read, actor }) {
      if (parts.length === 0) {
        if (read) {
          const ids = await jobs.listChainIds(SNABB_KIND, 8);
          const kedjor = [];
          for (const id of ids) { const chain = snabbChainView((await jobs.listChain(SNABB_KIND, id)).map(withFiles), id); if (chain) kedjor.push(chain); }
          return json({ kedjor, riktigOppen, takMinst: SNABB_TAK_MINST });
        }
        return create(request, actor);
      }
      if (!read && parts.length === 1 && parts[0] === 'foto') {
        const { bytes, typ } = await readImage(request);
        const jobb = newId();
        await files.put(studioJobBlobKey(jobb, `artifacts/foto.${typ}`), bytes, { contentType: SNABB_FOTO_TYPES[typ] });
        return json({ foto: { jobb, sha256: sha256(bytes), size: bytes.length, typ } }, 201);
      }
      const kedja = parts[0];
      if (!isStudioJobId(kedja)) fail('snabb_not_found', 404);
      if (read && parts.length === 1) return json({ kedja: await view(kedja) });
      if (!read && parts.length === 2 && parts[1] === 'fortsatt') return proceed(kedja, actor, await readStudioDocumentJson(request));
      if (!read && parts.length === 2 && parts[1] === 'cancel') return cancel(kedja, actor);
      if (!read && parts.length === 2 && parts[1] === 'omgjorda') { await readStudioDocumentJson(request); return omgjorda(kedja, actor); }
      if (!read && parts.length === 2 && parts[1] === 'omgor') return omgorKlippen(kedja, await readStudioDocumentJson(request), actor);
      if (!read && parts.length === 2 && parts[1] === 'tal') return tal(kedja, actor, await readStudioDocumentJson(request));
      fail('snabb_not_found', 404);
      return null;
    },
  });
}
