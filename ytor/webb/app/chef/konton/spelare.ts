// Spelarna hos chefen: listan, en spelare och händelserna. Chefen ser alla bolags spelare, och ingen annan kommer hit.
import { kravBehorighet, lasBolag, type ScoutAktor } from '@scout/grund-bolag';
import type { Lasbevis, Tx } from '@scout/grund-databas';
import { kontonamn, sokSpelare } from '@scout/grund-konton';
import { maskeraEpost, normaliseraEpost, normaliseraNamn } from '@scout/grund-konton/regler';
import { type Journalrad, type Lista, pengajournal, spelarlista, type Spelarrad } from '@scout/grund-planbok/rapport';
import { spelaren as ord } from '../../../texter/chef/konton.ts';

/**
 * namn är null när kontot inte gick att läsa, och bolag när bolaget inte gick det. Ett borttaget bolag har kvar sitt namn.
 * inloggning är null också för den som bara loggar in med e-post: adressen lämnar aldrig servern.
 */
export type Spelaren = Spelarrad & { namn: string | null; inloggning: string | null; bolag: string | null };

/** Det mesta som sokSpelare lämnar. */
export const FLEST_TRAFFAR = 100;
const FLEST_HANDELSER = 100;
export const LANGSTA_SOKORD = 80;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Sökordet ur adressen: '' utan ord, annars högst 80 tecken. Ett styrtecken hade gett ett nej från sokSpelare. */
export function lasSokord(sok: URLSearchParams): string {
  const ord = (sok.get('sok') ?? '').normalize('NFC').replace(/\p{Cc}/gu, ' ').trim();
  return [...ord].slice(0, LANGSTA_SOKORD).join('').trim();
}

/** Utan ord: de nyaste först. Med ord: i sökningens ordning, på namnet. */
export async function lasSpelarna(tx: Tx, aktor: ScoutAktor, sokord: string): Promise<Lista<Spelaren>> {
  const bevis = await kravBehorighet(tx, aktor, null, 'spelare.lasa');
  if (sokord === '') {
    const nyaste = await spelarlista(tx, bevis);
    return { rader: await medNamn(tx, bevis, nyaste.rader), fler: nyaste.fler };
  }
  const ids = await sokSpelare(tx, aktor, { text: sokord, antal: FLEST_TRAFFAR });
  const { rader, fler } = traffarna(ids, (await spelarlista(tx, bevis, { spelarIds: ids })).rader);
  return { rader: await medNamn(tx, bevis, rader), fler };
}

/** Raderna i sökningens ordning. sokSpelare säger inte om det finns fler, så en full lista räknas som kapad. */
export function traffarna<R extends { id: string }>(ids: readonly string[], rader: readonly R[]): Lista<R> {
  const medId = new Map(rader.map((rad) => [rad.id, rad]));
  return { rader: ids.flatMap((id) => medId.get(id) ?? []), fler: ids.length >= FLEST_TRAFFAR };
}

/**
 * Raden under namnet i listan. Spelaren väljer sitt visningsnamn själv, så det kan vara en annans namn eller användarnamn.
 * null: användarnamnet är detsamma som visningsnamnet, eller kontot gick inte att läsa.
 */
export function inloggningsrad({ namn, inloggning }: Pick<Spelaren, 'namn' | 'inloggning'>): string | null {
  if (namn === null || normaliseraNamn(namn) === inloggning) return null;
  return inloggning === null ? ord.medEpost : `${ord.inloggning} ${inloggning}`;
}

/** null: 404. Ett okänt id, ett felskrivet och ett som hör till personalen ger samma svar. */
export async function lasSpelaren(tx: Tx, aktor: ScoutAktor, id: string): Promise<Spelaren | null> {
  if (!UUID.test(id)) return null;
  const bevis = await kravBehorighet(tx, aktor, null, 'spelare.lasa');
  const { rader } = await spelarlista(tx, bevis, { spelarIds: [id] });
  const [spelaren] = await medNamn(tx, bevis, rader);
  return spelaren ?? null;
}

/** De senaste gångerna saldot ändrades, nyast först. */
export async function lasHandelserna(tx: Tx, aktor: ScoutAktor, id: string): Promise<Lista<Journalrad>> {
  const bevis = await kravBehorighet(tx, aktor, null, 'spelare.lasa');
  return pengajournal(tx, bevis, { spelarId: id, antal: FLEST_HANDELSER });
}

/** En spelare väljer sitt visningsnamn själv, och kan ha skrivit sin e-postadress. En som redan är maskerad ändras inte. */
export const utanEpost = (namn: string): string => (normaliseraEpost(namn) === null ? namn : maskeraEpost(namn));

// Inre -----------------------------------------------------------------------------------------------------------

async function medNamn(tx: Tx, bevis: Lasbevis, rader: readonly Spelarrad[]): Promise<Spelaren[]> {
  if (rader.length === 0) return [];
  const konton = await kontonamn(tx, bevis, rader.map(({ id }) => id));
  const bolagen = await lasBolag(tx, rader.map(({ bolagId }) => bolagId));
  return rader.map((rad) => {
    const konto = konton.get(rad.id);
    return {
      ...rad,
      namn: konto ? utanEpost(konto.visningsnamn) : null,
      inloggning: konto?.namn ?? null,
      bolag: bolagen.get(rad.bolagId)?.namn ?? null,
    };
  });
}
