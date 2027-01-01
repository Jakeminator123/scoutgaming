// Registret: en persons fil blir aldrig publik, en fil är en rad, och en borttagen fil kommer aldrig tillbaka.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { type Databaspool, type Las, transaktion } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import type { FilFelKod } from '../fel.ts';
import { filsokvag, STORSTA_FIL } from '../format.ts';
import { lasFil, nyastePrivata, registreraFil } from '../register.ts';
import type { Fil } from '../typer.ts';
import { antalFiler, avtryck, laggInUnderlag, medKod, nyFil, nyttId, PERSON } from './hjalp-register.ts';

async function medUnderlag(t: TestContext): Promise<{ pool: Databaspool; studio: Databaspool }> {
  const { pool, som } = await nyPglite(t);
  await laggInUnderlag(pool);
  return { pool, studio: som('studio') };
}
const registrera = (pool: Databaspool, fil: Fil): Promise<Fil> => transaktion(pool, (tx) => registreraFil(tx, fil));

test('en persons fil går aldrig in i det publika lagret eller i repot, varken genom koden eller med ren SQL', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInUnderlag(db.admin);
  const fore = await antalFiler(db.admin);
  const personens = nyFil({ slag: 'personer', personId: PERSON });
  const nekade: Fil[] = (['public', 'repo'] as const).flatMap((store) => [
    { ...personens, store },
    // Slaget räcker, och personen räcker.
    { ...personens, store, personId: null },
    nyFil({ store, personId: PERSON }),
  ]);

  for (const roll of ['studio', 'dealerworker'] as const) {
    const pool = db.som(roll);
    for (const fil of nekade) {
      const vad = `${roll}: ${fil.store}, ${fil.slag}, ${fil.personId}`;
      await assert.rejects(registrera(pool, fil), medKod('nekad'), vad);
      await assert.rejects(
        pool.query(
          'INSERT INTO studio.assets (id, kind, store, path, sha256, bytes, content_type, person_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
          [fil.id, fil.slag, fil.store, fil.path, fil.sha256, fil.bytes, fil.contentType, fil.personId],
        ),
        { code: '23514', constraint: 'assets_person_private' },
        vad,
      );
    }
  }
  assert.equal(await antalFiler(db.admin), fore);

  // I det privata lagret går den in, och den går inte att flytta därifrån.
  assert.deepEqual(await registrera(db.som('studio'), personens), personens);
  await assert.rejects(db.admin.query("UPDATE studio.assets SET store = 'public' WHERE id = $1", [personens.id]), {
    constraint: 'assets_person_private',
  });
});

test('samma fil två gånger är en rad, och annat innehåll på samma id eller sökväg nekas', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const fore = Number(await antalFiler(pool));
  const fil = nyFil();
  assert.deepEqual(await registrera(studio, fil), fil);
  assert.deepEqual(await registrera(studio, fil), fil);
  assert.deepEqual(await lasFil(studio, fil.id), fil);

  const repofil = nyFil({ id: nyttId(902), store: 'repo', slag: 'rigg', path: 'prov/rigg-2.json', contentType: 'application/json' });
  assert.deepEqual(await registrera(studio, repofil), repofil);
  for (const [vad, annan] of Object.entries<Fil>({
    'samma id, annat innehåll': nyFil({ sha256: avtryck('annan bild') }),
    'samma id, annan storlek': nyFil({ bytes: 5 }),
    'samma id, annat lager': nyFil({ store: 'public' }),
    'samma id, en person till': nyFil({ personId: PERSON }),
    'samma sökväg, annat id': { ...repofil, id: nyttId(903) },
    'samma sökväg, annat innehåll': { ...repofil, sha256: avtryck('annan rigg') },
    'id från en fil och sökväg från en annan': { ...repofil, id: fil.id },
  })) {
    await assert.rejects(registrera(studio, annan), medKod('inaktuell'), vad);
  }
  assert.equal(await antalFiler(pool), fore + 2);
});

test('sökvägens slag och id är filens egna, och filen stämmer med sig själv', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const fore = await antalFiler(pool);
  const { id, sha256, contentType } = nyFil();
  const fall: readonly (readonly [string, FilFelKod, Fil])[] = [
    ['en annan fils id i sökvägen', 'ogiltigt', nyFil({ path: filsokvag('bakgrunder', nyttId(902), sha256, contentType) })],
    ['ett annat slag i sökvägen', 'ogiltigt', nyFil({ path: filsokvag('bord', id, sha256, contentType) })],
    ['samma sak i det publika lagret', 'ogiltigt', nyFil({ store: 'public', path: filsokvag('scener', id, sha256, contentType) })],
    ['ett annat avtryck i sökvägen', 'ogiltigt', nyFil({ path: filsokvag('bakgrunder', id, avtryck('annan'), contentType) })],
    ['en egen sökväg i lagret', 'ogiltigt', nyFil({ path: 'prov/bakgrund.webp' })],
    ['riggen i det privata lagret', 'ogiltigt', nyFil({ slag: 'rigg', path: 'prov/rigg.json' })],
    ['riggen i det publika lagret', 'ogiltigt', nyFil({ slag: 'rigg', store: 'public', path: 'prov/rigg.json' })],
    ['personer utan person', 'ogiltigt', nyFil({ slag: 'personer' })],
    ['repo utan sökväg', 'ogiltigt', nyFil({ store: 'repo', path: '' })],
    ['SVG', 'fel_typ', nyFil({ contentType: 'image/svg+xml', path: 'prov/bild.svg' })],
    ['för stor', 'for_stor', nyFil({ bytes: STORSTA_FIL + 1 })],
    ['tom', 'felformad', nyFil({ bytes: 0 })],
    ['fel avtryck', 'felformad', { ...nyFil(), sha256: 'abc' }],
    ['fel id', 'felformad', { ...nyFil(), id: 'fil-1' }],
    ['fel person', 'felformad', nyFil({ personId: 'person-1' })],
  ];
  for (const [vad, kod, fil] of fall) await assert.rejects(registrera(studio, fil), medKod(kod), vad);
  assert.equal(await antalFiler(pool), fore);
});

test('en fil som är okänd, på väg bort eller borttagen saknas, och går inte att registrera igen', async (t) => {
  const { studio } = await medUnderlag(t);
  const fil = nyFil();
  await assert.rejects(lasFil(studio, fil.id), medKod('saknas'));
  await assert.rejects(lasFil(studio, 'fil-1'), medKod('felformad'));

  await registrera(studio, fil);
  for (const sats of ['delete_requested_at = now()', 'deleted_at = now()']) {
    await studio.query(`UPDATE studio.assets SET ${sats} WHERE id = $1`, [fil.id]);
    await assert.rejects(lasFil(studio, fil.id), medKod('saknas'), sats);
    await assert.rejects(registrera(studio, fil), medKod('saknas'), sats);
  }
});

test('en fil med egen sökväg går att läsa: riggen i repot och en äldre rad', async (t) => {
  const { studio } = await medUnderlag(t);
  const { rows } = await studio.query<{ id: string; path: string }>(
    "SELECT id, path FROM studio.assets WHERE path IN ('prov/rigg-1.json', 'prov/scen-1.webp') ORDER BY path",
  );
  const [rigg, bild] = await Promise.all(rows.map(({ id }) => lasFil(studio, id)));
  assert.deepEqual(rigg, {
    id: rows[0]?.id,
    slag: 'rigg',
    store: 'repo',
    path: 'prov/rigg-1.json',
    sha256: avtryck('prov/rigg-1.json'),
    bytes: 1024,
    contentType: 'application/json',
    personId: null,
  });
  assert.deepEqual([bild?.store, bild?.path], ['public', 'prov/scen-1.webp']);
});

test('de nyaste privata filerna: nyast först, lägst id av dem med samma tid, och bara det privata lagret', async (t) => {
  const { pool, som } = await nyPglite(t);
  const [studio, worker] = [som('studio'), som('dealerworker')];
  assert.deepEqual(await nyastePrivata(worker, 20), []);

  // Minuten då filen registrerades. Raderna läggs in i en annan ordning än den som väntas.
  const laggIn = async (nr: number, minut: number, andrat: Partial<Fil> = {}): Promise<Fil> => {
    const fil = await registrera(studio, nyFil({ id: nyttId(nr), ...andrat }));
    await pool.query('UPDATE studio.assets SET created_at = $2 WHERE id = $1', [fil.id, new Date(Date.UTC(2026, 0, 1, 0, minut))]);
    return fil;
  };
  const sist = await laggIn(911, 1);
  await laggIn(914, 2);
  const lagst = await laggIn(913, 2);
  await laggIn(915, 2);
  const nyast = await laggIn(912, 3);
  // Nyare än alla andra, så de hade kommit först.
  await laggIn(921, 9, { store: 'repo', path: 'prov/egen.webp' });
  await laggIn(922, 9, { store: 'public' });
  const begard = await laggIn(923, 9);
  const borta = await laggIn(924, 9);
  await studio.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = ANY($1::uuid[])', [[begard.id, borta.id]]);
  await studio.query('UPDATE studio.assets SET deleted_at = now() WHERE id = $1', [borta.id]);

  for (const db of [studio, worker]) {
    assert.deepEqual(await nyastePrivata(db, 20), [nyast, lagst, sist]);
    assert.deepEqual(await nyastePrivata(db, 2), [nyast, lagst]);
    assert.deepEqual(await nyastePrivata(db, 1), [nyast]);
  }
});

test('en omgång som registrerades i en transaktion skymmer inte de äldre filerna', async (t) => {
  const { pool, som } = await nyPglite(t);
  const [studio, worker] = [som('studio'), som('dealerworker')];
  const aldre = await registrera(studio, nyFil({ id: nyttId(950) }));
  await pool.query('UPDATE studio.assets SET created_at = $2 WHERE id = $1', [aldre.id, new Date(Date.UTC(2026, 0, 1))]);
  // Fler än taket, som när ett jobb sparar raderna för en omgång bilder och dör innan den första filen är uppe.
  const omgang = Array.from({ length: 25 }, (_, nr) => nyFil({ id: nyttId(951 + nr) }));
  await transaktion(worker, async (tx) => {
    for (const fil of omgang) await registreraFil(tx, fil);
  });

  assert.deepEqual(await nyastePrivata(worker, 20), [omgang[0], aldre]);
});

test('ett felaktigt antal nyaste filer nekas utan en fråga till databasen', async () => {
  let fragor = 0;
  const db: Las = {
    async query() {
      fragor += 1;
      return { rows: [], rowCount: 0, command: 'SELECT' };
    },
  };
  for (const antal of [0, -1, 1.5, 21, Number.NaN, Number.POSITIVE_INFINITY]) {
    await assert.rejects(nyastePrivata(db, antal), medKod('felformad'), String(antal));
  }
  assert.equal(fragor, 0);
  await nyastePrivata(db, 20);
  assert.equal(fragor, 1);
});

test('samma bakgrund visas i scener hos två bolag utan en ny fil', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const bakgrund = await registrera(studio, nyFil());
  const filer = await antalFiler(pool);
  const { rows } = await pool.query(
    `INSERT INTO studio.backgrounds (label, kind, asset_id, licence, source, horizon, rotation, mirrored, blur, brightness)
     VALUES ('Bakgrund 3', 'rum', $1, 'licens-1', 'källa-1', 0, 0, false, 0, 1) RETURNING id`,
    [bakgrund.id],
  );
  const { scen1, scen2 } = ID.scener;
  await pool.query(
    `INSERT INTO studio.scene_versions
     SELECT (jsonb_populate_record(s, jsonb_build_object('version', 3, 'background_id', $1::uuid))).* FROM studio.scene_versions s WHERE s.version = 1`,
    [rows[0]?.id],
  );

  // Scen 1 är tilldelad bolag A och scen 2 bolag B.
  const visas = await pool.query(
    `SELECT o.operator_id, f.scene_id, f.path FROM studio.scene_files f JOIN publish.operator_scenes o USING (scene_id)
     WHERE f.scene_version = 3 AND f.part = 'background' AND o.operator_id = ANY($1) ORDER BY 1`,
    [[ID.bolag.a, ID.bolag.b]],
  );
  assert.deepEqual(visas.rows, [
    { operator_id: ID.bolag.a, scene_id: scen1, path: bakgrund.path },
    { operator_id: ID.bolag.b, scene_id: scen2, path: bakgrund.path },
  ]);
  assert.equal(await antalFiler(pool), filer);
});
