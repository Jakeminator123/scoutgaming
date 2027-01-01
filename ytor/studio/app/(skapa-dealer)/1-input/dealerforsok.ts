// Vad som händer bakom Ny filmdealer och Knyt en dealer, utan React. Servern avgör allt. Bara ett ja med samma id är klart.
//
// Namnet går till servern och ingen annanstans: inte i ett fel, en adress eller en logg.
import { renatNamn } from '@scout/innehall-personer/kontroll';
import type { Nydealerfraga } from '../../../dealerrutter.ts';
import { arObjekt, posta } from '../../../delar/posta.ts';
import type { Knytfraga } from '../../../dockrutter.ts';
import { ettITaget, type Personfel } from './personforsok.ts';

/** personens_namn: en person i listan heter så. Dess mening står i nyDealer.film. De andra är desamma som för en person, i personer.fel. */
export type Dealerfel = Extract<Personfel, 'namnet' | 'utloggad' | 'nekad' | 'oklart' | 'gick_inte'> | 'personens_namn';
/** pagar: ett annat tryck håller redan på, och det är det som får svaret. */
export type Dealerutfall = { lage: 'klar'; id: string } | { lage: 'fel'; fel: Dealerfel } | { lage: 'pagar' };

const TID = 20_000;

/**
 * En ny filmdealer. Varje namn får ett eget id, som är kvar tills servern har sagt ja: tappas svaret skickas samma id igen, och då
 * blir det ändå bara en dealer. Efter ett ja får samma namn ett nytt id, för två dealrar får heta lika.
 */
export function skapaNyFilmdealer({ hamta = fetch, nyttId = () => crypto.randomUUID() }: { hamta?: typeof fetch; nyttId?: () => string } = {}) {
  const idn = new Map<string, string>();
  return ettITaget(async (skrivet: string): Promise<Dealerutfall> => {
    const namn = renatNamn(skrivet);
    if (namn === null) return { lage: 'fel', fel: 'namnet' };
    const id = idn.get(namn) ?? nyttId();
    idn.set(namn, id);
    const fraga: Nydealerfraga = { id, namn, slag: 'film' };
    const svar = await posta('/api/dealrar', fraga, (ra) => (lasId(ra) === id ? id : null), { tid: TID, hamta });
    if (!svar.ok) return { lage: 'fel', fel: svar.tappat ? 'oklart' : felet(svar.kod) };
    idn.delete(namn);
    return { lage: 'klar', id };
  });
}

/**
 * gor-klart: kontrollen av dockan eller läsningen av filmen är inte klar, så servern vet inte om filen blir dealerns. annan: dealern
 * har redan en annan person, eller en fil som hör till någon annan.
 */
export type Knytfel = 'utloggad' | 'nekad' | 'samtycke' | 'gor-klart' | 'annan' | 'borta' | 'oklart' | 'gick_inte';
export type Knytutfall = { lage: 'klar' } | { lage: 'fel'; fel: Knytfel } | { lage: 'pagar' };

const KNYTFEL_FOR_KOD: Readonly<Record<string, Knytfel>> = {
  ej_inloggad: 'utloggad',
  nekad: 'nekad',
  samtycke_saknas: 'samtycke',
  person_raderas: 'samtycke',
  raderad: 'samtycke',
  inaktuell: 'gor-klart',
  annan_person: 'annan',
  saknas: 'borta',
};

/** Ger en dealer sin person i efterhand. Samma fråga igen ändrar inget. */
export function skapaKnytning(personId: string, { hamta = fetch }: { hamta?: typeof fetch } = {}) {
  const fraga: Knytfraga = { person: personId };
  return ettITaget(async (dealerId: string): Promise<Knytutfall> => {
    const svar = await posta(`/api/dealrar/${encodeURIComponent(dealerId)}/person`, fraga, (ra) => (lasId(ra) === dealerId ? dealerId : null), { tid: TID, hamta });
    if (svar.ok) return { lage: 'klar' };
    if (svar.tappat) return { lage: 'fel', fel: 'oklart' };
    const kod = svar.kod ?? '';
    return { lage: 'fel', fel: Object.hasOwn(KNYTFEL_FOR_KOD, kod) ? KNYTFEL_FOR_KOD[kod]! : 'gick_inte' };
  });
}

const felet = (kod: string | null): Dealerfel =>
  kod === 'ej_inloggad' ? 'utloggad' : kod === 'nekad' || kod === 'personens_namn' ? kod : 'gick_inte';

/** Id:t ur { dealer: { id } }. null för allt annat. */
const lasId = (ra: unknown): string | null => (arObjekt(ra) && arObjekt(ra.dealer) && typeof ra.dealer.id === 'string' ? ra.dealer.id : null);
