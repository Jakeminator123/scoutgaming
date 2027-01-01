// Vad som händer bakom Ny person och Samtycket är lämnat, utan React. Servern avgör allt. Bara ett ja i rätt form är klart.
//
// Namnet går till servern och ingen annanstans: inte i ett fel, en adress eller en logg.
import { renatNamn } from '@scout/innehall-personer/kontroll';
import { SAMTYCKESTEXT } from '@scout/innehall-personer/samtyckestext';
import { arObjekt, posta, type Postsvar } from '../../../delar/posta.ts';
import type { NyPersonfraga, Samtyckesfraga } from '../../../personrutter.ts';

/** inaktuell: texten på skärmen är inte serverns längre. borta: personen raderas, är raderad eller finns inte. */
export type Personfel = 'namnet' | 'utloggad' | 'nekad' | 'inaktuell' | 'borta' | 'oklart' | 'gick_inte';
/** pagar: ett annat tryck håller redan på, och det är det som får svaret. */
export type Personutfall = { lage: 'klar' } | { lage: 'fel'; fel: Personfel } | { lage: 'pagar' };

const TID = 20_000;

const FEL_FOR_KOD: Readonly<Record<string, Personfel>> = {
  ej_inloggad: 'utloggad',
  nekad: 'nekad',
  inaktuell: 'inaktuell',
  saknas: 'borta',
  person_raderas: 'borta',
  raderad: 'borta',
};

/**
 * En ny person. Varje namn får ett eget id, som är kvar tills servern har sagt ja: tappas svaret skickas samma id igen, och då
 * blir det ändå bara en person. Efter ett ja får samma namn ett nytt id, för två personer får heta lika.
 */
export function skapaNyPerson({ hamta = fetch, nyttId = () => crypto.randomUUID() }: { hamta?: typeof fetch; nyttId?: () => string } = {}) {
  const idn = new Map<string, string>();
  return ettITaget(async (skrivet: string): Promise<Personutfall> => {
    const namn = renatNamn(skrivet);
    if (namn === null) return { lage: 'fel', fel: 'namnet' };
    const id = idn.get(namn) ?? nyttId();
    idn.set(namn, id);
    const fraga: NyPersonfraga = { id, namn };
    const svar = await posta('/api/personer', fraga, (ra) => (lasId(ra, 'person') === id ? id : null), { tid: TID, hamta });
    if (svar.ok) idn.delete(namn);
    return utfallet(svar);
  });
}

/** Personens ja till texten som står i den här filens SAMTYCKESTEXT. Ett försök till ger samma samtycke. */
export function skapaSamtycke(personId: string, { hamta = fetch }: { hamta?: typeof fetch } = {}) {
  const fraga: Samtyckesfraga = { textversion: SAMTYCKESTEXT.version };
  return ettITaget(async (): Promise<Personutfall> =>
    utfallet(await posta(`/api/personer/${encodeURIComponent(personId)}/samtycke`, fraga, (ra) => lasId(ra, 'samtycke'), { tid: TID, hamta })));
}

/** Ett tryck till medan svaret väntas gör ingenting. Behåll funktionen mellan ritningarna, annars börjar den om. */
export function ettITaget<A extends unknown[], U>(gor: (...a: A) => Promise<U>): (...a: A) => Promise<U | { lage: 'pagar' }> {
  let pagar = false;
  return async (...a) => {
    if (pagar) return { lage: 'pagar' };
    pagar = true;
    try {
      return await gor(...a);
    } finally {
      pagar = false;
    }
  };
}

function utfallet(svar: Postsvar<string>): Personutfall {
  if (svar.ok) return { lage: 'klar' };
  if (svar.tappat) return { lage: 'fel', fel: 'oklart' };
  const kod = svar.kod ?? '';
  return { lage: 'fel', fel: Object.hasOwn(FEL_FOR_KOD, kod) ? FEL_FOR_KOD[kod]! : 'gick_inte' };
}

/** Id:t ur { person: { id } } eller { samtycke: { id } }. null för allt annat. */
function lasId(ra: unknown, vad: 'person' | 'samtycke'): string | null {
  const del = arObjekt(ra) ? ra[vad] : null;
  return arObjekt(del) && typeof del.id === 'string' ? del.id : null;
}
