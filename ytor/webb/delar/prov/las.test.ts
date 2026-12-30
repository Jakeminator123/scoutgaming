// En läsning som går fel ger null och en rad i loggen med bara källans ord och koden.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { type Databaspool, SakertFel } from '@scout/grund-databas';
import { lasKalla } from '../las.ts';

const HEMLIGT = 'uppgift om ett bolag';

/** Svarar på start och slut, och skriver ner vad som kördes. */
function provpool(): { pool: Databaspool; satser: string[] } {
  const satser: string[] = [];
  const query = async (sql: string) => {
    satser.push(sql.split(/[\s;]/)[0]!);
    if (sql.includes('trasig')) throw Object.assign(new Error(HEMLIGT), { code: '42501', detail: HEMLIGT });
    return { command: sql, rows: [], rowCount: 0 };
  };
  const pool = { query, connect: async () => ({ query, release: () => satser.push('slut') }) } as unknown as Databaspool;
  return { pool, satser };
}
const logg = (t: TestContext) => {
  const { mock } = t.mock.method(console, 'error', () => {});
  return () => mock.calls.map(({ arguments: rad }) => rad.join(' '));
};

test('det som läses kommer tillbaka, också 0 och en tom lista, ur en egen läsande transaktion', async (t) => {
  const rader = logg(t);
  const { pool, satser } = provpool();
  assert.equal(await lasKalla('Provet', async (tx) => (tx.lage === 'las' ? 0 : 1), async () => pool), 0);
  assert.deepEqual(await lasKalla('Provet', async () => [], async () => pool), []);
  assert.deepEqual(satser, ['BEGIN', 'COMMIT', 'slut', 'BEGIN', 'COMMIT', 'slut']);
  assert.deepEqual(rader(), []);
});

test('ett fel ger null, transaktionen stängs och loggen får bara koden', async (t) => {
  const rader = logg(t);
  const { pool, satser } = provpool();
  const hamta = async () => pool;
  assert.equal(await lasKalla('Rundorna', async (tx) => tx.query(`SELECT trasig /* ${HEMLIGT} */`), hamta), null);
  assert.deepEqual(satser, ['BEGIN', 'SELECT', 'ROLLBACK', 'slut']);
  assert.equal(await lasKalla('Rundorna', async () => { throw new SakertFel('nekad', 403); }, hamta), null);
  assert.equal(await lasKalla('Rundorna', async () => { throw new TypeError(HEMLIGT); }, hamta), null);
  // Poolen går inte att få, till exempel för att en inställning saknas.
  assert.equal(await lasKalla('Rundorna', async () => 1, async () => { throw new Error(HEMLIGT); }), null);
  assert.deepEqual(rader(), [
    'Rundorna kunde inte läsas: otillganglig 42501',
    'Rundorna kunde inte läsas: nekad',
    'Rundorna kunde inte läsas: okant',
    'Rundorna kunde inte läsas: okant',
  ]);
});
