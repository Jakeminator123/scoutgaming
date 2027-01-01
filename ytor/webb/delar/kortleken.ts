// Kontrollera kortleken, lika för chefen och bolaget: spelet och bordet ur databasen, valet ur adressen och raderna som visas.
import type { BolagsAktor, ScoutAktor } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { arBordsId } from '@scout/grund-ingress';
import { lasBolagetsSpel } from '@scout/grund-publicering';
import { lasBordForSpel } from '@scout/grund-spelbord/uppslag';
import type { Skobevissvar, Skoredovisning } from '@scout/spel-blackjack/kontrakt/skoredovisning';
import { kortleken as ord } from '../texter/kortleken.ts';
import { type Kortleksyta, kortleksvag } from './spelservern.ts';

/** bordId är null tills spelet har ett bord. Då har ingen spelat än. */
export type Spelbordet = { spel: { namn: string; adress: string }; bordId: string | null };

/** null: bolaget har inget sådant spel. Anroparen har prövat bolaget i samma transaktion. */
export async function lasSpelbordet(tx: Tx, aktor: BolagsAktor | ScoutAktor, bolagId: string, adress: string): Promise<Spelbordet | null> {
  const spel = (await lasBolagetsSpel(tx, aktor, bolagId)).find((ett) => ett.adress === adress);
  if (!spel) return null;
  const bord = await lasBordForSpel(tx, spel.id);
  return { spel: { namn: spel.namn, adress: spel.adress }, bordId: bord?.bordId ?? null };
}

/** Kortleken i adressen. Ett trasigt id är ingen vald, och listan visas ändå. */
export function valdSko(sok: URLSearchParams): string | null {
  const sko = sok.get('sko');
  return arBordsId(sko) ? sko : null;
}

/** Filen som går att räkna efter. Webbläsaren hämtar den genom proxyn, och spelservern prövar rätten igen. */
export const underlagsvag = (yta: Kortleksyta, bordId: string, skoId: string): string => kortleksvag(yta, bordId, skoId);

/** Svaret för den valda kortleken. Bolaget hör av sig till Scout, chefen till utvecklaren. */
export const svarsord = (yta: Kortleksyta, status: Skoredovisning['status']): string =>
  (status === 'failed' ? ord.svar.failed[yta] : ord.svar[status]);

/** stangd är null för kortleken som används nu. Den går inte att kontrollera, och har ingen fil. */
export type Kortleksrad = { id: string; oppnad: string; stangd: string | null; kod: string; kontrollera: boolean };

/** I spelserverns ordning, nyast först. */
export function kortleksrader({ skor }: Skobevissvar): readonly Kortleksrad[] {
  return skor.map(({ skoId, commitment, oppnad, stangd }) => ({
    id: skoId,
    oppnad: KLOCKA.format(oppnad),
    stangd: stangd === null ? null : KLOCKA.format(stangd),
    kod: commitment,
    kontrollera: stangd !== null,
  }));
}

/** Svensk tid, också när servern går i en annan. */
const KLOCKA = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Stockholm' });
