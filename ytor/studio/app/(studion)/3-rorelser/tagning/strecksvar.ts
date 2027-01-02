// Frågorna till servern om en tagning som redan finns: spara strecken, och radera. Utan React. Servern avgör allt.
import type { Klippnamn } from '@scout/innehall-filmklipp/lagring';
import { arObjekt, posta, type Postsvar } from '../../../../delar/posta.ts';
import type { Raderingsfraga, Snittfraga } from '../../../../tagningsrutter.ts';

/**
 * inaktuell: någon annan har sparat strecken sedan sidan ritades. borta: tagningen finns inte längre. ryms_inte: följden går inte
 * att lägga ut på filmen. oklart: ingen vet om servern gjorde det.
 */
export type Streckfel = 'inaktuell' | 'borta' | 'ryms_inte' | 'utloggad' | 'nekad' | 'samtycke' | 'oklart' | 'gick_inte';
export type Streckutfall = { lage: 'sparad'; version: number } | { lage: 'fel'; fel: Streckfel };
export type Raderingsutfall = { lage: 'raderad' } | { lage: 'anvands'; klipp: readonly Klippnamn[] } | { lage: 'fel'; fel: Streckfel };

export const TID = 20_000;
const FEL_FOR_KOD: Readonly<Record<string, Streckfel>> = {
  ej_inloggad: 'utloggad', nekad: 'nekad', samtycke_saknas: 'samtycke', person_raderas: 'samtycke', raderad: 'samtycke',
  saknas: 'borta', inaktuell: 'inaktuell', ogiltig_data: 'ryms_inte',
};

/** Samma fråga ger samma svar, så ett tappat svar frågas om en gång av sig självt. */
export async function tvaGanger<T>(skicka: () => Promise<Postsvar<T>>): Promise<Postsvar<T>> {
  const svar = await skicka();
  return !svar.ok && svar.tappat ? skicka() : svar;
}
const felet = ({ kod, tappat }: { kod: string | null; tappat: boolean }): { lage: 'fel'; fel: Streckfel } =>
  ({ lage: 'fel', fel: tappat ? 'oklart' : kod !== null && Object.hasOwn(FEL_FOR_KOD, kod) ? FEL_FOR_KOD[kod]! : 'gick_inte' });
export const vagen = (id: string, sist: 'snitt' | 'klipp' | 'radera'): `/${string}` => `/api/tagningar/${encodeURIComponent(id)}/${sist}`;

/** Sparar strecken som de står, eller lägger ut de första efter det som dealern gör. */
export async function sparaStrecken(id: string, fraga: Snittfraga, hamta: typeof fetch = fetch): Promise<Streckutfall> {
  const las = (ra: unknown): number | null => (arObjekt(ra) && Number.isSafeInteger(ra.version) ? Number(ra.version) : null);
  const svar = await tvaGanger(() => posta(vagen(id, 'snitt'), fraga, las, { metod: 'PUT', tid: TID, hamta }));
  return svar.ok ? { lage: 'sparad', version: svar.data } : felet(svar);
}

/** Raderar tagningen. Servern prövar klippen igen, och ett nej bär dem som använder den nu. */
export async function raderaTagningen(id: string, dealer: string, hamta: typeof fetch = fetch): Promise<Raderingsutfall> {
  const fraga: Raderingsfraga = { dealer };
  let klipp: readonly Klippnamn[] | null = null;
  const svar = await tvaGanger(() => posta(vagen(id, 'radera'), fraga, (ra) => (arObjekt(ra) && ra.borttagen === true ? true : null), {
    tid: TID,
    hamta,
    nej: (_status, kropp) => {
      klipp = arObjekt(kropp) && kropp.kod === 'anvands' && Array.isArray(kropp.klipp) ? (kropp.klipp as readonly Klippnamn[]) : null;
    },
  }));
  if (svar.ok) return { lage: 'raderad' };
  return klipp === null ? felet(svar) : { lage: 'anvands', klipp };
}
