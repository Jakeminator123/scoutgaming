// Kroppen till provrundan: exakt fälten i provrundsrutter.ts, en hand som finns och ett steg som handen har.
import { arPost } from '@scout/innehall-bord/kontroll';
import { PROVHANDER } from '@scout/spel-blackjack/spelbord/provhand';
import type { Provrundsbegaran } from '../../../provrundsrutter.ts';

/** Stegen räknas från 1 till `antalSteg`, som i provhand. */
export function provrundan(ra: unknown): Provrundsbegaran | null {
  if (!arPost(ra) || Object.keys(ra).sort().join() !== 'hand,steg') return null;
  const { steg } = ra;
  const hand = PROVHANDER.find(({ id }) => id === ra.hand);
  if (!hand || typeof steg !== 'number' || !Number.isInteger(steg) || steg < 1 || steg > hand.antalSteg) return null;
  return { hand: hand.id, steg };
}
