// Varför ett bolag inte går att ta bort. Orden är också felkoderna från rutten ta-bort, och de står i delar/skicka.ts.
//
// Borttagningen går inte att ångra, och bolagets egna spelare kan bara spela där. Ett saldo på ett konto som inte är stängt
// hade därför blivit låst för alltid. Ett stängt konto har varken en reservation eller en öppen hand: det kräver plånboken.
// Bolaget ska vara stängt först, för i ett stängt bolag nekar databasen nya konton.
import { type Bolag, kravBehorighet, type ScoutAktor } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { kontonamn } from '@scout/grund-konton';
import { type Lista, spelarlista, type Spelarrad } from '@scout/grund-planbok/rapport';
import { utanEpost } from '../konton/spelare.ts';

export type Bolagshinder = 'bolaget_oppet' | 'har_spelare';
/**
 * Spelarna vars konto inte är stängt. fler: listan är kapad, så antal är det minsta det kan vara. spelare är de första, och
 * namn är null när kontot inte gick att läsa.
 */
export type Kvar = { antal: number; fler: boolean; spelare: readonly { id: string; namn: string | null }[] };
const FLEST_NAMN = 10;

/** En kapad lista räknas som har_spelare: den säger inget om dem som inte kom med. */
export function bolagshinder(bolag: Pick<Bolag, 'lage'>, spelarna: Lista<Pick<Spelarrad, 'status'>>): Bolagshinder | null {
  if (bolag.lage !== 'suspended') return 'bolaget_oppet';
  return spelarna.fler || spelarna.rader.some(({ status }) => status !== 'closed') ? 'har_spelare' : null;
}

/** Går under bolagets lås, alltså i en skrivande transaktion. bolag är raden som den står under låset. kvar finns bara vid har_spelare. */
export async function lasBolagshinder(tx: Tx, aktor: ScoutAktor, bolag: Bolag): Promise<{ hinder: Bolagshinder | null; kvar: Kvar | null }> {
  const bevis = await kravBehorighet(tx, aktor, bolag.id, 'spelare.lasa');
  const spelarna = await spelarlista(tx, bevis);
  const hinder = bolagshinder(bolag, spelarna);
  if (hinder !== 'har_spelare') return { hinder, kvar: null };
  const oppna = spelarna.rader.filter(({ status }) => status !== 'closed');
  const forsta = oppna.slice(0, FLEST_NAMN).map(({ id }) => id);
  const konton = await kontonamn(tx, bevis, forsta);
  const spelare = forsta.map((id) => {
    const konto = konton.get(id);
    return { id, namn: konto ? utanEpost(konto.visningsnamn) : null };
  });
  return { hinder, kvar: { antal: oppna.length, fler: spelarna.fler, spelare } };
}
