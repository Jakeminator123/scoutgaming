// Jobbtypen snabb: ett steg i ett snabbjobb (/studio/snabb), en dealer ur ett foto och/eller en beskrivning.
// Studio köar kedjan (packages/studio-registry/server/snabb-chain.mjs) och kön kör stegen i ordning
// (lib/queue.mjs: ett jobb hämtas först när jobbet i `efter` har lyckats). Stegen kör snabblägets bibliotek
// genom samma stegprocess och förutsättningar som jobbtypen snabblage (createStepRunner i kinds/snabblage.mjs):
//
//   plan        gratis: hämtar fotot ur planjobbets mapp, kör bibliotekets plan och skriver snabb-plan.json med
//               kedjans kostnad (porträtt och dealer), ungefärlig tid och det som saknas i drift för en riktig körning
//   portratt    fotot som identitetsbild, eller ett porträtt ur beskrivningen (betalt utan foto)
//   dealer      Dealer Factory, standardvilan, varianter, gest och till/från bord (betalt); bara status klar räknas som
//               lyckat (till/från bord är frivilliga och stoppar aldrig steget)
//   klippkarta  klippkartan utan scenens material, klippens passning mot grundloopen (passning.json, samma mätning som
//               Admins Mät passning), lobbybild och lobbyloop ur grundloopen (lobbymedia.json, spelmotorns härledning)
//               och leveransen till jobbets mapp (JSON, lobbyfilerna och klippen som <sha256>.mp4)
//   import      dealern i Admin: workern anropar Admins importväg (POST /admin-app/api/jobs/<id>/import, Bearer
//               STUDIO_WORKER_ADMIN_TOKEN) tills den svarar done; Admin-servern gör importen med sina egna funktioner
//
// Provläget (payload.prov) kör samma kedja utan att något betalt skickas: planen på riktigt, porträttet och dealern
// som bibliotekets obetalda steg (med foto läses filmbanken då också), och klippkartan som ett gratis ersättningssteg.
// Ett betalt steg nekas när planens högsta kostnad för kedjans betalda steg är större än payload.tak (kedjans
// godkända tak). Betalt skickas aldrig om: biblioteket skickar bara från status planned, och jobbet har ett försök.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { studioJobBlobKey } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { SNABB_BETALDA, SNABB_PAFYLLNING_FILE, SNABB_PAFYLLNING_SCHEMA, SNABB_PLAN_SCHEMA } from '../../../packages/studio-registry/server/snabb-chain.mjs';
import { REQUIREMENTS, REQUIREMENT_TEXT, STANDARD_FILMBANK, createStepRunner, failure } from './snabblage.mjs';
import { SNABB_LOBBY_JSON, SNABB_LOBBY_SCHEMA, SNABB_PASSNING_JSON, planSnabbImport, snabbImportPreflight, snabbLobbyArtifact } from '../../../apps/admin/lib/dealers/snabb-import-plan.mjs';
import { deriveLobbyMediaFiles } from '../../../packages/presentation/server/lobby-media-derivation.mjs';
import { matPassning } from '../pipelines/snabblage/lib/passning.mjs';
import { snabbStepState, stepReservation } from './snabb-cap.mjs';
import { CLIP_TIER_DEFAULT } from '../../../packages/presentation/contracts/clip-tiers.mjs';

/**
 * Scenens beskrivningar som biblioteket kräver i planen men som dealerkedjan aldrig kör (bakgrund, bord och stol
 * tas i ett senare steg, Jakob 2026-11-06). Värdena är jakob-3:s, som planen redan är prövad med.
 */
export const SNABB_SCEN_FORVAL = Object.freeze({ rum: 'ljus nordisk sommarstuga med ribbvägg i ljus ek, två fönster mot granskog och sjö, linnegardiner och ett olivträd',
  bord: 'ask och salvia, bricka', stol: 'rostfärgad ull' });
/** Klädseln när beskrivningen inte nämner något plagg (Dealer Factory klär dealern efter den). */
export const SNABB_KLADSEL = 'vit skjorta och svart väst';
const PLAGG = /skjorta|blus|kavaj|blazer|väst|tröja|klänning|kostym|t-shirt|pikétröja/i;
/** Vad varje steg kräver i en riktig körning (bibliotekets krav; klippkartan som paketets utan material). */
export const SNABB_REQUIREMENTS = Object.freeze({ portratt: [...REQUIREMENTS.portratt], dealer: [...REQUIREMENTS.dealer], klippkarta: ['ffprobe', 'repo', 'skript'] });
/** Ungefärlig tid i minuter som sidan visar (dealern: fem aleph2-block, tolv wan3-klipp och efterarbetet). */
export const SNABB_TID = Object.freeze({ riktig: { min: 40, max: 75 }, prov: { min: 1, max: 5 } });
const LABEL = Object.freeze({ plan: 'Plan och kostnad', portratt: 'Porträtt', dealer: 'Dealerns klipp', klippkarta: 'Klippkarta och leverans' });
const TEXT = Object.freeze({ runway: 'Runway-nyckeln (RUNWAY_API_KEY) i jobbtjänsten', bank: `filmbanken croupier/bank/${STANDARD_FILMBANK}/ (Standard 2)`,
  admin: 'Importen till Admin: STUDIO_WORKER_ADMIN_TOKEN och CROUPIER_PUBLIC_ORIGIN i jobbtjänsten (nyckeln också i Admin)' });
/** Importvägen i Admin för ett jobb (apps/admin/lib/snabb-import-route.mjs) på Admins montering /admin-app sedan 2026-11-07. */
export const snabbImportUrl = (origin, jobId) => `${origin}/admin-app/api/jobs/${jobId}/import`;
/**
 * Samma väg på Admins gamla API-adress. vercel.json skriver om /studio/api/<rest> till Admin (ingen omdirigering),
 * och före Vercel-deployen av adressbytet var den Admins egen basväg: den svarar alltså både före och efter.
 * Workern byter hit bara när stegets första svar är en 404 utan JSON (webbens catch-all: Vercel har ännu inte
 * /admin-app). Admins importväg svarar alltid JSON, så en 404 från den är ett fel och byter aldrig adress.
 */
export const snabbLegacyImportUrl = (origin, jobId) => `${origin}/studio/api/jobs/${jobId}/import`;
const IMPORT_TEXT = Object.freeze({ dealer: 'Dealern skapas', clips: 'Klippen läggs in', timing: 'Speltiden mäts', bindings: 'Facken, landningarna och vilan ställs in',
  fit: 'Den uppmätta passningen sparas', lobby: 'Lobbymedia sparas', klar: 'Klart' });
/** Ett anrop till Admins import får som mest så här lång tid (Admin arbetar 45 s per anrop). */
const IMPORT_CALL_MS = 150_000, IMPORT_CALLS = 400, IMPORT_RETRIES = 5;
const STOPP = Object.freeze({
  stoppad: 'Dealersteget stannade',
  delvis: 'Några klipp blev inte klara. Försök igen hämtar det som väntar; det som redan är klart betalas inte igen.',
  planerad: 'Inget skickades',
});

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
async function writeAtomic(path, bytes) {
  const temporary = `${path}.${process.pid}.tmp`;
  try { await writeFile(temporary, bytes); await rename(temporary, path); } finally { await rm(temporary, { force: true }); }
}
async function streamBytes(stream, limit) {
  const chunks = []; let size = 0;
  for await (const chunk of stream) { size += chunk.byteLength; if (size > limit) return null; chunks.push(Buffer.from(chunk)); }
  return Buffer.concat(chunks);
}

/**
 * jobBlob läser fotot ur planjobbets mapp (studio-job-blob.mjs med lagrets token, createWorkerKinds i kinds/index.mjs);
 * övriga val går till createStepRunner (roots, tools, checks, bank, prepare, script, killAfterMs).
 */
/**
 * Det som faktiskt har betalats i kedjan: BETALT-raderna i kedjans journaler (även misslyckade och avbrutna jobb, alla
 * försök). Kopplingen till biblioteksjobbet är radens eget fält job, aldrig anteckningens text. En rad utan läsbart
 * belopp (osäkert utfall, saknat eller negativt värde) räknas aldrig som 0: med det jobbets högsta pris enligt planen
 * (jobPrice(job)), och med hela stegets pris (stepPrice(steg), det dyraste för ett okänt steg) när jobbet inte går att
 * identifiera i planen. Utfall som bevisligen inte kostat (inte skickat, avvisat med 4xx) skrivs med 0 av biblioteket.
 * Svarar med {credits, jobs}, där jobs är biblioteksjobben vars kostnad står i en journal (credits > 0 eller okänt
 * belopp); en rad med 0 (inte skickat, avvisat) räknas inte, så jobbet reserveras när det kan skickas igen.
 */
export function paidInJournals(journals, { jobPrice, stepPrice }) {
  if (typeof jobPrice !== 'function' || typeof stepPrice !== 'function') throw new TypeError('paidInJournals kräver jobbens och stegens pris');
  let credits = 0;
  const jobs = new Set();
  for (const journal of journals) for (const entry of journal?.entries ?? []) {
    if (entry?.type !== 'BETALT') continue;
    const job = typeof entry.job === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(entry.job) ? entry.job : null;
    const known = Number.isFinite(entry.credits) && entry.credits >= 0;
    const price = job === null ? null : jobPrice(job);
    credits += known ? entry.credits : Number.isFinite(price) && price > 0 ? price : stepPrice(entry.step);
    if (job && (!known || entry.credits > 0)) jobs.add(job);
  }
  return { credits: Math.round(credits * 1000) / 1000, jobs };
}

/**
 * Kedjans kostnad per klippnivå ur bibliotekets plan (planera.mjs nivaer: dealersteget per nivå): porträttet och de andra
 * betalda stegen som i planen, dealersteget som nivåns. Sidan visar dem i valet Omfattning; en plan utan nivaer ger null.
 */
export function snabbNivaer(library, steg) {
  if (!library?.nivaer) return null;
  return Object.fromEntries(Object.entries(library.nivaer).map(([niva, row]) => {
    const pris = key => steg.reduce((sum, item) => sum + (item.steg === 'dealer' ? Number(row.dealer?.[key === 'hogst' ? 'ovre' : 'forvantat'] ?? 0) : item[key]), 0);
    return [niva, { rubrik: row.rubrik, fack: row.fack, hogst: pris('hogst'), forvantat: pris('forvantat') }];
  }));
}

export function createSnabbKind({ jobBlob = null, chainJobs = null, stepState = snabbStepState, pauseMs = 400, fetchImpl = (...args) => fetch(...args), retryMs = 10_000, dropRetryMs = 120_000,
  passning = matPassning, lobbymedia = deriveLobbyMediaFiles, ...options } = {}) {
  const runner = createStepRunner(options);
  const paths = namn => {
    const dealer = join(runner.roots.nyDealer, namn), s = join(dealer, 'snabblage');
    return { dealer, s, plan: join(s, 'plan.json'), planMd: join(s, 'plan.md'), portratt: join(s, '01-portratt'), snabb: join(dealer, 'snabb') };
  };
  const pause = signal => wait(pauseMs, undefined, { signal });

  async function readPlan(namn) {
    try { return JSON.parse(await readFile(paths(namn).plan, 'utf8')); }
    catch { throw failure('snabb_plan_saknas', 'planen för dealern finns inte i jobbtjänsten; gör om från början'); }
  }
  // Kostnaden per betalt steg, och dealerstegets delar (raden Till och från bord är frivillig men räknas fullt i taket).
  const DELAR = Object.freeze([['tillbord', 'Till och från bord', /^dealer-(?:tillbord|franbord|helfigur)-/]]);
  const chainCost = plan => SNABB_BETALDA.map(steg => {
    const row = plan.steg?.find(item => item.id === steg);
    const delar = DELAR.map(([del, rubrik, id]) => {
      const jobb = (row?.jobb ?? []).filter(job => id.test(job.id));
      return { del, rubrik, jobb: jobb.length, hogst: jobb.reduce((sum, job) => sum + Number(job.ovre ?? 0), 0), forvantat: jobb.reduce((sum, job) => sum + Number(job.forvantat ?? 0), 0) };
    }).filter(del => del.jobb);
    return { steg, hogst: Number(row?.ovre ?? 0), forvantat: Number(row?.forvantat ?? 0), ...(delar.length ? { delar } : {}) };
  });
  // Kostnadstaket (payload.tak) är kedjans godkända tak, satt av Admin-servern. Före varje betalt steg
  // räknas det som faktiskt har dragits i hela kedjan (BETALT i kedjans journaler, alla försök, osäkra utfall med
  // planens pris) plus det steget högst kan kosta till: planens pris för stegets biblioteksjobb som ännu inte kostat
  // något. Blir summan större än taket nekas steget innan något anrop görs. Kan journalerna inte läsas startar inget.
  async function readJournal(id) {
    const file = await jobBlob.get(studioJobBlobKey(id, 'journal.json'));
    if (!file) return null;
    const bytes = await streamBytes(file.stream, 4 * 1024 * 1024);
    if (!bytes) throw failure('snabb_kostnadstak', 'en journal i kedjan är för stor för att räknas; inget betalt startas');
    try { return JSON.parse(bytes.toString('utf8')); } catch { throw failure('snabb_kostnadstak', 'en journal i kedjan går inte att läsa; inget betalt startas'); }
  }
  async function capCheck(payload, journal, jobId, steg) {
    if (typeof chainJobs !== 'function' || typeof jobBlob?.get !== 'function') throw failure('snabb_kostnadstak', 'jobbtjänsten kan inte läsa kedjans journaler; inget betalt startas');
    const plan = await readPlan(payload.namn);
    // Jobbets och stegets högsta pris enligt planen; ett okänt steg räknas med det dyraste.
    const jobPrices = new Map((plan.steg ?? []).flatMap(row => (row.jobb ?? []).map(job => [job.id, Number(job.ovre ?? 0)])));
    const stepPrices = new Map((plan.steg ?? []).map(row => [row.id, (row.jobb ?? []).reduce((sum, job) => sum + Number(job.ovre ?? 0), 0)]));
    const dearest = Math.max(0, ...stepPrices.values());
    let journals;
    try { journals = await Promise.all((await chainJobs(payload.kedja)).filter(row => row.id !== jobId).map(row => readJournal(row.id))); }
    catch (error) { if (error?.code === 'snabb_kostnadstak') throw error; throw failure('snabb_kostnadstak', 'kedjans journaler kunde inte läsas; inget betalt startas'); }
    const paid = paidInJournals(journals.filter(Boolean), { jobPrice: job => jobPrices.get(job) ?? null,
      stepPrice: stepName => (stepPrices.get(stepName) > 0 ? stepPrices.get(stepName) : dearest) });
    // Allt steget kan skicka (och betala) vid nästa körning enligt tillståndet på disk, även block som skickas om
    // (misslyckade eller inaktuella efter en ny referensbild): snabb-cap.mjs. Ett jobb som redan kostat reserveras
    // bara när det kan kosta igen. Till och från bord (frivilliga) räknas för sig: de stoppar aldrig steget.
    const state = stepState({ roots: runner.roots, namn: payload.namn });
    const remaining = stepReservation({ plan, steg, counted: paid.jobs, state });
    // Skrivet så att ett ogiltigt tal (NaN) nekar i stället för att släppa igenom.
    if (!(paid.credits + remaining <= payload.tak)) {
      throw failure('snabb_kostnadstak', `redan betalt ${paid.credits} credits och steget kan kosta högst ${remaining} till; det godkända taket är ${payload.tak}`);
    }
    // Paret körs bara när betalt + resten + paret ryms under taket; annars hoppar biblioteket över det (hoppa: tillbord)
    // och dealern blir klar utan det. Ett ogiltigt tal hoppar över.
    const frivilliga = stepReservation({ plan, steg, counted: paid.jobs, state, frivilliga: true });
    const tillBord = frivilliga === 0 || paid.credits + remaining + frivilliga <= payload.tak;
    await journal.note(`Kostnadstak ${payload.tak} credits: betalt hittills ${paid.credits}, steget kan kosta högst ${remaining} till.${frivilliga === 0 ? ''
      : tillBord ? ` Till och från bord (frivilliga) kan kosta högst ${frivilliga} till och ryms.`
        : ` Till och från bord (frivilliga, högst ${frivilliga}) ryms inte under taket och hoppas över; dealern blir klar utan dem.`}`);
    return { hoppa: tillBord ? [] : ['tillbord'] };
  }
  const outcome = (result, label, { accept = ['klar'] } = {}) => {
    const status = result?.steg?.status ?? 'okänt';
    if (accept.includes(status)) return status;
    const note = result?.steg?.note ? `: ${String(result.steg.note).slice(0, 240)}` : '';
    throw failure('snabb_steg_ej_klart', `${label}: ${STOPP[status] ?? `status ${status}`}${note}`);
  };
  async function upload(journal, name, path, contentType) {
    if (!existsSync(path)) return false;
    await journal.artifact(name, await readFile(path), contentType ? { contentType } : {});
    return true;
  }

  async function plan({ job, journal, signal, workDir, env }) {
    const p = job.payload, where = paths(p.namn);
    let foto = null;
    if (p.foto) {
      foto = await journal.step('foto', 'Hämta fotot', async () => {
        if (typeof jobBlob?.get !== 'function') throw failure('studio_job_storage_unavailable', 'jobbens lager saknas i workern');
        const stored = await jobBlob.get(studioJobBlobKey(p.foto.jobb, `artifacts/foto.${p.foto.typ}`));
        const bytes = stored ? await streamBytes(stored.stream, p.foto.size) : null;
        if (!bytes || bytes.length !== p.foto.size || sha256(bytes) !== p.foto.sha256) throw failure('snabb_foto_saknas', 'fotot finns inte i jobbets mapp eller har ändrats');
        await mkdir(where.snabb, { recursive: true });
        const path = join(where.snabb, `foto.${p.foto.typ}`);
        await writeAtomic(path, bytes);
        return { path, sha256: p.foto.sha256 };
      });
    }
    // Det som en riktig körning kräver, utan att något hämtas: sidan visar listan, och servern startar inte
    // en riktig kedja förrän den är tom.
    // Kedjans bank: den som en tidigare plan för dealern sparade (Kontrollera igen byter aldrig bank), annars standardbanken.
    const filmbank = await runner.planFilmbank(p.namn);
    const saknas = await journal.step('krav', 'Kontrollera vad som behövs', async () => {
      const names = [...SNABB_REQUIREMENTS.portratt, ...SNABB_REQUIREMENTS.dealer, ...SNABB_REQUIREMENTS.klippkarta, 'runway'];
      // En ny plan görs på standardbanken (Standard 2); det är den banken en riktig körning hämtar.
      const lacking = (await runner.missing(names, env, { filmbank })).map(name => TEXT[name] ?? REQUIREMENT_TEXT[name] ?? name);
      return env.STUDIO_WORKER_ADMIN_TOKEN && env.CROUPIER_PUBLIC_ORIGIN ? lacking : [...lacking, TEXT.admin];
    });
    const beskrivning = p.beskrivning ?? null;
    const dealer = beskrivning ? (PLAGG.test(beskrivning) ? beskrivning : `${beskrivning}, ${SNABB_KLADSEL}`) : `${SNABB_KLADSEL}, lugnt leende`;
    // filmbank: kedjans filmbank sparas i bibliotekets indata, så att dealersteget (och Försök igen) alltid använder den.
    // omfattning: kedjans klippnivå (grund eller utokad; utan fältet utokad, som före nivåerna).
    const indata = { ...SNABB_SCEN_FORVAL, dealer, etikett: p.etikett, adminId: p.namn, filmbank, ...(foto ? { foto: foto.path, fotoSha256: foto.sha256 } : {}),
      ...(p.omfattning ? { omfattning: p.omfattning } : {}) };
    const result = await runner.run({ namn: p.namn, steg: 'plan', indata }, { journal, signal, workDir, env, label: LABEL.plan });
    const library = await readPlan(p.namn);
    // Det importen kräver och som går att pröva redan nu (samma kravlista som importen): saknas det blir kedjan inte
    // startbar, och inget betalt körs för en dealer som importen sedan skulle neka.
    for (const text of snabbImportPreflight({ dealer: { id: p.namn, label: p.etikett }, libraryPlan: library })) saknas.push(`Importen: ${text}`);
    const steg = chainCost(library);
    const kostnad = { hogst: steg.reduce((sum, row) => sum + row.hogst, 0), forvantat: steg.reduce((sum, row) => sum + row.forvantat, 0) };
    const value = {
      schema: SNABB_PLAN_SCHEMA, namn: p.namn, etikett: p.etikett, prov: p.prov, foto: Boolean(foto), filmbank: library.indata?.filmbank ?? 'paow',
      kostnad, omfattning: library.omfattning ?? CLIP_TIER_DEFAULT, nivaer: snabbNivaer(library, steg),
      // Kandidaterna för grundloopen och tal-kroppen: Admin räknar en omgörnings pris med dem (snabb-omgor.mjs omgorKostnad).
      kandidater: { beteende: library.indata?.kandidater?.beteende ?? null },
      steg, tid: p.prov ? SNABB_TID.prov : SNABB_TID.riktig, saknas,
      tolkning: { dealer: library.tolkning?.dealer?.en ?? null, kladsel: library.tolkning?.dealer?.klader ?? null },
      varningar: (library.varningar ?? []).filter(text => !/--rum|--stol|Bordsstilen/.test(text)),
    };
    await journal.step('filer', 'Spara planen', async () => {
      await journal.artifact('snabb-plan.json', `${JSON.stringify(value, null, 2)}\n`, { contentType: 'application/json' });
      await upload(journal, 'plan.md', result.files?.['plan.md'] ?? where.planMd, 'text/markdown; charset=utf-8');
    });
    return { summary: `Plan för ${p.etikett}: högst ${value.kostnad.hogst} credits, förväntat ${value.kostnad.forvantat}.${saknas.length ? ` Saknas för en riktig körning: ${saknas.join(', ')}.` : ' Allt som behövs finns.'}${p.prov ? ' Provläge: inget betalt skickas.' : ''}` };
  }

  async function portratt({ job, journal, signal, workDir, env }) {
    const p = job.payload, send = !p.prov;
    if (send) await capCheck(p, journal, job.id, 'portratt');
    await runner.require(runner.requirementsFor('portratt', send), { journal, env });
    const result = await runner.run({ namn: p.namn, steg: 'portratt', send }, { journal, signal, workDir, env, label: LABEL.portratt });
    const status = outcome(result, LABEL.portratt, { accept: send ? ['klar'] : ['klar', 'planerad'] });
    await journal.step('visa', 'Spara porträttet för förhandsvisning', async () => {
      const dir = paths(p.namn).portratt;
      if (!await upload(journal, 'portratt.png', join(dir, 'portratt.png'), 'image/png')) await upload(journal, 'portratt.jpg', join(dir, 'portratt.jpg'), 'image/jpeg');
    });
    return { summary: status === 'klar' ? `Porträttet för ${p.etikett} är klart.` : `Provläge: porträttet för ${p.etikett} är planerat, inget skickat.` };
  }

  async function dealer({ job, journal, signal, workDir, env }) {
    const p = job.payload, send = !p.prov, where = paths(p.namn);
    const hasPortrait = existsSync(join(where.portratt, 'portratt.png')) || existsSync(join(where.portratt, 'portratt.jpg'));
    if (!send && !hasPortrait) {
      // Provläge utan foto: inget porträtt finns, så dealersteget kan inte ens planeras. Ett gratis ersättningssteg.
      for (const [id, label] of [['referens', 'Referensbild (prov)'], ['block', 'Fem block (prov)'], ['vila', 'Vila, varianter och gest (prov)']]) {
        await journal.step(id, label, () => pause(signal));
      }
      await journal.note('Provläge utan foto: porträttet skapas bara i en riktig körning, så dealerns klipp planeras inte här.');
      return { summary: `Provläge: dealerns klipp för ${p.etikett} hoppades över (inget foto).` };
    }
    const cap = send ? await capCheck(p, journal, job.id, 'dealer') : null;
    // Filmbanken hämtas i krav (första gången läses den ur Blob); ett fel där blir en läsbar mening på sidan.
    // Kedjans egen filmbank (planens indata): en kedja från före Standard 2 fortsätter på PAOW.
    const filmbank = await runner.filmbankFor(p.namn);
    await runner.require(runner.requirementsFor('dealer', send), { journal, env, filmbank });
    const result = await runner.run({ namn: p.namn, steg: 'dealer', send, hoppa: cap?.hoppa ?? [] }, { journal, signal, workDir, env, label: LABEL.dealer, filmbank });
    // Klippkontrollen (bakgrunden och glidningen per levererat klipp): en rad per underkänt klipp i journalen, före stoppet,
    // eftersom stegets mening på sidan kortas.
    // Korrigeringen före kontrollen: vilka klipp som flyttades (px) och vilka som nekades (orsak).
    // Referensbildens korrigering (skala och flytt till filmbankens inramning i stället för en ny bild).
    if (result?.steg?.referenskorrigering) await journal.note(`Dealern: ${String(result.steg.referenskorrigering).slice(0, 300)}`);
    const korrigering = Array.isArray(result?.steg?.korrigering) ? result.steg.korrigering : [];
    for (const rad of korrigering.slice(0, 60)) await journal.note(`Klippkontrollen: ${String(rad).slice(0, 300)}`);
    const kontroll = Array.isArray(result?.steg?.klippkontroll) ? result.steg.klippkontroll : [];
    for (const rad of kontroll.slice(0, 60)) await journal.note(`Klippkontrollen underkände ${String(rad).slice(0, 300)}`);
    const status = outcome(result, LABEL.dealer, { accept: send ? ['klar'] : ['planerad', 'delvis', 'klar'] });
    // En beteendevariant som Runway inte gjorde (avvisad två gånger eller misslyckad) utelämnas: en tydlig rad om vad som saknas.
    const utan = Array.isArray(result?.steg?.utan) ? result.steg.utan.map(String) : [];
    if (utan.length) await journal.note(`Dealern är klar utan ${utan.join(' och ')}${result.steg.note ? `: ${String(result.steg.note).slice(0, 240)}` : ''}`);
    const tb = result?.steg?.tillbord;
    if (send) {
      await journal.step('visa', 'Spara referensbild och vila för förhandsvisning', async () => {
        await upload(journal, 'referensbild.png', join(where.dealer, 'generated', 'pose', `${p.namn}_vila.png`), 'image/png');
        await upload(journal, 'vila.mp4', join(where.dealer, 'vila', `${p.namn}_vila_andning_01.mp4`), 'video/mp4');
        await upload(journal, 'till-bord.mp4', join(where.dealer, 'scen', `${p.namn}_scen_enter_01.mp4`), 'video/mp4');
        await upload(journal, 'fran-bord.mp4', join(where.dealer, 'scen', `${p.namn}_scen_exit_01.mp4`), 'video/mp4');
      });
      if (tb?.status === 'overhoppad') await journal.note('Till och från bord hoppades över: kostnadstaket rymmer dem inte efter det som redan betalats och resten av dealersteget. De är frivilliga; dealern är klar utan dem.');
      else if (tb && tb.status !== 'klar') await journal.note(`Till och från bord: ${tb.klara?.length ? `bara ${tb.klara.map(s => (s === 'enter' ? 'till bord' : 'från bord')).join(' och ')}` : 'inget klipp godkändes'}; de är frivilliga och dealern påverkas inte (05-dealer/tillbord/val.json).`);
    }
    return { summary: send ? `Dealerns klipp för ${p.etikett} är klara${utan.length ? ` (utan ${utan.join(' och ')})` : ''}.${tb?.status === 'overhoppad' ? ' Till och från bord hoppades över (kostnadstaket).' : ''}` : `Provläge: dealerns klipp för ${p.etikett} är planerade (${status}), inget skickat.` };
  }

  async function klippkarta({ job, journal, signal, workDir, env }) {
    const p = job.payload;
    if (p.prov) {
      await journal.step('klippkarta', 'Klippkarta (prov)', () => pause(signal));
      await journal.artifact('leverans.json', `${JSON.stringify({ schema: 'snabb-leverans/1', namn: p.namn, prov: true, json: [], klipp: [] }, null, 2)}\n`, { contentType: 'application/json' });
      return { summary: `Provläge: klippkartan för ${p.etikett} hoppades över.` };
    }
    await runner.require(SNABB_REQUIREMENTS.klippkarta, { journal, env });
    const result = await runner.run({ namn: p.namn, steg: 'klippkarta' }, { journal, signal, workDir, env, label: LABEL.klippkarta });
    const leverans = result.leverans;
    if (!leverans?.klipp?.length) throw failure('snabb_steg_ej_klart', 'klippkartan gav ingen leverans');
    // Importens plan för leveransen (samma som Admin gör): passningen och lobbymedia utgår från dess grundloop.
    const paths = new Map(leverans.klipp.map(row => [row.rel, row.path]));
    const importPlan = async () => {
      const json = new Map();
      for (const row of leverans.json) json.set(row.rel, JSON.parse(await readFile(row.path, 'utf8')));
      const index = { schema: leverans.schema, namn: leverans.namn, prov: false, json: leverans.json.map(({ rel, artifact }) => ({ rel, artifact })),
        klipp: leverans.klipp.map(({ rel, sha256: sha, size, artifact, v3Artifact }) => ({ rel, sha256: sha, size, artifact, ...(v3Artifact ? { v3: v3Artifact } : {}) })) };
      return planSnabbImport({ dealer: { id: p.namn, label: p.etikett }, leverans: index, klippkarta: json.get('klippkarta.json'), vila: json.get('vila.json') ?? null,
        filmedProfile: json.get('admin_export/filmed_profile.json'), dealerManifest: json.get('dealer_manifest.json') ?? null });
    };
    // Passningen mäts här, på leveransens filer, med spelmotorns mätning. Går den inte att mäta blir leveransen ändå
    // klar: importen lämnar då klippen utan passning och Admin visar dem som inte mätta.
    const fit = await journal.step('passning', 'Mät klippens passning mot grundloopen', async () => {
      try {
        const plan = await importPlan();
        // Dealerns ram: grundloopens lodräta rest mot filmbankens bordskant (identitet när den ligger rätt).
        const ram = result.ram && Number.isFinite(result.ram.ty) ? { s: result.ram.s, tx: result.ram.tx, ty: result.ram.ty } : { s: 1, tx: 0, ty: 0 };
        if (ram.ty !== 0) await journal.note(`Grundloopens bordskant ligger ${result.ram.rest} px från filmbankens; dealerns ram flyttar dealern ${-result.ram.rest} px.`);
        const value = await passning({ plan, pathOf: rel => paths.get(rel), frame: ram, ffmpeg: runner.tools?.ffmpeg, ffprobe: runner.tools?.ffprobe, signal });
        if (value) await journal.note(`Passning: ${value.klipp.length} klipp mätta mot grundloopen${value.omatta.length ? `, ${value.omatta.length} gick inte att mäta (${[...new Set(value.omatta.map(row => row.code))].join(', ')})` : ''}.`);
        return value;
      } catch (error) {
        if (signal.aborted) throw error;
        await journal.note(`Passningen kunde inte mätas (${String(error?.code ?? error?.message ?? error).slice(0, 120)}); klippen importeras utan passning och mäts i Admin.`);
        return null;
      }
    });
    // Lobbybild (720², JPEG eller PNG med alfa, som härledningen ger) och lobbyloop (540² MP4 utan ljud) ur grundloopen med spelmotorns egen härledning, samma som
    // Admins automatiska lobbymedia. Importen sparar och binder dem; går det inte blir dealern ändå klar, och Admin tar
    // fram dem när grundloopen sparas.
    const lobby = await journal.step('lobbymedia', 'Ta fram lobbybild och lobbyloop ur grundloopen', async () => {
      try {
        const plan = await importPlan();
        const base = plan.items.find(item => item.key === plan.bases[0]);
        const basePath = base ? paths.get(base.rel) : null;
        if (!basePath) throw failure('snabb_lobbymedia', 'grundloopen saknas i leveransen');
        const files = await lobbymedia({ basePath, metadata: base.classification, ffmpeg: runner.tools?.ffmpeg, ffprobe: runner.tools?.ffprobe, signal });
        // Typen och filändelsen följer härledningen (JPEG, eller PNG med alfa efter #1111), aldrig en fast typ.
        const row = (part, kind) => {
          const artifact = snabbLobbyArtifact(kind, part.contentType);
          if (!artifact) throw failure('snabb_lobbymedia', `härledningen gav typen ${String(part.contentType).slice(0, 40)}, som importen inte tar emot`);
          return { artifact, contentType: part.contentType, sha256: sha256(part.bytes), size: part.bytes.length, width: part.width, height: part.height, ...(part.video ? { video: part.video } : {}) };
        };
        const value = { schema: SNABB_LOBBY_SCHEMA, namn: p.namn, source: { rel: base.rel, sha256: base.sha256 }, still: row(files.still, 'still'), loop: files.loop ? row(files.loop, 'loop') : null,
          crop: files.crop ?? null, measure: files.measure ?? null, warnings: files.warnings ?? [] };
        await journal.note(`Lobbymedia: lobbybild ${value.still.width}×${value.still.height}${value.loop ? ` och lobbyloop ${value.loop.width}×${value.loop.height}` : ''} ur grundloopen${value.warnings.length ? ` (${value.warnings.join(', ')})` : ''}.`);
        return { value, still: files.still.bytes, loop: files.loop?.bytes ?? null };
      } catch (error) {
        if (signal.aborted) throw error;
        await journal.note(`Lobbymedia kunde inte tas fram (${String(error?.code ?? error?.message ?? error).slice(0, 120)}); Admin tar fram dem när grundloopen sparas.`);
        return null;
      }
    });
    await journal.step('leverans', 'Spara leveransen för Admin', async () => {
      for (const row of leverans.json) await journal.artifact(row.artifact, await readFile(row.path), { contentType: 'application/json' });
      const seen = new Set();
      for (const row of leverans.klipp) {
        signal.throwIfAborted();
        if (seen.has(row.artifact)) continue;
        seen.add(row.artifact);
        const bytes = await readFile(row.path);
        if (bytes.length !== row.size || sha256(bytes) !== row.sha256) throw failure('snabb_steg_ej_klart', `klippet ${row.rel} ändrades under uppladdningen`);
        await journal.artifact(row.artifact, bytes, { contentType: 'video/mp4' });
        if (row.v3) await journal.artifact(row.v3Artifact, await readFile(row.v3), { contentType: 'application/json' });
      }
      if (fit) await journal.artifact(SNABB_PASSNING_JSON, `${JSON.stringify(fit, null, 2)}\n`, { contentType: 'application/json' });
      if (lobby) {
        await journal.artifact(lobby.value.still.artifact, lobby.still, { contentType: lobby.value.still.contentType });
        if (lobby.loop) await journal.artifact(lobby.value.loop.artifact, lobby.loop, { contentType: lobby.value.loop.contentType });
        await journal.artifact(SNABB_LOBBY_JSON, `${JSON.stringify(lobby.value, null, 2)}\n`, { contentType: 'application/json' });
      }
      const index = { schema: leverans.schema, namn: leverans.namn, prov: false,
        json: [...leverans.json.map(({ rel, artifact }) => ({ rel, artifact })), ...(fit ? [{ rel: SNABB_PASSNING_JSON, artifact: SNABB_PASSNING_JSON }] : []),
          ...(lobby ? [{ rel: SNABB_LOBBY_JSON, artifact: SNABB_LOBBY_JSON }] : [])],
        klipp: leverans.klipp.map(({ rel, sha256: sha, size, artifact, v3Artifact }) => ({ rel, sha256: sha, size, artifact, ...(v3Artifact ? { v3: v3Artifact } : {}) })) };
      await journal.artifact('leverans.json', `${JSON.stringify(index, null, 2)}\n`, { contentType: 'application/json' });
      // Dealerns aktuella läge mot nästa klippnivå (vad den saknar efter dealersteget och omgörningarna): Admin läser bara det.
      if (result.pafyllning?.schema === SNABB_PAFYLLNING_SCHEMA) {
        await journal.artifact(SNABB_PAFYLLNING_FILE.slice('artifacts/'.length), `${JSON.stringify({ ...result.pafyllning, namn: p.namn }, null, 2)}\n`, { contentType: 'application/json' });
      }
    });
    const counts = result.klippkarta ?? {};
    return { summary: `Klippkartan för ${p.etikett}: ${counts.klipp ?? leverans.klipp.length} klipp i facken, standardvila ${counts.vila ?? '–'}, ${counts.varianter ?? 0} varianter och ${counts.talfack ?? 0} talfack${counts.tillbord ? `, ${counts.tillbord === 2 ? 'till och från bord' : 'ett av till och från bord'} (grön skärm, frivilliga)` : ''}${lobby ? ', lobbymedia ur grundloopen' : ''}. Leveransen ligger i jobbets mapp.` };
  }

  // Importen till Admin: workern anropar Admins importväg tills den svarar done. Varje anrop gör en begränsad del,
  // och Admin fortsätter där förra anropet slutade (importen är idempotent), så ett nytt försök gör aldrig om något.
  // Provkörningen skapar inget i Admin: Admin svarar direkt att vägen och nyckeln fungerar.
  async function importStep({ job, journal, signal, env }) {
    const p = job.payload, origin = env.CROUPIER_PUBLIC_ORIGIN, token = env.STUDIO_WORKER_ADMIN_TOKEN;
    // Provkörningen skapar inget i Admin: steget hoppas över utan anrop och utan nyckel, och kedjan blir klar.
    if (p.prov) {
      await journal.step('import', 'Till Admin (prov)', () => pause(signal));
      await journal.note('Provläge: dealern läggs inte in i Admin, så importen hoppades över (ingen nyckel behövs).');
      return { summary: `Provläge: ${p.etikett} läggs inte in i Admin; importen hoppades över.` };
    }
    if (!origin || !token) throw failure('snabb_import_nyckel_saknas', 'STUDIO_WORKER_ADMIN_TOKEN och CROUPIER_PUBLIC_ORIGIN måste vara satta i jobbtjänsten, och nyckeln i Admin');
    let url = snabbImportUrl(origin, job.id), answered = false;
    let last = null, phase = null, retries = 0;
    await journal.step('import', 'Till Admin', async () => {
      for (let call = 1; call <= IMPORT_CALLS && !last?.done; call += 1) {
        signal.throwIfAborted();
        let response = null, body = null;
        try {
          response = await fetchImpl(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
            body: '{}', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(IMPORT_CALL_MS)]) });
          body = await response.json().catch(() => null);
        } catch (error) { if (signal.aborted) throw error; }
        // Vercel har ännu inte /admin-app (stegets första svar är webbens 404 utan JSON): samma anrop direkt på den
        // gamla adressen. Bara det första svaret avgör; därefter är varje 404 Admins egen.
        const first = response !== null && !answered;
        if (response) answered = true;
        if (first && response.status === 404 && body === null) {
          url = snabbLegacyImportUrl(origin, job.id); call -= 1;
          await journal.note('Till Admin: /admin-app svarar inte ännu (Vercel), importen går via den gamla adressen /studio/api.');
          continue;
        }
        // Nätet, en omstart av Admin eller en tidsgräns: samma anrop igen efter en stund (importen är idempotent).
        // studio_snabb_import_retry: ett lås, en upptagen mätning eller en samtidig skrivning i Admin.
        const transient = !response || [502, 504].includes(response.status) || body?.error === 'studio_snabb_import_retry'
          || (response.status === 503 && !String(body?.error ?? '').startsWith('studio_snabb_import'));
        if (transient) {
          retries += 1;
          if (retries > IMPORT_RETRIES) throw failure('snabb_import_misslyckades', `Admin svarade inte (${response?.status ?? 'inget svar'}) efter ${IMPORT_RETRIES} försök`);
          // Ett anrop utan svar kan fortfarande arbeta i Admin (högst maxDuration): vänta ut det innan samma anrop görs igen.
          await wait(response ? retryMs : dropRetryMs, undefined, { signal }); call -= 1; continue;
        }
        retries = 0;
        if (!response.ok) throw failure(body?.error === 'studio_snabb_import_unconfigured' ? 'snabb_import_nyckel_saknas' : 'snabb_import_misslyckades',
          `${body?.detail ?? body?.error ?? `Admin svarade ${response.status}`}${body?.phase ? ` (${body.phase})` : ''}`);
        if (!body || typeof body.done !== 'boolean') throw failure('snabb_import_misslyckades', 'Admins svar saknade done');
        if (body.phase !== phase) { phase = body.phase; await journal.note(`Till Admin: ${IMPORT_TEXT[phase] ?? phase}.`); }
        last = body;
      }
    });
    if (!last?.done) throw failure('snabb_import_misslyckades', `importen blev inte klar efter ${IMPORT_CALLS} anrop`);
    for (const text of (last.warnings ?? []).slice(0, 10)) await journal.note(`Till Admin: ${String(text).slice(0, 280)}`);
    return { summary: p.prov ? String(last.summary ?? 'Provkörning: importvägen svarar.') : String(last.summary ?? `${p.etikett} finns i Admin.`) };
  }

  const STEPS = Object.freeze({ plan, portratt, dealer, klippkarta, import: importStep });
  return async function runSnabb(context) {
    const step = STEPS[context.job.payload.steg];
    if (!step) throw failure('snabb_steg_okant', context.job.payload.steg);
    return step({ env: {}, ...context });
  };
}
