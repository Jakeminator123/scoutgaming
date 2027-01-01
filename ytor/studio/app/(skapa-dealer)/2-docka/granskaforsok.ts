// Vad som händer bakom en bock, Godkänn dealern och Godkänn inte, utan React. Servern avgör allt, och bara ett ja om just den dealern
// och den versionen är klart.
import { arObjekt, posta } from '../../../delar/posta.ts';
import type { Granskafraga } from '../../../dockrutter.ts';
import { ettITaget } from '../1-input/personforsok.ts';

/**
 * samtycke: personens ja saknas eller gäller inte. inaktuell: en ny version, en rörelse i provet som har gjorts om, en
 * saknad bock, eller någon annan har redan svarat.
 * oklart: servern svarade, men inte om det sparades. inget_svar: servern gick inte att nå, eller hann inte svara.
 */
export type Granskafel = 'utloggad' | 'nekad' | 'samtycke' | 'saknas' | 'inaktuell' | 'oklart' | 'inget_svar' | 'gick_inte';
/** pagar: ett annat tryck håller redan på, och det är det som får svaret. */
export type Granskautfall = { lage: 'klar' } | { lage: 'fel'; fel: Granskafel } | { lage: 'pagar' };

const TID = 20_000;

const FEL_FOR_KOD: Readonly<Record<string, Granskafel>> = {
  ej_inloggad: 'utloggad',
  nekad: 'nekad',
  saknas: 'saknas',
  inaktuell: 'inaktuell',
  samtycke_saknas: 'samtycke',
  person_raderas: 'samtycke',
  raderad: 'samtycke',
};

/**
 * En fråga i taget för en dealer, så dubbla tryck ger en. `lasOm` ropas efter varje svar, också ett nej och ett som inte går att tyda:
 * då visar sidan det som servern har sparat, och aldrig det som någon tryckte på. Samma fråga igen ändrar inget.
 *
 * Kom inget svar fram läses sidan inte om. Utan nät hade Next annars bytt hela sidan mot webbläsarens felsida, och provet och felet
 * hade försvunnit. Det som syns kan då vara äldre än det som är sparat, tills samma tryck görs igen.
 */
export function skapaGranskning(dealer: string, lasOm: () => void, hamta: typeof fetch = fetch) {
  return ettITaget(async (fraga: Granskafraga): Promise<Exclude<Granskautfall, { lage: 'pagar' }>> => {
    const svar = await posta(
      `/api/dockor/${encodeURIComponent(dealer)}/granska`,
      fraga,
      (ra) => (arObjekt(ra) && arObjekt(ra.dealer) && ra.dealer.id === dealer && ra.version === fraga.version ? true : null),
      { tid: TID, hamta },
    );
    if (!svar.ok && svar.kod === null) return { lage: 'fel', fel: 'inget_svar' };
    lasOm();
    if (svar.ok) return { lage: 'klar' };
    if (svar.tappat) return { lage: 'fel', fel: 'oklart' };
    const kod = svar.kod ?? '';
    return { lage: 'fel', fel: Object.hasOwn(FEL_FOR_KOD, kod) ? FEL_FOR_KOD[kod]! : 'gick_inte' };
  });
}
