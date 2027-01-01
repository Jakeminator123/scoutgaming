// En påhittad filmdealer med fyra direktiv, så att studions tagningsplan har något att visa på den egna datorn. Den har inga
// filmer, ingen person och ingen bild.
import { transaktion } from '@scout/grund-databas';
import { SKON } from '@scout/innehall-rorelser/paket/graf';
import type { Stamning } from '@scout/spel-blackjack/kontrakt/onskan';
import { medPool } from './konton.ts';
import type { Igang } from './spelen.ts';

/** Id:t är fast, så att en körning till hittar samma dealer. */
export const FILMDEALER = { id: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f911', slug: 'provdealer-film', namn: 'Provdealer på film' } as const;

const VILAN = 'A1';
/** Där handen byter grepp om kortet, mitt i varje giv. */
const BYTET = 'A2M';
/**
 * Ett direktiv per kort. Korten finns i dagens lista: byts ett ankare syns direktivet inte, och klickprovet faller. Stämningarna är
 * spelets, annars nekar rutten för klippval direktivet när det sparas igen som det är.
 */
export const DIREKTIVEN = [
  {
    handling: 'vila', plats: null, hand: null, kort: null, fran: VILAN, till: VILAN,
    beskrivning: 'Står rakt med händerna på bordet och andas lugnt.', stamning: 'lugn', lugn: true,
  },
  {
    handling: 'ge-kort', plats: 1, hand: 1, kort: 1, fran: SKON, till: SKON,
    beskrivning: 'Lägger kortet mjukt och tittar upp mot spelaren.', stamning: 'glad', lugn: false,
  },
  {
    handling: 'vand-kort', plats: null, hand: null, kort: null, fran: VILAN, till: VILAN,
    beskrivning: 'Väntar ett ögonblick och vänder kortet i en enda rörelse.', stamning: 'allvarlig', lugn: false,
  },
  {
    // Ligger inne i varje giv och filmas aldrig för sig.
    handling: 'dra-kort', plats: null, hand: null, kort: null, fran: SKON, till: BYTET,
    beskrivning: 'Drar kortet rakt ut ur skon utan att lyfta handen.', stamning: null, lugn: false,
  },
] as const satisfies readonly ({ readonly stamning: Stamning | null } & Readonly<Record<string, unknown>>)[];

/** Går att köra om. Det som redan står på ett kort skrivs aldrig över. */
export async function laggInFilmdealern({ databas }: Pick<Igang, 'databas'>): Promise<void> {
  await medPool(databas.studio, databas.ca, (pool) => transaktion(pool, async (tx) => {
    await tx.query(
      "INSERT INTO studio.dealers (id, slug, label, kind, status) VALUES ($1, $2, $3, 'film', 'draft') ON CONFLICT (id) DO NOTHING",
      [FILMDEALER.id, FILMDEALER.slug, FILMDEALER.namn],
    );
    for (const { handling, plats, hand, kort, fran, till, beskrivning, stamning, lugn } of DIREKTIVEN) {
      await tx.query(
        `INSERT INTO studio.clip_cards (dealer_id, action, seat, hand, card, start_anchor, end_anchor, description, mood, calm)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT ON CONSTRAINT clip_cards_one_per_card DO NOTHING`,
        [FILMDEALER.id, handling, plats, hand, kort, fran, till, beskrivning, stamning, lugn],
      );
    }
  }));
}
