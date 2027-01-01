// Vad som händer bakom Lägg ut i steg 5, utan React. Servern avgör allt, och bara ett svar i rätt form är klart.
//
// Scenens namn kommer i svaret och går ingen annanstans: inte i ett fel, en adress eller en logg.
import type { Sparadscen } from '@scout/innehall-scener/format';
import { arObjekt, posta } from '../../../delar/posta.ts';
import type { Scenpekare } from '../../../scenadress.ts';
import type { Bolagsrad, Forkontrollsfraga, Forkontrollsvar, Kvittosvar, Laggutfraga, Spelrad } from '../../../scenrutter.ts';
import { VALEN } from '../../../valen.ts';
import { ettITaget } from '../../(skapa-dealer)/1-input/personforsok.ts';

/** samtidigt: ett bolag ändrades två gånger medan vi försökte. andrat: något som var valt går inte att välja längre. */
export type Laggfel = 'saknas' | 'personens_namn' | 'andrat' | 'samtidigt' | 'utloggad' | 'nekad' | 'oklart' | 'gick_inte';

/** krock: någon annan har sparat scenen, och `scen` är det sparade. Inget är utlagt. */
type Krock = { lage: 'krock'; scen: Sparadscen };
type Nej = Krock | { lage: 'brister'; brister: readonly string[] } | { lage: 'fel'; fel: Laggfel };

/** Det som sidan visar före trycket. olast: svaret kom inte fram, och då är inget heller gjort. */
export type Kollutfall = { lage: 'klar'; svar: Forkontrollsvar } | Krock | { lage: 'fel'; fel: Exclude<Laggfel, 'oklart'> | 'olast' };
/** oklart: inget svar gick att läsa, så scenen kan vara utlagd. pagar: ett annat tryck håller redan på, och det är det som får svaret. */
export type Laggutfall = { lage: 'klar'; kvitto: Kvittosvar } | Nej | { lage: 'pagar' };

type Val = { hamta?: typeof fetch; avbrott?: AbortSignal };
/** Det som sidan visade när någon tryckte. */
export type Sett = { readonly scen: Scenpekare; readonly bolag: readonly Bolagsrad[] };

const KOLLTID = 30_000;
/** Många spel kan byta på en gång. */
const LAGGTID = 60_000;

const FEL_FOR_KOD: Readonly<Record<string, Laggfel>> = {
  saknas: 'saknas',
  personens_namn: 'personens_namn',
  ogiltigt: 'andrat',
  inaktuell: 'samtidigt',
  ej_inloggad: 'utloggad',
  nekad: 'nekad',
};

/** Vad trycket skulle göra. Skriver inget, så den får köras om. */
export async function kolla({ id, revision }: Scenpekare, val: Val = {}): Promise<Kollutfall> {
  const svar = await fraga(id, 'forkontroll', { revision } satisfies Forkontrollsfraga, (ra) => lasKollen(ra, id), { ...val, tid: KOLLTID });
  if (svar.lage === 'ja') return { lage: 'klar', svar: svar.data };
  if (svar.lage === 'krock') return svar;
  const fel = svar.lage === 'brister' ? 'gick_inte' : svar.fel;
  return { lage: 'fel', fel: fel === 'oklart' ? 'olast' : fel };
}

/**
 * Lägger ut. Varje tryck får en egen nyckel, som är kvar tills servern har gett ett svar som går att läsa: tappas det skickas samma
 * nyckel igen, och då läggs scenen ändå bara ut en gång. Ändrar man valen emellan är det ett nytt tryck. `sett` är det som sidan
 * visar: har scenen tagits bort från ett valt bolag sedan dess svarar servern nej.
 */
export function skapaLaggforsok({ hamta, nyNyckel = () => crypto.randomUUID() }: Pick<Val, 'hamta'> & { nyNyckel?: () => string } = {}) {
  let oavgjort: { vad: string; nyckel: string } | null = null;
  return ettITaget(async (sett: Sett, valda: readonly string[]): Promise<Laggutfall> => {
    const { id, revision } = sett.scen;
    const bolag = [...new Set(valda)].sort();
    const aterkallade = Object.fromEntries(sett.bolag.flatMap((ett) => (ett.aterkallad !== null && bolag.includes(ett.id) ? [[ett.id, ett.aterkallad]] : [])));
    const vad = JSON.stringify([id, revision, bolag, aterkallade]);
    const nyckel = oavgjort?.vad === vad ? oavgjort.nyckel : nyNyckel();
    oavgjort = { vad, nyckel };
    const svar = await fraga(id, 'lagg-ut', { nyckel, revision, bolag, aterkallade } satisfies Laggutfraga, lasKvittot, { ...(hamta && { hamta }), tid: LAGGTID });
    if (svar.lage !== 'fel' || svar.fel !== 'oklart') oavgjort = null;
    return svar.lage === 'ja' ? { lage: 'klar', kvitto: svar.data } : svar;
  });
}

// Reglerna på sidan -----------------------------------------------------------------------------------------------

/** Scout är ikryssat från början, när Scout går att välja. */
export const forvalda = (bolag: readonly Bolagsrad[]): readonly string[] => bolag.filter(({ scout, lage }) => scout && lage === 'valbart').map(({ id }) => id);

/** Varför knappen är låst, eller null. valj: ingen har scenen och ingen är vald. oforandrat: trycket hade inte gjort något. */
export function hindret({ brister, andrad, nyttNamn, bolag, spel }: Forkontrollsvar, valda: readonly string[]): 'brister' | 'valj' | 'oforandrat' | null {
  if (brister.length > 0) return 'brister';
  if (valda.length > 0 || spel.length > 0) return null;
  if (!bolag.some(({ lage }) => lage === 'har')) return 'valj';
  return andrad || nyttNamn ? null : 'oforandrat';
}

export type Bolagsspel = { readonly bolag: string; readonly spel: readonly string[]; readonly nyttBord: readonly string[] };
/** Spelen samlade på sitt bolag, i serverns ordning. `nyttBord` är de av dem där bordet byts. */
export function perBolag(spel: readonly Spelrad[]): readonly Bolagsspel[] {
  const namnen = (rader: readonly Spelrad[]) => rader.map(({ namn }) => namn);
  return [...new Set(spel.map(({ bolag }) => bolag))].map((bolag) => {
    const rader = spel.filter((rad) => rad.bolag === bolag);
    return { bolag, spel: namnen(rader), nyttBord: namnen(rader.filter(({ bordetByts }) => bordetByts)) };
  });
}

// Frågan och svaren -----------------------------------------------------------------------------------------------

/** Svarar servern att något ändrades samtidigt är inget skrivet. Då ställs samma fråga en gång till, men aldrig fler. */
async function fraga<T>(
  id: string, vad: 'forkontroll' | 'lagg-ut', kropp: unknown, las: (ra: unknown) => T | null, val: Val & { tid: number },
): Promise<{ lage: 'ja'; data: T } | Nej> {
  for (let sista = false; ; sista = true) {
    const nejet: { svar: Nej | null } = { svar: null };
    const nej = (status: number, ra: unknown): void => {
      nejet.svar = lasNejet(status, ra, id);
    };
    const svar = await posta(`/api/scener/${id}/${vad}`, kropp, las, { ...val, nej });
    if (svar.ok) return { lage: 'ja', data: svar.data };
    if (nejet.svar) return nejet.svar;
    if (svar.tappat) return { lage: 'fel', fel: 'oklart' };
    if (svar.kod === 'inaktuell' && !sista) continue;
    const kod = svar.kod ?? '';
    return { lage: 'fel', fel: Object.hasOwn(FEL_FOR_KOD, kod) ? FEL_FOR_KOD[kod]! : 'gick_inte' };
  }
}

/** De två nej som bär mer än en kod. null för alla andra. */
function lasNejet(status: number, ra: unknown, id: string): Nej | null {
  if (!arObjekt(ra)) return null;
  if (status === 409 && ra.kod === 'krock') {
    const scen = lasScenen(ra.scen, id);
    return scen && { lage: 'krock', scen };
  }
  const { brister } = ra;
  return status === 422 && ra.kod === 'ofullstandig' && arTexter(brister) && brister.length > 0 ? { lage: 'brister', brister } : null;
}

const arTexter = (ra: unknown): ra is string[] => Array.isArray(ra) && ra.every((en) => typeof en === 'string');
const arRader = <T>(ra: unknown, duger: (rad: Record<string, unknown>) => boolean): ra is T[] => Array.isArray(ra) && ra.every((en) => arObjekt(en) && duger(en));
const arSpel = (ra: unknown): ra is Spelrad[] =>
  arRader(ra, ({ bolag, namn, bordetByts }) => typeof bolag === 'string' && typeof namn === 'string' && typeof bordetByts === 'boolean');
const arBolag = (ra: unknown): ra is Bolagsrad[] =>
  arRader(ra, ({ id, namn, scout, lage, aterkallad }) => typeof id === 'string' && typeof namn === 'string' && typeof scout === 'boolean'
    && (lage === 'valbart' || lage === 'har' || lage === 'avstangt') && (aterkallad === null || typeof aterkallad === 'string'));

/** Scenen, men bara när det är den som frågan gällde. */
function lasScenen(ra: unknown, id: string): Sparadscen | null {
  if (!arObjekt(ra) || ra.id !== id || typeof ra.namn !== 'string' || !Number.isSafeInteger(ra.revision)) return null;
  const { utkast } = ra;
  if (utkast !== null && !(arObjekt(utkast) && VALEN.every((namn) => typeof utkast[namn] === 'string'))) return null;
  return ra as Sparadscen;
}

function lasKollen(ra: unknown, id: string): Forkontrollsvar | null {
  if (!arObjekt(ra) || lasScenen(ra.scen, id) === null || typeof ra.andrad !== 'boolean' || typeof ra.nyttNamn !== 'boolean') return null;
  return arTexter(ra.brister) && arTexter(ra.anmarkningar) && arBolag(ra.bolag) && arSpel(ra.spel) ? (ra as Forkontrollsvar) : null;
}

function lasKvittot(ra: unknown): Kvittosvar | null {
  if (!arObjekt(ra) || typeof ra.namn !== 'string' || !Number.isSafeInteger(ra.utlaggning) || typeof ra.ny !== 'boolean') return null;
  return arTexter(ra.bolag) && arSpel(ra.spel) && (ra.scoutspel === null || typeof ra.scoutspel === 'string') ? (ra as Kvittosvar) : null;
}
