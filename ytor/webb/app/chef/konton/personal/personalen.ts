// Scouts personal på servern: läsningen till sidan, och inbjudan från rutten. Brevet skickas efter commit, och länken står
// bara i brevet.
import type { Tx } from '@scout/grund-databas';
import { skrivJournal } from '@scout/grund-bolag';
import { bjudInScout, lasOmAktor, lasScoutkonton, type Mejl, type ScoutAktor, type Svar, svar } from '@scout/grund-konton';
import { maskeraEpost } from '@scout/grund-konton/regler';
import { mejl } from '../../../../miljo.ts';
import { personal } from '../../../../texter/chef/personal.ts';

/** epost är maskerad. vantar: personen har inte valt lösenord än. */
export type Person = { id: string; namn: string; epost: string | null; vantar: boolean; du: boolean };
type Scoutkonto = Awaited<ReturnType<typeof lasScoutkonton>>[number];

/** Namnet som grund/konton ger ett inbjudet konto. Ingen kan välja ett eget än, så då visas den maskerade adressen. */
const NAMNLOS = 'Inbjuden';

/** Sidan läser i en ny transaktion, och där är kontot inte läst än. lasScoutkonton kräver att det är det. */
export async function lasPersonalen(tx: Tx, aktor: ScoutAktor): Promise<readonly Person[]> {
  await lasOmAktor(tx, aktor);
  return somPersoner(await lasScoutkonton(tx, aktor), aktor.kontoId);
}

/** lasScoutkonton ger hela adressen. Den stannar här: allt som sidan får kommer ur det här svaret. jag är kontot som tittar. */
export function somPersoner(konton: readonly Scoutkonto[], jag: string): readonly Person[] {
  return konton.map(({ id, visningsnamn, klart, epost: hel }) => {
    const likaNamn = konton.flatMap((en) => (en.id !== id && en.visningsnamn === visningsnamn && en.epost !== null ? [en.epost] : []));
    const epost = hel === null ? null : maskera(hel, likaNamn);
    return { id, namn: visningsnamn === NAMNLOS ? (epost ?? personal.utanNamn) : visningsnamn, epost, vantar: !klart, du: id === jag };
  });
}

/**
 * Masken ur grund/konton. Skulle någon med samma namn få samma mask visas mer av början, tills raderna skiljer sig åt:
 * ka***@ och ko***@. Annars kan chefen ta bort fel person.
 */
function maskera(hel: string, andra: readonly string[]): string {
  const mask = maskeraEpost(hel);
  const lika = andra.filter((en) => maskeraEpost(en) === mask);
  if (lika.length === 0) return mask;
  const snabela = hel.lastIndexOf('@');
  let langd = 1;
  while (langd < snabela && lika.some((en) => en.startsWith(hel.slice(0, langd)))) langd += 1;
  return `${hel.slice(0, langd)}***${hel.slice(snabela)}`;
}

/** Rollen är alltid administratör, den enda som går att dela ut. Ett mejl som inte går iväg tar inte tillbaka inbjudan. */
export async function bjudInPersonal(
  { tx, aktor }: { tx: Tx; aktor: ScoutAktor },
  epost: string,
  brevet: Mejl | null = mejl(),
): Promise<() => Promise<Svar>> {
  const brev = await bjudInScout(tx, aktor, { epost, roll: 'admin' }, skrivJournal);
  return async () => svar(200, { skickat: brevet !== null && (await brevet.skicka(brev)).skickat });
}
