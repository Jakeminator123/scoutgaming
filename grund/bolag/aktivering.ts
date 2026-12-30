// Välj lösenord med länk och aktivera medlemskapen, i en transaktion.
import { randomUUID } from 'node:crypto';
import { type App, type Lankaktor, type Svar, valjMedLank, type Yta } from '@scout/grund-konton';
import { skrivJournal } from './journal.ts';
import { aktiveraMedlemskap } from './medlemmar.ts';

const YTOR: readonly Yta[] = ['scout', 'operator', 'player'];

/**
 * Den enda vägen att välja lösenord med länk, för alla konton. Kontots öppna inbjudningar aktiveras i samma transaktion
 * som länken och lösenordet. Inget bolagslås tas: ett bolag kan bara få fler aktiva av det, aldrig färre.
 */
export function valjLosenord(app: App, u: { nyckel: string; losenord: string; begaran: Request }): Promise<Svar> {
  return valjMedLank(app, { ...u, ytor: YTOR }, async (tx, { id }) => {
    const aktor: Lankaktor = { slag: 'lank', kontoId: id, begaran: randomUUID() };
    for (const { operatorId, fore, efter } of await aktiveraMedlemskap(tx, id)) {
      await skrivJournal(tx, {
        operatorId, aktor, handling: 'member.activated', slag: 'member', id, fore, efter, detalj: {}, requestId: aktor.begaran,
      });
    }
  });
}
