// Det gemensamma för klienterna mot en yttre tjänst: beställ en gång, leta efter ett tappat svar, läs läget och radera.
// En klient når tjänsten bara genom ledningen som skickas in, och bara proven har en. Köpen är avstängda.
import type { Koder } from '@scout/grund-jobb';
import { vila } from '../forsok.ts';
import { Jobbstopp } from '../typer.ts';
import type { Leverantor, Underlagsfil } from './typer.ts';

export type Fraga =
  | { readonly vad: 'bestall'; readonly referens: string; readonly recept: Koder; readonly filer: readonly Underlagsfil[] }
  | { readonly vad: 'leta'; readonly referens: string }
  | { readonly vad: 'hamta' | 'radera'; readonly uppgift: string };
type Svar = { readonly status: number; readonly kropp: unknown };
/** Svaret som det kom. Kastar när inget kom. Bara proven har en. */
export type Ledning = (fraga: Fraga, signal: AbortSignal) => Promise<Svar>;

export type Klienttider = {
  /** Så länge får svaret på en beställning dröja. Resten av köpspärrens 15 s är till för att leta. */
  readonly bestallMs: number;
  readonly letaForsok: number;
  /** Mellan två försök att leta. */
  readonly vilaMs: number;
};
const TIDER: Klienttider = { bestallMs: 10_000, letaForsok: 3, vilaMs: 500 };

type Falt = Readonly<Record<string, unknown>>;
/** Det som skiljer tjänsterna åt. */
export type Tjanst = {
  /** Det som beställs. Klienten prövar filernas id:n. Kastar Jobbstopp underlag när payloaden har fel form. */
  las(payload: Koder): { readonly recept: Koder; readonly filer: unknown };
  /** Tjänstens ord för läget. SUCCEEDED är gemensamt, och ett ord som inte står här blir ett fel. */
  readonly pagar: readonly unknown[];
  readonly misslyckat: readonly unknown[];
  /** Beloppet som det står i svaret. Klienten prövar det. */
  krediter(svar: Falt): unknown;
};
export type Klientval = { readonly ledning: Ledning; readonly underlag: ReadonlyMap<string, Underlagsfil>; readonly tider?: Klienttider };

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Samma tecken som köpspärren kräver i grund/jobb/skicka.ts. */
const UPPGIFT = /^[A-Za-z0-9._:-]{1,200}$/;
/** Tjänsten säger att den har läst beställningen och tackat nej. 408, 409, 425 och 499 står inte här: då kan den ha gått fram. */
const NEJ: ReadonlySet<number> = new Set([400, 401, 402, 403, 404, 405, 413, 415, 422, 429]);
/** Databasens största heltal. */
const FLEST_KREDITER = 2_147_483_647;

/** Referenserna som processen har skickat, över alla klienter. En referens går iväg en enda gång, hur det än gick. */
const SKICKADE = new Set<string>();

export const arUuid = (varde: unknown): varde is string => typeof varde === 'string' && UUID.test(varde);
const arUppgift = (varde: unknown): varde is string => typeof varde === 'string' && UPPGIFT.test(varde);
const arKrediter = (varde: unknown): varde is number => Number.isInteger(varde) && (varde as number) >= 0 && (varde as number) <= FLEST_KREDITER;
const lyckat = (status: number): boolean => status >= 200 && status < 300;
/** Fälten i ett svar. Allt som inte är ett objekt har inga. */
export const falt = (varde: unknown): Falt => (typeof varde === 'object' && varde !== null ? (varde as Falt) : {});

/** Felet bär bara koden. Tjänstens text, numret och referensen följer aldrig med. */
export const stopp = (): Jobbstopp => new Jobbstopp('leverantor');
/** Tjänsten svarade inte på en fråga som inte köper något. */
export const inget = (): Jobbstopp => new Jobbstopp('leverantor', { omtag: true });
/** Tjänsten är upptagen eller nere en stund. På en fråga som inte köper något är det som ett uteblivet svar: fråga igen. */
export const svararSenare = (status: number): boolean => status === 408 || status === 425 || status === 429 || status >= 500;

/** Svaret, eller null när inget kom innan signalen bröts eller tiden var ute. Ingen väntar på en ledning som inte följer signalen. */
export async function fraga<F>(ledning: (fraga: F, signal: AbortSignal) => Promise<Svar>, vad: F, signal: AbortSignal, ms?: number): Promise<Svar | null> {
  if (signal.aborted) return null;
  const avbrott = new AbortController();
  const ute = Promise.withResolvers<null>();
  const bryt = (): void => {
    avbrott.abort();
    ute.resolve(null);
  };
  const klocka = ms === undefined ? undefined : setTimeout(bryt, ms);
  signal.addEventListener('abort', bryt, { once: true });
  try {
    return await Promise.race([ledning(vad, avbrott.signal), ute.promise]);
  } catch {
    return null;
  } finally {
    clearTimeout(klocka);
    signal.removeEventListener('abort', bryt);
  }
}

/** Fälten i tjänstens svar om en beställning. Ett svar om en annan beställning är ett fel. */
export async function lasUppgift(ledning: Ledning, uppgift: string, signal: AbortSignal): Promise<Falt> {
  if (!arUppgift(uppgift)) throw stopp();
  const svar = await fraga(ledning, { vad: 'hamta', uppgift }, signal);
  if (!svar || svararSenare(svar.status)) throw inget();
  const kropp = falt(svar.kropp);
  if (svar.status !== 200 || kropp.id !== uppgift) throw stopp();
  return kropp;
}

/** underlag är filerna som redan är lästa, efter id. Klienten läser aldrig en egen. */
export function skapaKlient(tjanst: Tjanst, { ledning, underlag, tider = TIDER }: Klientval): Leverantor {
  function las(payload: Koder): { readonly recept: Koder; readonly filer: readonly Underlagsfil[] } {
    const { recept, filer } = tjanst.las(payload);
    if (!Array.isArray(filer) || new Set(filer).size !== filer.length) throw new Jobbstopp('underlag');
    return {
      recept,
      filer: filer.map((id: unknown) => {
        const fil = arUuid(id) ? underlag.get(id) : undefined;
        if (!fil || fil.id !== id) throw new Jobbstopp('underlag');
        return fil;
      }),
    };
  }

  const leta: Leverantor['leta'] = async (referens, signal) => {
    if (!arUuid(referens)) throw stopp();
    const svar = await fraga(ledning, { vad: 'leta', referens }, signal);
    if (!svar) throw inget();
    const { bestallningar } = falt(svar.kropp);
    if (svar.status !== 200 || !Array.isArray(bestallningar) || bestallningar.length > 1) throw stopp();
    if (bestallningar.length === 0) return { lage: 'saknas' };
    // En tjänst som bortser från frågan svarar med någon annans beställning.
    const traff = falt(bestallningar[0]);
    if (traff.referens !== referens || !arUppgift(traff.id)) throw stopp();
    return { lage: 'finns', uppgift: traff.id };
  };

  return {
    filer: (payload) => las(payload).filer.map(({ id }) => id),

    async skicka(payload, signal, referens) {
      const { recept, filer } = las(payload);
      if (!arUuid(referens) || signal.aborted || SKICKADE.has(referens)) throw stopp();
      // Före anropet och utan någon väntan emellan, så att två samtidiga anrop aldrig båda går iväg.
      SKICKADE.add(referens);
      const svar = await fraga(ledning, { vad: 'bestall', referens, recept, filer }, signal, tider.bestallMs);
      const { id } = falt(svar?.kropp);
      if (svar && lyckat(svar.status) && arUppgift(id)) return { svar: 'mottagen', uppgift: id };
      // Tjänsten kan ha kvar en fil som den har fått. Därför är ett nej till en beställning med filer aldrig säkert.
      const nej = svar !== null && NEJ.has(svar.status) && (id === undefined || id === null) && filer.length === 0;
      // Fråga på referensen, också efter ett nej: tjänsten kan ha tagit emot beställningen ändå. Beställ aldrig igen.
      for (let kvar = tider.letaForsok; kvar > 0 && !signal.aborted; kvar -= 1) {
        const hittat = await leta(referens, signal).catch(() => null);
        if (hittat?.lage === 'finns') return { svar: 'mottagen', uppgift: hittat.uppgift };
        if (nej && hittat) return { svar: 'nekad', ingetKvar: true };
        if (kvar > 1) await vila(tider.vilaMs, signal);
      }
      // Också efter saknas, när tjänsten inte har sagt nej: beställningen kan komma fram senare.
      throw stopp();
    },

    leta,

    async hamta(uppgift, signal) {
      const svar = await lasUppgift(ledning, uppgift, signal);
      if (tjanst.pagar.includes(svar.status)) return { lage: 'pagar' };
      const sagt = tjanst.krediter(svar);
      // Ett belopp som inte går att läsa blir aldrig 0. Det är null på ett misslyckat köp, och ett fel på ett lyckat.
      const krediter = arKrediter(sagt) ? sagt : null;
      if (tjanst.misslyckat.includes(svar.status)) return { lage: 'misslyckat', krediter };
      if (svar.status !== 'SUCCEEDED' || krediter === null) throw stopp();
      return { lage: 'klart', krediter };
    },

    async radera(uppgift, signal) {
      if (!arUppgift(uppgift)) throw stopp();
      const svar = await fraga(ledning, { vad: 'radera', uppgift }, signal);
      if (!svar) throw inget();
      // 404 är en tidigare radering vars svar försvann.
      if (!lyckat(svar.status) && svar.status !== 404) throw stopp();
      const efter = await fraga(ledning, { vad: 'hamta', uppgift }, signal);
      if (!efter) throw inget();
      if (efter.status !== 404) throw stopp();
      return { raderaStatus: svar.status, hamtaStatus: efter.status };
    },
  };
}
