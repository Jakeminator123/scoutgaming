// Försöket bakom rutan Beställ ett klipp, utan React: planen, beställningen och nyckeln som gör att två tryck blir en beställning.
//
// Nyckeln ligger i flikens minne tills servern har svarat, också när svaret tappas eller sidan laddas om. Där står bara nyckeln och
// id:n: aldrig direktivet, och aldrig ett namn. Direktivet skickas inte heller: servern läser det ur kortet.
import type { Klippkort } from '@scout/innehall-rorelsescheman/format';
import type { Bestallfraga, Bestallsatt, Bestallsvar, Planfraga, Plansvar, Rorelseref } from '../../../bestallningsrutter.ts';
import { type Klippforsok, kortnyckeln } from '../../../delar/klippforsok.ts';
import { arObjekt, posta, type Postsvar } from '../../../delar/posta.ts';
import type { Bestallfel } from '../../../texter/bestall.ts';
import { kortnyckel } from './karta.ts';

/** Kortet som beställningen gäller, hos en dealer. */
export type Bestallmal = Planfraga;
/** Det som planen visade och ägaren valde. */
export type Valt = { readonly satt: Bestallsatt; readonly version: number; readonly ur: Rorelseref };
export type Planutfall = { readonly lage: 'klar'; readonly plan: Plansvar } | { readonly lage: 'fel'; readonly fel: Bestallfel };
/** `bestalld`: klippet görs. `fardigt`: det var redan färdigt. */
export type Bestallutfall = { readonly lage: 'bestalld' | 'fardigt' } | { readonly lage: 'fel'; readonly fel: Bestallfel };

/** Räkningen ur spåren kan ta en stund. */
const TID = 30_000;
const SATTEN: readonly Bestallsatt[] = ['gor-klar', 'rakna-fram'];

const FEL_FOR_KOD: Readonly<Record<string, Bestallfel>> = {
  ej_inloggad: 'utloggad',
  nekad: 'nekad',
  samtycke_saknas: 'samtycke',
  person_raderas: 'samtycke',
  raderad: 'samtycke',
  pagar_redan: 'pagar_redan',
  avbryts: 'pagar_redan',
  inaktuell: 'andrat',
  saknas: 'andrat',
  annan_bestallning: 'andrat',
  annan_person: 'andrat',
  lagring: 'lagring',
};
const feletUr = ({ kod, tappat }: Extract<Postsvar<unknown>, { ok: false }>): Bestallfel =>
  (tappat ? 'oklart' : Object.hasOwn(FEL_FOR_KOD, kod ?? '') ? FEL_FOR_KOD[kod ?? '']! : 'gick_inte');

const arRef = (ra: unknown): ra is Rorelseref => arObjekt(ra) && typeof ra.id === 'string' && Number.isInteger(ra.version);
/** Null när svaret har en annan form. Ett sätt som sidan inte känner är inte med: det går inte att beställa härifrån. */
function lasPlan(ra: unknown): Plansvar | null {
  if (!arObjekt(ra) || !Array.isArray(ra.vagar) || !Array.isArray(ra.stangda) || typeof ra.gors !== 'boolean') return null;
  if (ra.version !== null && !Number.isInteger(ra.version)) return null;
  const vagar = (ra.vagar as unknown[]).flatMap((vag) => {
    const satt = arObjekt(vag) ? SATTEN.find((ett) => ett === vag.satt) : undefined;
    return satt && arObjekt(vag) && arRef(vag.ur) ? [{ satt, ur: { id: vag.ur.id, version: vag.ur.version } }] : [];
  });
  const stangda = (ra.stangda as unknown[]).flatMap((rad) =>
    (arObjekt(rad) && typeof rad.vag === 'string' && typeof rad.skal === 'string' ? [{ vag: rad.vag, skal: rad.skal } as Plansvar['stangda'][number]] : []));
  return { version: ra.version as number | null, vagar, stangda, gors: ra.gors };
}
const lasSvaret = (ra: unknown): Bestallsvar | null => {
  if (!arObjekt(ra)) return null;
  if (ra.utfall === 'klar') return { utfall: 'klar' };
  return ra.utfall === 'bestalld' && typeof ra.nummer === 'number' && arObjekt(ra.jobb) && typeof ra.jobb.id === 'string'
    ? { utfall: 'bestalld', nummer: ra.nummer, jobb: { id: ra.jobb.id } } : null;
};

/** Vad en beställning skulle ge just nu. Inget sparas. */
export async function hamtaPlan(mal: Bestallmal, { hamta = fetch, avbrott }: { hamta?: typeof fetch; avbrott?: AbortSignal } = {}): Promise<Planutfall> {
  const svar = await posta('/api/bestallningar/plan', mal satisfies Planfraga, lasPlan, { tid: TID, hamta, ...(avbrott && { avbrott }) });
  return svar.ok ? { lage: 'klar', plan: svar.data } : { lage: 'fel', fel: feletUr(svar) };
}

// Direktivet -------------------------------------------------------------------------------------------------------------

/** Det som står på kortet just nu, som rutan visar det: det som skrivs går före det sparade. En tom text är ingen text. */
export const direktivetNu = (skrivet: string | undefined, sparat: string | null): string | null =>
  (skrivet === undefined ? sparat : skrivet.replaceAll('\0', '').trim() || null);

/**
 * Sparar klart det som är skrivet på kortet, före beställningen: servern läser direktivet ur kortet, inte ur rutan. Falskt när
 * texten inte gick att spara. Då får inget beställas, för noteringen hade fått en annan text än den som rutan visar.
 */
export async function sparaDirektivet(forsok: Pick<Klippforsok, 'lamna' | 'lage'>, kort: Klippkort): Promise<boolean> {
  const nyckel = kortnyckeln(kort);
  await forsok.lamna(nyckel);
  return !forsok.lage().utkast.has(nyckel);
}

// Nyckeln ----------------------------------------------------------------------------------------------------------------

type Minne = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Sparad = Valt & { readonly nyckel: string };
const PLATS = 'scout.bestall-klipp.';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Flikens minne, eller null när webbläsaren nekar det. Då gäller nyckeln bara medan rutan är öppen. */
function flikminne(): Minne | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}
const platsen = ({ dealerId, kort }: Bestallmal): string => `${PLATS}${dealerId}.${kortnyckel(kort as Klippkort)}`;
const sammaVal = (a: Valt, b: Valt): boolean => a.satt === b.satt && a.version === b.version && a.ur.id === b.ur.id && a.ur.version === b.ur.version;

function lasSparad(text: string | null): Sparad | null {
  try {
    const ra: unknown = text === null ? null : JSON.parse(text);
    if (!arObjekt(ra) || typeof ra.nyckel !== 'string' || !UUID.test(ra.nyckel) || !arRef(ra.ur) || !Number.isInteger(ra.version)) return null;
    const satt = SATTEN.find((ett) => ett === ra.satt);
    return satt ? { nyckel: ra.nyckel, satt, version: ra.version as number, ur: { id: ra.ur.id, version: ra.ur.version } } : null;
  } catch {
    return null;
  }
}

/**
 * Beställningarna från en ruta. Samma kort med samma val får samma nyckel tills servern har svarat ja eller nej, så ett tryck till,
 * ett tappat svar och en omladdad sida ger aldrig två beställningar. Ett annat val får en ny nyckel. `minne` och `nyNyckel` är till
 * för provet.
 *
 * En nyckel som fliken mindes kan höra till en beställning som gick fram och sedan inte gick att göra. Servern svarar då inaktuell,
 * och samma tryck skickas en gång till med en ny nyckel: annars hade det första nya försöket bara gett ett nej.
 */
export function skapaBestallning({ hamta = fetch, minne = flikminne(), nyNyckel = () => crypto.randomUUID() }: {
  hamta?: typeof fetch; minne?: Minne | null; nyNyckel?: () => string;
} = {}): (mal: Bestallmal, valt: Valt) => Promise<Bestallutfall | { lage: 'pagar' }> {
  /** Också utan flikminne håller ett andra tryck i samma ruta samma nyckel. */
  const egna = new Map<string, Sparad>();
  const hitta = (plats: string): Sparad | null => {
    try {
      return lasSparad(minne?.getItem(plats) ?? null) ?? egna.get(plats) ?? null;
    } catch {
      return egna.get(plats) ?? null;
    }
  };
  const minns = (plats: string, sparad: Sparad): void => {
    egna.set(plats, sparad);
    try {
      minne?.setItem(plats, JSON.stringify(sparad));
    } catch {
      // Fullt eller nekat: då gäller nyckeln medan rutan är öppen.
    }
  };
  const glom = (plats: string): void => {
    egna.delete(plats);
    try {
      minne?.removeItem(plats);
    } catch {
      // Inget att ta bort.
    }
  };

  let pagar = false;
  return async (mal, valt) => {
    // Ett tryck till medan svaret väntas gör ingenting.
    if (pagar) return { lage: 'pagar' };
    pagar = true;
    try {
      const plats = platsen(mal);
      const forra = hitta(plats);
      const mindes = forra !== null && sammaVal(forra, valt);
      const skicka = (sparad: Sparad) => {
        // Före frågan, så att nyckeln finns kvar om sidan laddas om innan svaret kommer.
        minns(plats, sparad);
        const fraga: Bestallfraga = { ...mal, nyckel: sparad.nyckel, satt: valt.satt, version: valt.version, ur: valt.ur };
        return posta('/api/bestallningar', fraga, lasSvaret, { tid: TID, hamta });
      };
      let svar = await skicka(mindes ? forra : { ...valt, nyckel: nyNyckel() });
      if (mindes && !svar.ok && !svar.tappat && svar.kod === 'inaktuell') svar = await skicka({ ...valt, nyckel: nyNyckel() });
      // Servern har svarat, ja eller nej. Bara ett tappat svar behåller nyckeln.
      if (svar.ok || !svar.tappat) glom(plats);
      if (!svar.ok) return { lage: 'fel', fel: feletUr(svar) };
      return { lage: svar.data.utfall === 'klar' ? 'fardigt' : 'bestalld' };
    } finally {
      pagar = false;
    }
  };
}
