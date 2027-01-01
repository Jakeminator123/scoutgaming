// Riggen, dealern och listan över filmdealrar mot databasen. innehall/dockor och innehall/rigg får inte ha prov med en databas, så
// proven ligger här, hos den som lägger in startinnehållet. Studions rutt provas i prov/klick/startat/studion/uppladdningen.test.ts.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { type Databaspool, SakertFel, transaktion } from '@scout/grund-databas';
import { lasFilmdealrar, skapaDealer } from '@scout/innehall-dockor/lagring';
import { LEDLISTA, RIGGNAMN } from '@scout/innehall-rigg/format';
import { sparaRigg } from '@scout/innehall-rigg/lagring';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { DEALERN, RIGG } from './startinnehall/dealern.ts';

type Nydealer = Parameters<typeof skapaDealer>[1];

const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000${nr}`;
const { id: _, ...UTAN_ID } = DEALERN;
/** Samma avtryck som i innehall/rigg/figur/kvitto.ts, där det räknas i games. Kvittot har ingen dörr. */
const LEDLISTANS_AVTRYCK = '1af874c04535d4157a83d8bafa8cd3e2cc18cd58a51eeef317a8229e4b6ead54';

const medKod = (kod: string, status: number) => (fel: unknown): boolean =>
  fel instanceof SakertFel && fel.kod === kod && fel.status === status;
const OGILTIGT = medKod('ogiltigt', 422);
const INAKTUELL = medKod('inaktuell', 409);

async function start(t: TestContext) {
  const { pool, som } = await nyPglite(t);
  const dealer = (ny: Nydealer, roll: 'studio' | 'webb' | 'dealerworker' = 'studio') => transaktion(som(roll), (tx) => skapaDealer(tx, ny));
  const rigg = (ny = RIGG, roll: 'studio' | 'webb' | 'dealerworker' = 'studio') => transaktion(som(roll), (tx) => sparaRigg(tx, ny));
  return { pool, som, studio: som('studio'), dealer, rigg };
}

const dealrarna = async (pool: Databaspool) =>
  (await pool.query('SELECT id, slug, label, kind, person_id, status FROM studio.dealers ORDER BY id')).rows;
const antal = async (pool: Databaspool, tabell: 'rigs' | 'assets' | 'dealers') => (await pool.query(`SELECT FROM studio.${tabell}`)).rows.length;

test('dealern blir ett utkast utan person, och en gång till är ingen ny rad', async (t) => {
  const { pool, dealer } = await start(t);
  assert.deepEqual(await dealer(DEALERN), { id: DEALERN.id, utfall: 'ny' });
  const rad = { id: DEALERN.id, slug: `dealer-${DEALERN.id.slice(-12)}`, label: DEALERN.namn, kind: 'docka', person_id: null, status: 'draft' };
  assert.deepEqual(await dealrarna(pool), [rad]);
  assert.deepEqual(await dealer(DEALERN), { id: DEALERN.id, utfall: 'fanns' });
  // Studion har bytt namnet och godkänt dealern. Det står kvar.
  await pool.query(`UPDATE studio.dealers SET label = 'Nytt namn', status = 'ready'`);
  assert.deepEqual(await dealer(DEALERN), { id: DEALERN.id, utfall: 'fanns' });
  assert.deepEqual(await dealrarna(pool), [{ ...rad, label: 'Nytt namn', status: 'ready' }]);
});

test('utan id får dealern ett nytt, och slugen bär aldrig namnet', async (t) => {
  const { pool, dealer } = await start(t);
  const film = { ...UTAN_ID, namn: 'Provnamnet', slag: 'film' } as const;
  const [en, tva] = [await dealer(film), await dealer(film)];
  assert.deepEqual([en.utfall, tva.utfall], ['ny', 'ny']);
  const rader = await dealrarna(pool);
  assert.deepEqual(rader.map(({ id }) => id), [en.id, tva.id].sort());
  for (const { id, slug, kind } of rader) {
    assert.deepEqual([slug, kind], [`dealer-${String(id).slice(-12)}`, 'film']);
    assert.doesNotMatch(String(slug), /provnamnet/i);
  }
});

test('ett annat slag på samma id nekas, också när en annan dealer har slugen', async (t) => {
  const { pool, dealer } = await start(t);
  await dealer(DEALERN);
  await assert.rejects(dealer({ ...DEALERN, slag: 'film' }), INAKTUELL);
  // Samma tolv sista tecken, men ett annat id.
  await assert.rejects(dealer({ ...DEALERN, id: `00000000-0000-4000-8000-${DEALERN.id.slice(-12)}` }), INAKTUELL);
  assert.deepEqual((await dealrarna(pool)).map(({ id, kind }) => [id, kind]), [[DEALERN.id, 'docka']]);
});

test('en brist nekas före första frågan, och transaktionen går att fortsätta', async (t) => {
  const { pool, studio } = await start(t);
  const fel: Record<string, unknown>[] = [
    { namn: ' ' }, { namn: 'å'.repeat(121) }, { slag: 'bild' }, { person: nyttId(3001) }, { agare: 'bolag' }, { slug: 'eget' },
    { id: 'dealer' }, { id: DEALERN.id.toUpperCase() },
  ];
  await transaktion(studio, async (tx) => {
    for (const en of fel) await assert.rejects(skapaDealer(tx, { ...DEALERN, ...en } as Nydealer), OGILTIGT, JSON.stringify(en));
    for (const id of [{ id: 'rigg' }, { filId: 'fil' }]) await assert.rejects(sparaRigg(tx, { ...RIGG, ...id }), OGILTIGT);
    assert.equal((await skapaDealer(tx, DEALERN)).utfall, 'ny');
  });
  assert.deepEqual([await antal(pool, 'dealers'), await antal(pool, 'rigs'), await antal(pool, 'assets')], [1, 0, 0]);
});

test('riggen pekar på ledlistan i repot, och en gång till är ingen ny rad', async (t) => {
  const { pool, rigg } = await start(t);
  assert.deepEqual([await rigg(), await rigg()], ['ny', 'fanns']);
  const { rows: riggar } = await pool.query('SELECT id, name, joints, morphs, definition_asset_id, replaces_id FROM studio.rigs');
  assert.deepEqual(riggar, [{ id: RIGG.id, name: RIGGNAMN, joints: 46, morphs: 51, definition_asset_id: RIGG.filId, replaces_id: null }]);
  assert.equal(RIGGNAMN, `standardrigg-${LEDLISTA.version}`);
  const { rows: filer } = await pool.query('SELECT id, kind, store, path, sha256, content_type, person_id FROM studio.assets');
  assert.deepEqual(filer, [{
    id: RIGG.filId, kind: 'rigg', store: 'repo', path: `innehall/rigg/leder.json@${LEDLISTA.version}`, sha256: LEDLISTANS_AVTRYCK,
    content_type: 'application/json', person_id: null,
  }]);
});

test('samma rigg med ett annat id, eller en annan ledlista på samma version, nekas', async (t) => {
  const { pool, rigg } = await start(t);
  await rigg();
  await assert.rejects(rigg({ ...RIGG, id: nyttId(3002) }), INAKTUELL, 'riggens id');
  await assert.rejects(rigg({ ...RIGG, filId: nyttId(3003) }), INAKTUELL, 'filens id');
  assert.deepEqual([await antal(pool, 'rigs'), await antal(pool, 'assets')], [1, 1]);

  // Som om ledlistan hade ändrats utan ett nytt nummer: raderna i databasen är de gamla.
  const { pool: gammal, rigg: igen } = await start(t);
  await gammal.query(
    `INSERT INTO studio.assets (id, kind, store, path, sha256, bytes, content_type) VALUES ($1, 'rigg', 'repo', $2, $3, 1, 'application/json')`,
    [RIGG.filId, `innehall/rigg/leder.json@${LEDLISTA.version}`, 'a'.repeat(64)],
  );
  await assert.rejects(igen(), INAKTUELL, 'filens avtryck');
  assert.equal(await antal(gammal, 'rigs'), 0);

  // Filen är rätt, men riggens rad har andra tal.
  const { pool: annan, rigg: tredje } = await start(t);
  await tredje();
  await annan.query(`ALTER TABLE studio.rigs DISABLE TRIGGER USER; UPDATE studio.rigs SET morphs = 50; ALTER TABLE studio.rigs ENABLE TRIGGER USER`);
  await assert.rejects(tredje(), INAKTUELL, 'antalet former');
});

test('bara rollen studio lägger in en dealer och en rigg', async (t) => {
  const { pool, dealer, rigg } = await start(t);
  // Databasens kod för en rätt som saknas. Dealerworkern får skriva filens rad, men den rullas tillbaka med riggens.
  const nekad = { code: '42501' };
  for (const roll of ['webb', 'dealerworker'] as const) {
    await assert.rejects(dealer(DEALERN, roll), nekad, `dealern som ${roll}`);
    await assert.rejects(rigg(RIGG, roll), nekad, `riggen som ${roll}`);
  }
  assert.deepEqual([await antal(pool, 'dealers'), await antal(pool, 'rigs'), await antal(pool, 'assets')], [0, 0, 0]);
});

test('listan har bara filmdealrarna som går att välja, den nyaste först, och webben når den inte', async (t) => {
  const { pool, som, studio } = await start(t);
  // Fixturen har två dockor.
  await laggInFixtur(pool);
  assert.deepEqual(await lasFilmdealrar(studio), []);
  const [aktiv, raderas, raderad] = [nyttId(3101), nyttId(3102), nyttId(3103)];
  for (const id of [aktiv, raderas, raderad]) {
    await pool.query("INSERT INTO studio.persons (id, slug, label, created_by) VALUES ($1, $2, 'Provperson', $3)", [id, `person-${id}`, ID.konton.scout]);
  }
  const rader: [nr: number, slag: 'docka' | 'film', status: string, person: string | null, timme: number][] = [
    [3201, 'film', 'draft', null, 1], [3202, 'film', 'ready', null, 3], [3203, 'film', 'draft', aktiv, 2],
    // Samma tid: då avgör id:t.
    [3205, 'film', 'draft', null, 4], [3204, 'film', 'draft', null, 4],
    // Aldrig med, fast de är nyast.
    [3206, 'docka', 'draft', null, 5], [3207, 'film', 'retired', null, 5], [3208, 'film', 'draft', raderas, 5], [3209, 'film', 'draft', raderad, 5],
  ];
  for (const [nr, slag, status, person, timme] of rader) {
    await pool.query(
      'INSERT INTO studio.dealers (id, slug, label, kind, status, person_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [nyttId(nr), `dealer-${nr}`, `Provdealer ${nr}`, slag, status, person, `2026-12-31T0${timme}:00:00Z`],
    );
  }
  const med = (...nummer: number[]) => nummer.map((nr) => ({ id: nyttId(nr), namn: `Provdealer ${nr}` }));
  assert.deepEqual(await lasFilmdealrar(studio), med(3208, 3209, 3204, 3205, 3202, 3203, 3201), 'innan raderingen har börjat');
  await pool.query("UPDATE studio.persons SET status = 'erasing' WHERE id = ANY ($1)", [[raderas, raderad]]);
  await pool.query("UPDATE studio.persons SET status = 'erased', erased_at = now(), label = 'Raderad person' WHERE id = $1", [raderad]);
  assert.deepEqual(await lasFilmdealrar(studio), med(3204, 3205, 3202, 3203, 3201));
  await assert.rejects(lasFilmdealrar(som('webb')), { code: '42501' });
});
