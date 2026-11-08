// Snabbjobbets kostnadstak, delen som läser tillståndet: vad ett betalt steg KAN komma att skicka (och betala) vid sin
// nästa körning. kinds/snabb.mjs (capCheck) lägger det till det som redan betalats (BETALT i kedjans journaler) och
// nekar steget innan något anrop görs om summan är större än taket. Reservationen räknar per biblioteksjobb i planen:
//
//   - snabblägets egna jobb (porträtt, vila, beteenden, gest; pipelines/snabblage/lib/jobb.mjs) skickas bara från
//     status planned. Allt som inte är avslutat (saknas, planned, sending, submitted) reserveras, och avvisade jobb
//     (rejected, 4xx: kostade inget) också, eftersom nästa körning planerar om dem och skickar dem igen. Ett avslutat
//     jobb reserveras bara om dess kostnad ännu inte står i en journal.
//   - Dealer Factorys referensbilder (dealer-referensbild och omförsöken dealer-referensbild-2 …, spärren i
//     pipelines/snabblage/lib/inramning.mjs) beställs bara innan blocken har beställts. Var och en reserveras tills dess
//     kostnad står i en journal, eller tills blocken är beställda (då beställs ingen ny bild).
//   - Dealer Factorys block skickas igen när de inte är klara med den nuvarande referensbilden (misslyckade, inaktuella
//     efter en ny referensbild, eller aldrig skickade; dealer_factory/pipeline.py step_blocks och block_status_of). Ett
//     block reserveras alltså tills det är klart med samma referensbild och har kostat, även när det redan har en
//     BETALT-rad: ett block som skickas om reserveras fullt varje gång.
//   - Till bord och från bord (dealer-tillbord-*, dealer-franbord-*; pipelines/snabblage/lib/tillbord.mjs) är frivilliga
//     och reserveras för sig (frivilliga: true), med samma regel som snabblägets egna jobb: capCheck kör dem bara när
//     taket rymmer dem utöver resten av steget, och annars hoppar dealersteget över paret i stället för att stoppas.
//     Det som reserveras är jobben som steget faktiskt kan skicka, tillBordJobb för planens kandidater (tillBordKandidater,
//     samma som steget dealer läser), inte planens rader: en plan från före 2026-11-08 har kvar wan3-jobben för delarna som
//     nu är syntetiska (dealer-franbord-<c>-1, dealer-tillbord-<c>-2), och de skickas aldrig och reserveras inte.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tillBordJobb, tillBordKandidater } from '../pipelines/snabblage/lib/tillbord.mjs';

const OPEN = new Set(['saknas', 'planned', 'sending', 'submitted', 'rejected', 'väntar-på-indata']);
const BLOCK = /^dealer-(block_\d+)$/;
const REFERENS = /^dealer-referensbild(-\d+)?$/;
/** Dealerstegets frivilliga jobb: till bord och från bord (helfigur-ankaret och delarna; dealer-tillbord-a i äldre planer). */
export const SNABB_FRIVILLIGA = /^dealer-(?:(?:tillbord|franbord)-[a-z](?:-[12])?|helfigur-[a-z])$/;
const sha256File = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const readJson = path => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } };

/**
 * Det steget högst kan kosta vid nästa körning, i credits. plan är snabblägets plan.json; counted är biblioteksjobben
 * vars kostnad redan står i en journal (credits > 0 eller okänt belopp); state svarar för tillståndet på disk:
 * libraryStatus(jobb) → status, factory.keyframe (sant när referensbilden finns), factory.blockDone(block).
 * Utan frivilliga räknas stegets nödvändiga jobb; med frivilliga: true bara de frivilliga (aktuellaFrivilliga).
 */
export function stepReservation({ plan, steg, counted, state, frivilliga = false }) {
  const rader = plan?.steg?.find(row => row?.id === steg)?.jobb ?? [];
  let credits = 0;
  for (const job of frivilliga === true ? aktuellaFrivilliga(rader) : rader.filter(row => !SNABB_FRIVILLIGA.test(String(row?.id ?? '')))) {
    const price = Number(job?.ovre ?? 0);
    if (!(price > 0)) continue;
    let reserve;
    if (REFERENS.test(job.id)) reserve = !counted.has(job.id) && !state.factory.blocksStarted;
    else if (BLOCK.test(job.id)) reserve = !state.factory.blockDone(BLOCK.exec(job.id)[1]) || !counted.has(job.id);
    else {
      const status = state.libraryStatus(job.id);
      reserve = OPEN.has(status) || !counted.has(job.id);
    }
    if (reserve) credits += price;
  }
  return credits;
}

/**
 * Till och från bord som steget kan skicka: tillBordJobb för planens kandidater, med planens pris för ett jobb som planen
 * har och prislistans för ett som den saknar (en plan från före helfigur-ankaret har dealer-tillbord-<c> i stället). Ett
 * planjobb som inte finns i listan reserveras aldrig. Svarar rader {id, ovre}.
 */
export function aktuellaFrivilliga(rader) {
  const { bokst, hbokst } = tillBordKandidater(rader);
  if (!bokst.length) return [];
  const pris = new Map(rader.map(row => [String(row?.id ?? ''), row?.ovre]));
  return tillBordJobb(bokst, 'dealer', hbokst).map(j => ({ id: j.id, ovre: pris.has(j.id) ? pris.get(j.id) : j.credits.ovre }));
}

/** Tillståndet på workerns disk för dealern namn (snabblägets jobbmappar och Dealer Factorys state.json). */
export function snabbStepState({ roots, namn }) {
  const out = join(roots.dealerFactory, 'dealer_outputs', namn);
  const factoryState = readJson(join(out, 'state.json')) ?? {};
  const keyframePath = join(out, 'generated', 'dealer_keyframe.png');
  const keyframeSha = existsSync(keyframePath) ? sha256File(keyframePath) : null;
  return Object.freeze({
    libraryStatus: id => readJson(join(roots.nyDealer, namn, 'snabblage', 'jobb', id, 'status.json'))?.status ?? 'saknas',
    factory: Object.freeze({
      keyframe: Boolean(keyframeSha),
      // Något block har ett task-id: blocken är beställda, och ingen ny referensbild beställs längre.
      blocksStarted: Object.values(factoryState.blocks ?? {}).some(block => Boolean(block?.taskId)),
      // Samma regel som fabrikens block_status_of: klart = lyckat, nedladdat, kvalitetskontrollerat, oförändrat och
      // gjort med den nuvarande referensbilden. Allt annat kan beställas (och betalas) igen.
      blockDone(block) {
        const st = factoryState.blocks?.[block] ?? {};
        const file = join(out, 'generated', 'blocks', `${block}.mp4`);
        if (['FAILED', 'CANCELLED'].includes(st.status) || (st.taskId && st.status !== 'SUCCEEDED') || !existsSync(file) || !keyframeSha) return false;
        if (st.keyframeSha256 && st.keyframeSha256 !== keyframeSha) return false;
        return st.qa?.framesOk === true && typeof st.generatedSha256 === 'string' && st.generatedSha256 === sha256File(file);
      },
    }),
  });
}
