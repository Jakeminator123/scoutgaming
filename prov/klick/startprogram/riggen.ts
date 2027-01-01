// Riggens rad i den egna databasen. Varje dockversion pekar på den, så utan den går ingen docka att ta emot i studion.
import { createHash } from 'node:crypto';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { RIGGNAMN } from '@scout/innehall-rigg/format';
import { sparaRigg } from '@scout/innehall-rigg/lagring';

/**
 * Samma id som dealerworkerns startinnehåll räknar (jobb/startinnehall/id.ts): --med-spel lägger in samma rigg en gång till, och
 * med ett annat id hade den nekats.
 */
function riggensId(slag: 'rigg' | 'riggfil'): string {
  const hash = createHash('sha256').update(`scout/startinnehall/${slag}/${RIGGNAMN}`).digest('hex');
  const variant = ((Number.parseInt(hash.charAt(16), 16) & 3) | 8).toString(16);
  return [hash.slice(0, 8), hash.slice(8, 12), `8${hash.slice(13, 16)}`, `${variant}${hash.slice(17, 20)}`, hash.slice(20, 32)].join('-');
}

/** Går att köra om. Poolen har rollen studio. */
export const laggInRiggen = (pool: Databaspool): Promise<void> =>
  transaktion(pool, async (tx) => void (await sparaRigg(tx, { id: riggensId('rigg'), filId: riggensId('riggfil') })));
