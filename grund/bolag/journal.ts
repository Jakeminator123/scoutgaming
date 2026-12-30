// Journalen: den slutna listan över handlingar, skriva och läsa.
// Signaturer ur förberedelsen: varje funktion kastar tills delen är skriven. Del D skriver koden.
import type { Tx } from '@scout/grund-databas';
import type { Aktor, Journalskrivare } from '@scout/grund-konton';
import { BolagsFel } from './fel.ts';
import type { Handling, Journalpost } from './typer.ts';

/** En ny handling utan rad är ett typfel. account.create skrivs av 002-forsta-konto.sql. */
const HANDLINGAR: Readonly<Record<Handling, true>> = {
  'operator.created': true,
  'operator.updated': true,
  'operator.suspended': true,
  'operator.activated': true,
  'operator.removed': true,
  'member.invited': true,
  'member.added': true,
  'member.role': true,
  'member.suspended': true,
  'member.reactivated': true,
  'member.activated': true,
  'account.create': true,
  'account.invited': true,
  'account.link_sent': true,
  'account.role': true,
  'account.removed': true,
  'player.created': true,
  'player.blocked': true,
  'player.unblocked': true,
  'player.closed': true,
  'player.password': true,
  'game.created': true,
  'game.published': true,
  'game.opened': true,
  'game.paused': true,
  'game.address': true,
  'game.renamed': true,
  'game.removed': true,
  'scene.assigned': true,
  'scene.revoked': true,
  'person.erased': true,
};

export const JOURNALHANDLINGAR: readonly Handling[] = Object.freeze(Object.keys(HANDLINGAR) as Handling[]);

/** En okänd handling kastar. */
export const skrivJournal: Journalskrivare = (_tx, _rad) => {
  throw new BolagsFel('lagring');
};

export function lasJournal(
  _tx: Tx,
  _aktor: Aktor,
  _u: { operatorId: string | null; urval: 'allt' | 'publiceringar'; antal?: number; fore?: number },
): Promise<{ rader: readonly Journalpost[]; nasta: number | null }> {
  throw new BolagsFel('lagring');
}
