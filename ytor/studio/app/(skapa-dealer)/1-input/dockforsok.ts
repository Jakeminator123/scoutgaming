// Vad som händer bakom Ta emot en docka, utan React: kontrollen i fliken, och frågan när filen är uppe. Steg 2 ställer samma fråga
// en gång till när någon har valt handstorlek. Servern räknar om allt och avgör. Bara ett ja med samma id är klart.
//
// Namnet går till servern och ingen annanstans: inte i ett fel, en adress eller en logg.
import type { Dockprov } from '@scout/innehall-dockor/format';
import { renatNamn } from '@scout/innehall-personer/kontroll';
import { arObjekt, posta } from '../../../delar/posta.ts';
import type { Dockfraga } from '../../../dockrutter.ts';
import { taEmotDocka } from '../../../texter/docka.ts';
import { dockbesked } from '../../../texter/dockbesked.ts';
import { ettITaget } from './personforsok.ts';

/** samtycke: personens ja saknas eller gäller inte. saknas: filen finns inte, eller hör till något annat. */
export type Dockfel = 'namnet' | 'personens_namn' | 'utloggad' | 'nekad' | 'samtycke' | 'saknas' | 'oklart' | 'gick_inte';
/** pagar: ett annat tryck håller redan på, och det är det som får svaret. */
export type Dockutfall = { lage: 'klar'; dealer: string } | { lage: 'fel'; fel: Dockfel } | { lage: 'pagar' };

const TID = 20_000;
/** Steg 2, så många tecken i adressen som behövs. Bara id:n, aldrig namnet. */
export const dockadress = (dealer: string, fil: string): `/${string}` => `/2-docka?${new URLSearchParams({ dealer, fil })}`;

const FEL_FOR_KOD: Readonly<Record<string, Dockfel>> = {
  ej_inloggad: 'utloggad',
  nekad: 'nekad',
  personens_namn: 'personens_namn',
  saknas: 'saknas',
  samtycke_saknas: 'samtycke',
  person_raderas: 'samtycke',
  raderad: 'samtycke',
};

/** Skickar frågan som den är. Ett försök till med samma id ger samma dealer och samma jobb. */
export async function fragaOmDocka(fraga: Dockfraga, hamta: typeof fetch = fetch): Promise<Exclude<Dockutfall, { lage: 'pagar' }>> {
  const svar = await posta('/api/dockor', fraga, (ra) => (lasDealer(ra) === fraga.id ? fraga.id : null), { tid: TID, hamta });
  if (svar.ok) return { lage: 'klar', dealer: svar.data };
  if (svar.tappat) return { lage: 'fel', fel: 'oklart' };
  const kod = svar.kod ?? '';
  return { lage: 'fel', fel: Object.hasOwn(FEL_FOR_KOD, kod) ? FEL_FOR_KOD[kod]! : 'gick_inte' };
}

/**
 * En ny docka. Varje fråga får ett eget id, som är kvar tills servern har sagt ja: tappas svaret skickas samma id igen, och då
 * blir det ändå bara en dealer. Storleken väljs först på steg 2, när jobbet har mätt händerna.
 */
export function skapaDockforsok({ hamta = fetch, nyttId = () => crypto.randomUUID() }: { hamta?: typeof fetch; nyttId?: () => string } = {}) {
  const idn = new Map<string, string>();
  return ettITaget(async (val: Omit<Dockfraga, 'id' | 'handprofil'>): Promise<Exclude<Dockutfall, { lage: 'pagar' }>> => {
    const namn = renatNamn(val.namn);
    if (namn === null) return { lage: 'fel', fel: 'namnet' };
    const nyckel = JSON.stringify([namn, val.fil, val.person, val.bilder]);
    const id = idn.get(nyckel) ?? nyttId();
    idn.set(nyckel, id);
    const utfall = await fragaOmDocka({ id, namn, fil: val.fil, person: val.person, bilder: val.bilder, handprofil: null }, hamta);
    if (utfall.lage === 'klar') idn.delete(nyckel);
    return utfall;
  });
}

const lasDealer = (ra: unknown): string | null =>
  arObjekt(ra) && arObjekt(ra.dealer) && typeof ra.dealer.id === 'string' && arObjekt(ra.jobb) && typeof ra.jobb.id === 'string' ? ra.dealer.id : null;

// Kontrollen i fliken ----------------------------------------------------------------------------------------------------

/** meningar är tomma när dockan är utan brister. En nekad fil går inte att skicka. valjSen: en storlek ska väljas, men på steg 2. */
export type Flikprov = { nekad: boolean; meningar: readonly string[]; valjSen: boolean };

const nekat = (mening: string): Flikprov => ({ nekad: true, meningar: [mening], valjSen: false });
export const meningarna = (prov: Dockprov): Flikprov =>
  prov.lage === 'nekad'
    ? nekat(dockbesked[prov.brist])
    : { nekad: false, meningar: prov.brister.map((brist) => dockbesked[brist]), valjSen: prov.brister.includes('handstorlek') };

/** Samma kontroll som jobbet gör, och den hämtas först nu. Kastar aldrig: ett fel kan bära filens namn. */
export async function provaIFliken(
  fil: Blob,
  ladda: () => Promise<{ provaDockfil(fil: Uint8Array): Dockprov }> = () => import('@scout/innehall-dockor/kontroll'),
): Promise<Flikprov> {
  const kontrollen = await ladda().catch(() => null);
  if (kontrollen === null) return nekat(taEmotDocka.ingenKontroll);
  // Filen kan ha flyttats eller ändrats sedan den valdes.
  const innehall = await fil.arrayBuffer().catch(() => null);
  return innehall === null ? nekat(dockbesked.olaslig) : meningarna(kontrollen.provaDockfil(new Uint8Array(innehall)));
}
