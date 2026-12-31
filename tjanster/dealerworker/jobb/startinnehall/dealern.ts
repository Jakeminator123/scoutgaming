// Riggen och en dealer. Riggens fil är ledlistan i repot, så ingen fil skrivs. Dealern är ett utkast utan docka.
import type { Tx } from '@scout/grund-databas';
import type { Dealer } from '@scout/innehall-dockor/format';
import { skapaDealer } from '@scout/innehall-dockor/lagring';
import { RIGGNAMN } from '@scout/innehall-rigg/format';
import { sparaRigg } from '@scout/innehall-rigg/lagring';
import { fastId } from './id.ts';
import { sparaMedRad } from './rad.ts';

export const RIGG = { id: fastId('rigg', RIGGNAMN), filId: fastId('riggfil', RIGGNAMN) };

/** Ingen verklig person. Studion kan byta namnet utan att en ny körning ändrar tillbaka det. */
export const DEALERN: Dealer & { id: string } = {
  id: fastId('dealer', 'standard'), namn: 'Standarddealern', slag: 'docka', person: null, agare: 'scout',
};

export async function laggInDealern(tx: Tx): Promise<string[]> {
  return [
    await sparaMedRad('Riggen', () => sparaRigg(tx, RIGG)),
    await sparaMedRad(DEALERN.namn, async () => (await skapaDealer(tx, DEALERN)).utfall),
  ];
}
