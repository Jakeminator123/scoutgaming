// Jobbet som gör en dockas rörelser klara köas här. Bara för servern. Rutterna gor-klara och granska anropar det,
// och ett godkännande gör det i sin egen transaktion.
import type { Las, Tx } from '@scout/grund-databas';
import { JobbFel, koa } from '@scout/grund-jobb';
import { KontoFel } from '@scout/grund-konton';
import { bakmal, FLEST_VALDA } from '@scout/innehall-dockor/bakjobb';
import { lasDockor, lasRorelselage } from '@scout/innehall-dockor/lagring';
import { dealerbevis } from '@scout/innehall-personer/lagring';
import type { Valrad } from '@scout/innehall-rorelsescheman/format';
import { lasKlippval, lasListansRorelser } from '@scout/innehall-rorelsescheman/lagring';
import { fastId } from '@scout/innehall-scener/rader';
import { kravGrind } from './app/api/filregler.ts';

/** Listan som varje docka får, samma som jobbet och Lägg ut tar. */
const LISTAN = fastId('schema', 'standard-1');

/** Rörelserna som en docka ska ha, i listans ordning. Tom när listan inte är inlagd. */
export const lasListan = (db: Las): ReturnType<typeof lasListansRorelser> => lasListansRorelser(db, LISTAN);

/**
 * Rörelserna i jobbets uppgift. Tom för hela listan, så länge dealern inte har raderat någon av dem. Annars listans utan de raderade:
 * deras filer kommer aldrig tillbaka, så jobbet hade stannat på den första. Null när ingen är kvar, för en tom uppgift betyder alla,
 * och när de är fler än jobbet tar emot: hellre ett nej än rörelser som tyst hoppas över.
 */
export function valdaRorelser(lista: readonly { readonly id: string; readonly version: number }[], val: readonly Pick<Valrad, 'klipp' | 'lage'>[]): readonly string[] | null {
  const kvar = lista.filter(({ id, version }) =>
    !val.some(({ klipp, lage }) => lage === 'raderad' && klipp.slag === 'rorelse' && klipp.id === id && klipp.version === version));
  if (kvar.length === lista.length) return [];
  return kvar.length === 0 || kvar.length > FLEST_VALDA ? null : kvar.map(({ id }) => id).sort();
}

/**
 * gar_inte: listan är tom, `valdaRorelser` ger null, eller så är versionen underkänd eller saknar den tunga filen. pagar_redan: ett
 * annat urval av rörelser görs för samma version. avbryts: någon har bett jobbet sluta, och det har inte slutat än.
 */
export type Koutfall =
  | { readonly utfall: 'koat'; readonly jobb: { readonly id: string } }
  | { readonly utfall: 'gar_inte' | 'pagar_redan' | 'avbryts' };

/** Dockan i steg 2:s lista, med sin senaste version. Allt annat ger samma saknas, så svaret säger aldrig vad dealern är. */
async function lasDockan(tx: Tx, dealerId: string): Promise<{ medPerson: boolean; version: number }> {
  const docka = (await lasDockor(tx)).find(({ id }) => id === dealerId);
  if (!docka || docka.version === null) throw new KontoFel('saknas');
  return { medPerson: docka.medPerson, version: docka.version };
}

/**
 * Köar alla rörelser som dealern inte har raderat, för dockans senaste version, eller ger jobbet som redan gör dem. Visar dockan en person krävs grinden och
 * personens ja, och jobbet bär personen. Låsen tas i ordningen person, dealer delat. Kontot läser rutten om sist.
 */
export async function koaRorelserna(tx: Tx, { dealerId, kontoId, nu }: { dealerId: string; kontoId: string; nu: Date }): Promise<Koutfall> {
  // Grinden frågar bara om dockan är en verklig person, inte vem. Före låsen: nejet säger då inget om personens ja.
  const { medPerson } = await lasDockan(tx, dealerId);
  kravGrind(medPerson ? dealerId : null);
  const bevis = await dealerbevis(tx, { dealerId, andamal: 'bygga', nu });
  // En gång till: dockan kan ha fått sin person emellan.
  kravGrind(bevis === null ? null : dealerId);

  // Versionen efter låset, annars kan en nyare ha sparats under väntan.
  const { version } = await lasDockan(tx, dealerId);
  const lista = await lasListan(tx);
  const laget = await lasRorelselage(tx, { dealerId, version, lista });
  if (lista.length === 0 || !laget?.kanGoras) return { utfall: 'gar_inte' };

  // Också efter låset: den som raderar ett klipp tar det ensamt.
  const rorelser = valdaRorelser(lista, (await lasKlippval(tx, dealerId)).val);
  if (rorelser === null) return { utfall: 'gar_inte' };

  const payload = { dealer: dealerId, version, rorelser };
  try {
    const { jobb } = await koa(tx, { typ: 'baka-rorelser', payload, bestallning: null, mal: bakmal(payload), person: bevis, efter: null, skapadAv: kontoId, nu });
    return { utfall: 'koat', jobb: { id: jobb.id } };
  } catch (fel) {
    // Kön säger de två utan att en fråga har fallit, så transaktionen går att fortsätta i.
    if (fel instanceof JobbFel && (fel.kod === 'pagar_redan' || fel.kod === 'avbryts')) return { utfall: fel.kod };
    throw fel;
  }
}
