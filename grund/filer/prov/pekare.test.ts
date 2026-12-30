// Pekarna: den som sparar en ny pekare låser filens rad, och en raderad fil går inte att peka på.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import type { Slag } from '../format.ts';
import { lasFilerForPekare } from '../pekare.ts';
import { registreraFil } from '../register.ts';
import type { Fil } from '../typer.ts';
import { laggInUnderlag, medKod, nyFil, nyttId } from './hjalp-register.ts';

const RADERA = 'UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1';
const peka = (pool: Databaspool, ...filer: { id: string; slag: Slag }[]): Promise<readonly Fil[]> =>
  transaktion(pool, (tx) => lasFilerForPekare(tx, filer));

/** Två filer där den med högst id skrevs först, så att tabellens egen ordning är en annan än id-ordningen. */
async function medFiler(pool: Databaspool, studio: Databaspool): Promise<{ bild: Fil; bord: Fil }> {
  await laggInUnderlag(pool);
  const bord = nyFil({ id: nyttId(912), slag: 'bord', contentType: 'model/gltf-binary' });
  const bild = nyFil({ id: nyttId(911) });
  for (const fil of [bord, bild]) await transaktion(studio, (tx) => registreraFil(tx, fil));
  return { bild, bord };
}

async function medLas(t: TestContext) {
  const db = await nyProvdatabas(t);
  const filer = await medFiler(db.admin, db.som('studio'));
  /** Väntar tills så många står i kö på ett lås. */
  const vantar = async (antal: number): Promise<void> => {
    const sql = "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'";
    for (const slut = Date.now() + 10_000; (await db.admin.query(sql)).rows.length !== antal; await vanta(10)) {
      assert.ok(Date.now() < slut, `${antal} skulle vänta på ett lås`);
    }
  };
  return { ...filer, admin: db.admin, sparar: db.som('studio', { max: 2 }), raderar: db.som('dealerworker', { max: 1 }), vantar };
}

/** En transaktion som står öppen tills slapp() anropas. Sedan gör den det sista och sparas. */
async function oppen<T>(
  pool: Databaspool,
  arbete: (tx: Tx) => Promise<T>,
  sist: (tx: Tx) => Promise<unknown> = async () => {},
): Promise<{ klar: Promise<T>; slapp(): void }> {
  const inne = Promise.withResolvers<void>();
  const grind = Promise.withResolvers<void>();
  const klar = transaktion(pool, async (tx) => {
    const svar = await arbete(tx);
    inne.resolve();
    await grind.promise;
    await sist(tx);
    return svar;
  });
  await Promise.race([inne.promise, klar]);
  return { klar, slapp: grind.resolve };
}

test('en radering väntar på den som sparar, och två som sparar väntar inte på varandra', async (t) => {
  const { bild, admin, sparar, raderar, vantar } = await medLas(t);
  const forst = await oppen(sparar, async (tx) => {
    const [fil] = await lasFilerForPekare(tx, [bild]);
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO studio.backgrounds (label, kind, asset_id, licence, source, horizon, rotation, mirrored, blur, brightness)
       VALUES ('Bakgrund 3', 'rum', $1, 'licens-1', 'källa-1', 0, 0, false, 0, 1) RETURNING id`,
      [fil?.id],
    );
    return rows[0]?.id;
  });
  assert.deepEqual(await peka(sparar, bild), [bild], 'den andra som sparar går förbi');

  let raderad = false;
  const radering = raderar.query(RADERA, [bild.id]).then(() => (raderad = true));
  await vantar(1);
  assert.equal(raderad, false);
  forst.slapp();
  const id = await forst.klar;
  await radering;
  assert.equal((await admin.query('SELECT asset_id FROM studio.backgrounds WHERE id = $1', [id])).rows[0]?.asset_id, bild.id);
  await assert.rejects(peka(sparar, bild), medKod('saknas'));
});

test('den som sparar väntar på en påbörjad radering: ångras den går det, och är den gjord nekas det', async (t) => {
  const { bild, sparar, raderar, vantar } = await medLas(t);
  const radera = (tx: Tx): Promise<unknown> => tx.query(RADERA, [bild.id]);

  const angrad = await oppen(raderar, radera, async () => {
    throw new Error('ångrad');
  });
  const gar = peka(sparar, bild);
  await vantar(1);
  angrad.slapp();
  await assert.rejects(angrad.klar, { message: 'ångrad' });
  assert.deepEqual(await gar, [bild]);

  const gjord = await oppen(raderar, radera);
  const nekas = assert.rejects(peka(sparar, bild), medKod('saknas'));
  await vantar(1);
  gjord.slapp();
  await gjord.klar;
  await nekas;
});

test('raderna låses i id-ordning, så att den som raderar flera inte fastnar i en ring', async (t) => {
  const { bild, bord, sparar, raderar, vantar } = await medLas(t);
  const radering = await oppen(
    raderar,
    (tx) => tx.query(RADERA, [bild.id]),
    (tx) => tx.query(RADERA, [bord.id]),
  );
  const nekas = assert.rejects(peka(sparar, bord, bild), medKod('saknas'));
  // Den som sparar står på den första raden och håller inte den andra.
  await vantar(1);
  radering.slapp();
  await radering.klar;
  await nekas;
});

test('raderna kommer i den ordning de frågades, och en okänd, raderad eller av fel slag saknas', async (t) => {
  const { pool, som } = await nyPglite(t);
  const studio = som('studio');
  const { bild, bord } = await medFiler(pool, studio);
  for (const roll of ['studio', 'dealerworker'] as const) {
    assert.deepEqual(await peka(som(roll), bord, bild, bord), [bord, bild, bord], roll);
  }
  assert.deepEqual(await peka(studio), []);

  await assert.rejects(peka(studio, bild, { id: nyttId(999), slag: 'bakgrunder' }), medKod('saknas'), 'okänd');
  await assert.rejects(peka(studio, { id: bild.id, slag: 'bord' }), medKod('saknas'), 'fel slag');
  await assert.rejects(peka(studio, bild, { id: bild.id, slag: 'bord' }), medKod('saknas'), 'fel slag den andra gången');
  await assert.rejects(peka(studio, { id: 'fil-1', slag: 'bakgrunder' }), medKod('felformad'));
  for (const filer of [[bild], []]) {
    await assert.rejects(transaktion(studio, (tx) => lasFilerForPekare(tx, filer), { lage: 'las' }), medKod('ogiltigt'), 'läsande');
  }

  for (const sats of ['delete_requested_at = now()', 'deleted_at = now()']) {
    await pool.query(`UPDATE studio.assets SET ${sats} WHERE id = $1`, [bild.id]);
    await assert.rejects(peka(studio, bord, bild), medKod('saknas'), sats);
  }
  assert.deepEqual(await peka(studio, bord), [bord]);
});
