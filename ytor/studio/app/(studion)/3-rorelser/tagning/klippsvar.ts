// Frågan till servern om att göra klippen ur en tagning. Utan React. Servern avgör allt.
import { arObjekt, posta } from '../../../../delar/posta.ts';
import type { Kapning } from '../../../../tagningen.ts';
import type { Klippfraga } from '../../../../tagningsrutter.ts';
import { TID, tvaGanger, vagen } from './strecksvar.ts';

/**
 * inaktuell: någon annan har sparat strecken sedan sidan ritades. borta: tagningen finns inte längre. hinder: den går inte att göra
 * klipp av. pagar: klippen görs redan, ur äldre streck. oklart: ingen vet om servern tog emot frågan.
 */
export type Klippfel = 'inaktuell' | 'borta' | 'hinder' | 'pagar' | 'utloggad' | 'nekad' | 'samtycke' | 'oklart' | 'gick_inte';
/** tagen: klippen görs nu, eller är redan gjorda. Vilket av dem säger servern när sidan läses om. */
export type Klipputfall = { lage: 'tagen' } | { lage: 'fel'; fel: Klippfel };

const FEL_FOR_KOD: Readonly<Record<string, Klippfel>> = {
  ej_inloggad: 'utloggad', nekad: 'nekad', samtycke_saknas: 'samtycke', person_raderas: 'samtycke', raderad: 'samtycke',
  saknas: 'borta', inaktuell: 'inaktuell', ogiltig_data: 'hinder', pagar_redan: 'pagar', avbryts: 'pagar',
};

/** Det som stod på sidan när Försök igen trycktes. Null när det förra arbetet inte lyckades: då är varje svar nytt. */
export type Forut = { readonly jobb: string; readonly rader: string } | null;
export const forutFor = ({ jobb, rader }: Kapning): Forut => (jobb?.lage === 'succeeded' ? { jobb: jobb.id, rader: JSON.stringify(rader) } : null);
/** Sant när ett nytt arbete lyckades och ändå gav samma rader. Annars hade trycket sett ut att inte göra något. */
export const ingetNytt = (forut: Forut, { jobb, rader }: Kapning): boolean =>
  forut !== null && jobb?.lage === 'succeeded' && jobb.id !== forut.jobb && JSON.stringify(rader) === forut.rader;

/** Ber servern göra klippen ur strecken som sidan visar. Samma fråga igen ger samma klipp, så ett tappat svar frågas om en gång. */
export async function gorKlippen(id: string, fraga: Klippfraga, hamta: typeof fetch = fetch): Promise<Klipputfall> {
  const las = (ra: unknown): true | null => (arObjekt(ra) && (typeof ra.jobb === 'string' || ra.klart === true) ? true : null);
  const svar = await tvaGanger(() => posta(vagen(id, 'klipp'), fraga, las, { tid: TID, hamta }));
  if (svar.ok) return { lage: 'tagen' };
  if (svar.tappat) return { lage: 'fel', fel: 'oklart' };
  return { lage: 'fel', fel: svar.kod !== null && Object.hasOwn(FEL_FOR_KOD, svar.kod) ? FEL_FOR_KOD[svar.kod]! : 'gick_inte' };
}
