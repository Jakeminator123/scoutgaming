// Vad som händer bakom knapparna i Dina dealrar, utan React. Servern avgör allt, och bara dess eget svar är ett ja.
//
// Samma fråga igen ger samma svar och görs aldrig två gånger. Därför frågas ett tappat svar om en gång.
import type { Dealerlagesfraga, Dealerraderingssvar } from '../../../../dealerrutter.ts';
import { arObjekt, posta, type Postsvar } from '../../../../delar/posta.ts';

/** oklart: inget svar kom fram, så ingen vet om det gick. */
export type Lagesfel = 'utloggad' | 'nekad' | 'borta' | 'oklart' | 'gick_inte';
/** De tre första säger att dealern finns kvar. arbete: något pågår som kan ge den en ny fil. */
export type Raderingsfel = 'anvands' | 'arbete' | 'person' | Lagesfel;
/** filer är antalet som servern begärde bort, och noll när dealern redan var raderad. */
export type Raderingsutfall = { lage: 'raderad'; filer: number } | { lage: 'fel'; fel: Raderingsfel };

type Val = { hamta?: typeof fetch; vanta?: (ms: number) => Promise<void> };

const TID_MS = 20_000;
const OMFRAGA_MS = 1_000;

const LAGESFEL: Readonly<Record<string, Lagesfel>> = { ej_inloggad: 'utloggad', nekad: 'nekad', saknas: 'borta' };
const RADERINGSFEL: Readonly<Record<string, Raderingsfel>> = { ...LAGESFEL, anvands: 'anvands', jobb_pagar: 'arbete', har_person: 'person' };

const felet = <T extends string>(koder: Readonly<Record<string, T>>, kod: string | null): T | 'gick_inte' =>
  kod !== null && Object.hasOwn(koder, kod) ? koder[kod]! : 'gick_inte';
const vantaMs = (ms: number): Promise<void> => new Promise((klar) => setTimeout(klar, ms));

async function fraga<T>(vag: `/${string}`, kropp: unknown, las: (ra: unknown) => T | null, { hamta = fetch, vanta = vantaMs }: Val): Promise<Postsvar<T>> {
  const skicka = () => posta(vag, kropp, las, { tid: TID_MS, hamta });
  const forsta = await skicka();
  if (forsta.ok || !forsta.tappat) return forsta;
  await vanta(OMFRAGA_MS);
  return skicka();
}

/** Tar dealern ur listan eller tar tillbaka den. Null är ett ja: servern säger att dealern har just det läget. */
export async function bytDealerlage(id: string, urListan: boolean, val: Val = {}): Promise<Lagesfel | null> {
  const kropp: Dealerlagesfraga = { urListan };
  const svar = await fraga(`/api/dealrar/${encodeURIComponent(id)}/lage`, kropp, (ra) => (arObjekt(ra) && ra.urListan === urListan ? true : null), val);
  if (svar.ok) return null;
  return svar.tappat ? 'oklart' : felet(LAGESFEL, svar.kod);
}

/** Raderar dealern. Det går inte att ångra. */
export async function raderaDealern(id: string, val: Val = {}): Promise<Raderingsutfall> {
  const svar = await fraga(`/api/dealrar/${encodeURIComponent(id)}/radera`, {}, lasRaderad, val);
  if (svar.ok) return { lage: 'raderad', filer: svar.data.filer };
  return { lage: 'fel', fel: svar.tappat ? 'oklart' : felet(RADERINGSFEL, svar.kod) };
}

const lasRaderad = (ra: unknown): Dealerraderingssvar | null =>
  arObjekt(ra) && ra.raderad === true && Number.isSafeInteger(ra.filer) && Number(ra.filer) >= 0 ? { raderad: true, filer: Number(ra.filer) } : null;
