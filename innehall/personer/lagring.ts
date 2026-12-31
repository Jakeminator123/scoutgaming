// Låsen för en person och en dealer. Bara för servern.
//
// Det är samma lås som spärrarna i grund/databas/schema/062-person.sql tar, så kod och spärrar väntar på varandra. Den som
// sparar något om personen eller dealern tar låset delat. Den som ändrar det som de andra räknar med tar det ensamt.
// Ordningen är bolag, person, dealer. Den håller anroparen själv, annars kan två vänta på varandra.
import { Lagringsfel, SakertFel, type Tx } from '@scout/grund-databas';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Klass 10 är en person och klass 11 en dealer. */
async function taLas(tx: Tx, klass: 10 | 11, id: string, lage: 'ensamt' | 'delat'): Promise<void> {
  // En läsande transaktion är en ögonblicksbild. Efter väntan hade den ändå visat det som gällde före.
  if (tx.lage !== 'skriv') throw new Lagringsfel('ogiltig_transaktion');
  if (!UUID.test(id)) throw new SakertFel('ogiltigt', 422);
  // Hashen räknas på texten, och databasen skriver ett uuid i gemener. Versaler hade gett ett annat lås.
  await tx.query(`SELECT pg_advisory_xact_lock${lage === 'delat' ? '_shared' : ''}(${klass}, hashtext($1))`, [id.toLowerCase()]);
}

/**
 * Personens lås, till transaktionens slut. Tas efter bolagets och före dealerns. Läs personen i en egen fråga efteråt.
 * En läsande transaktion ger felet ogiltig_transaktion, och ett id som inte är ett uuid ger ogiltigt.
 */
export async function taPersonlas(tx: Tx, personId: string, lage: 'ensamt' | 'delat'): Promise<void> {
  await taLas(tx, 10, personId, lage);
}

/** Dealerns lås. Som `taPersonlas`, men tas sist: efter bolagets och personens. */
export async function taDealerlas(tx: Tx, dealerId: string, lage: 'ensamt' | 'delat'): Promise<void> {
  await taLas(tx, 11, dealerId, lage);
}
