// Att låsa en scen med en docka, som rollen studio.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { type Databaspool, type Rad, transaktion, type Tx } from '@scout/grund-databas';
import { begarRadering } from '@scout/grund-filer';
import { RADERAD_DEALER } from '@scout/innehall-personer/kontroll';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { frysDocka, frysFilm, frysStillbild, lasPublikScen, skapaScen } from '../lagring.ts';
import {
  baraPublikt, dockscenen, FILMDEALER, fixturdocka, kopiera, laggIn, laggInDelar, laggInFilm, medScener, nyFil, nyScenversion, nyttBord, nyttId, nyttRum, nyttTillbehor,
  PLACERING, publikDocka, raden, rorelsensRatt, SOM_STILLBILD, somFilm, taBortFil,
} from './hjalp.ts';
import { iKo, osparad, utfor } from './samtidigt.ts';

type Scen = Parameters<typeof frysDocka>[1];
const SCEN = nyttId(1301);
const skapadAv = ID.konton.scout;

const frys = (pool: Databaspool, scen: Scen) => transaktion(pool, (tx) => frysDocka(tx, scen));
const versioner = async (pool: Databaspool): Promise<unknown> =>
  (await pool.query('SELECT count(*)::integer AS antal FROM studio.scene_versions WHERE scene_id = $1', [SCEN])).rows[0]?.antal;

/** En tom scen och en hel docka i det publika lagret: version 2 av fixturens första. */
async function medDockan(pool: Databaspool, studio: Databaspool): Promise<Scen> {
  const [delar, dealer] = [await laggInDelar(pool), await fixturdocka(pool, 1)];
  await publikDocka(pool, 2000, dealer, 2);
  await transaktion(studio, (tx) => skapaScen(tx, { id: SCEN, namn: 'Scen 3', skapadAv }));
  return dockscenen(pool, SCEN, 1, delar, dealer, 2);
}

test('en docka låses med rätt rad och riggens version, går att visa, och igen ger fanns', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const scen: Scen = { ...(await medDockan(pool, studio)), stol: (await nyttTillbehor(pool, 1615, 'stol')).fil };
  assert.deepEqual([await frys(studio, scen), await frys(studio, { ...scen, skapadAv: ID.konton.aAdmin })], ['ny', 'fanns']);
  const { created_at, ...rad } = await raden(pool, 'studio.scene_versions', `scene_id = '${SCEN}'`);
  assert.ok(created_at instanceof Date);
  assert.deepEqual(rad, {
    scene_id: SCEN, version: 1, dealer_kind: 'docka', dealer_id: scen.dealer.id, dealer_version: 2, bake_version: 1, film_dealer_id: null,
    film_dealer_version: null, schedule_id: scen.schema.id, schedule_version: 1, table_design_id: scen.bord, background_id: scen.bakgrund,
    shoe_id: scen.sko, shoe_kind: 'sko', discard_id: scen.slask, discard_kind: 'slask', chair_asset_id: scen.stol, still_asset_id: null,
    placement: { ...PLACERING, riggversion: 'rigg-1' }, created_by: skapadAv,
  });
  assert.deepEqual((await lasPublikScen(webb, SCEN, 1, baraPublikt))?.dealer, {
    slag: 'docka', docka: scen.dealer.id, version: 2, riggversion: 'rigg-1', fil: '/public/prov/2000-dator.glb',
  });
});

test('annat innehåll på samma version nekas, vilket fält som än skiljer', async (t) => {
  const { pool, studio } = await medScener(t);
  const scen = await medDockan(pool, studio);
  await frys(studio, scen);
  const { dealer, schema } = scen;
  const annan = await fixturdocka(pool, 2);
  await publikDocka(pool, 2010, annan, 2);
  await publikDocka(pool, 2020, dealer.id, 3);
  const { id: vila } = await raden(pool, 'studio.motions', "slug = 'vila'");
  for (const urval of [`= '${String(vila)}'`, `<> '${String(vila)}'`]) {
    await kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${dealer.id}' AND r.dealer_version = 2 AND r.motion_id ${urval}`, { bake_version: 2 });
  }
  await kopiera(pool, 'studio.motion_schedules', `r.id = '${schema.id}' AND r.version = 1`, { version: 2 });
  await kopiera(pool, 'studio.motion_schedule_items', `r.schedule_id = '${schema.id}' AND r.schedule_version = 1`, { schedule_version: 2 });
  await nyFil(pool, nyttId(1652), 'scener', 'prov/bild.webp', 'public');
  const andra: Readonly<Record<string, Partial<Scen>>> = {
    dealern: { dealer: { ...dealer, id: annan } },
    'dealerns version': { dealer: { ...dealer, version: 3 } },
    bakningen: { dealer: { ...dealer, bakning: 2 } },
    schemat: { schema: { ...schema, version: 2 } },
    bordet: { bord: await nyttBord(pool, 1620) },
    bakgrunden: { bakgrund: await nyttRum(pool, 1630) },
    skon: { sko: (await nyttTillbehor(pool, 1640, 'sko')).id },
    slasken: { slask: (await nyttTillbehor(pool, 1645, 'slask')).id },
    stolen: { stol: (await nyttTillbehor(pool, 1650, 'stol')).fil },
    stillbilden: { stillbild: nyttId(1652) },
  };
  for (const [falt, andrat] of Object.entries(andra)) {
    await assert.rejects(frys(studio, { ...scen, ...andrat }), { kod: 'inaktuell', status: 409 }, falt);
    // Var för sig är innehållet helt. Det är alltså bara skillnaden som nekas.
    await transaktion(studio, async (tx) => {
      assert.equal(await frysDocka(tx, { ...scen, ...andrat, version: 2 }), 'ny', falt);
      throw new Error('med flit');
    }).catch((fel: unknown) => assert.match(String(fel), /med flit/, falt));
  }
  assert.equal(await versioner(pool), 1);
});

test('en brist rullar tillbaka allt i transaktionen, och en okänd dealer eller version nekas', async (t) => {
  const { pool, studio } = await medScener(t);
  const scen = await medDockan(pool, studio);
  const { dealer, schema } = scen;
  await publikDocka(pool, 2010, dealer.id, 3, { bakade: ['vila'] });
  await publikDocka(pool, 2020, dealer.id, 4, { privat: 'telefon' });
  await publikDocka(pool, 2030, dealer.id, 5);
  await taBortFil(pool, 'prov/2030-kort-1.glb');
  await kopiera(pool, 'studio.dealer_versions', `r.dealer_id = '${dealer.id}' AND r.version = 2`, {
    version: 6, review: 'pending', reviewed_by: null, reviewed_at: null,
  });
  await kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${dealer.id}' AND r.dealer_version = 2`, { dealer_version: 6 });
  await kopiera(pool, 'studio.motion_schedules', `r.id = '${schema.id}' AND r.version = 1`, { version: 2 });
  const fall: Readonly<Record<string, readonly [Partial<Scen>, string]>> = {
    'en obakad rörelse': [{ dealer: { ...dealer, version: 3 } }, 'ogiltigt'],
    'telefonens docka i det privata lagret': [{ dealer: { ...dealer, version: 4 } }, 'ogiltigt'],
    'en raderad rörelse': [{ dealer: { ...dealer, version: 5 } }, 'ogiltigt'],
    'en docka som väntar på granskning': [{ dealer: { ...dealer, version: 6 } }, 'ogiltigt'],
    'en bakning utan rader': [{ dealer: { ...dealer, bakning: 9 } }, 'ogiltigt'],
    'ett schema utan rader': [{ schema: { ...schema, version: 2 } }, 'ogiltigt'],
    'fixturens docka, som är privat': [{ dealer: { ...dealer, version: 1 } }, 'ogiltigt'],
    'en okänd version': [{ dealer: { ...dealer, version: 99 } }, 'saknas'],
    'en okänd dealer': [{ dealer: { ...dealer, id: nyttId(1699) } }, 'saknas'],
    'ett id med fel form': [{ dealer: { ...dealer, id: 'dealer-1' } }, 'saknas'],
  };
  const ny = nyttId(1302);
  for (const [vad, [andrat, kod]] of Object.entries(fall)) {
    await assert.rejects(transaktion(studio, async (tx) => {
      await skapaScen(tx, { id: ny, namn: 'Scen 4', skapadAv });
      await frysDocka(tx, { ...scen, sceneId: ny, ...andrat });
    }), { kod }, vad);
  }
  const { rows } = await pool.query('SELECT 1 FROM studio.scenes WHERE id = $1', [ny]);
  assert.deepEqual([rows.length, await versioner(pool)], [0, 0]);
  // Samma scen utan bristen går att låsa.
  assert.equal(await frys(studio, scen), 'ny');
});

test('en spärrad docka låses aldrig, men en version som redan är låst svarar fanns', async (t) => {
  const { pool, studio } = await medScener(t);
  const scen = await medDockan(pool, studio);
  await rorelsensRatt(pool, 'kort-1', 'blocked');
  await assert.rejects(frys(studio, scen), { kod: 'ogiltigt', status: 422 });
  assert.equal(await versioner(pool), 0);
  // En oklar rätt är ett märke och inget hinder.
  await rorelsensRatt(pool, 'kort-1', 'unclear');
  assert.equal(await frys(studio, scen), 'ny');
  // Spärras rörelsen efteråt går samma kommando att köra igen, men ingen ny version går att låsa.
  await rorelsensRatt(pool, 'kort-1', 'blocked');
  assert.equal(await frys(studio, scen), 'fanns');
  await assert.rejects(frys(studio, { ...scen, version: 2 }), { kod: 'ogiltigt', status: 422 });
  assert.equal(await versioner(pool), 1);
});

test('en raderad dealer låses aldrig, fast en annan dealer har samma filer, men en som är tagen ur listan går', async (t) => {
  const { pool, studio } = await medScener(t);
  const scen = await medDockan(pool, studio);
  // Grannen har exakt samma filer. Därför begärs de inte bort när dealern raderas, och scenen har inga brister.
  const granne = await fixturdocka(pool, 2);
  await kopiera(pool, 'studio.dealer_versions', `r.dealer_id = '${scen.dealer.id}' AND r.version = 2`, { dealer_id: granne });
  await kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${scen.dealer.id}' AND r.dealer_version = 2`, { dealer_id: granne });
  await laggInFilm(pool, 7);
  await pool.query("UPDATE studio.assets SET store = 'public' WHERE path = 'prov/film.mp4'");
  const { dealer, ...delar } = scen;
  const slagen: readonly (readonly [string, (tx: Tx) => Promise<'ny' | 'fanns'>])[] = [
    [dealer.id, (tx) => frysDocka(tx, scen)], [FILMDEALER, (tx) => frysFilm(tx, { ...delar, filmdealer: { id: FILMDEALER, version: 7 } })],
  ];
  const forsok = (las: (tx: Tx) => Promise<'ny' | 'fanns'>) => transaktion(studio, async (tx) => {
    assert.equal(await las(tx), 'ny');
    throw new Error('med flit');
  });
  const satt = (id: string, status: string, namn: string) => pool.query('UPDATE studio.dealers SET status = $2, label = $3 WHERE id = $1', [id, status, namn]);
  for (const [id, las] of slagen) {
    // Märket är båda delarna. En av dem räcker inte.
    for (const [status, namn] of [['ready', 'Provdealer'], ['retired', 'Provdealer'], ['ready', RADERAD_DEALER]] as const) {
      await satt(id, status, namn);
      await assert.rejects(forsok(las), /med flit/, `${status} ${namn}`);
    }
    await satt(id, 'retired', RADERAD_DEALER);
    await assert.rejects(transaktion(studio, las), { kod: 'saknas', status: 404 }, id);
  }
  assert.equal(await versioner(pool), 0);
  assert.equal(await frys(studio, { ...scen, dealer: { ...dealer, id: granne } }), 'ny', 'grannen går att låsa');
});

test('webben och dealerworkern får inte låsa en scen med en docka', async (t) => {
  const { pool, studio, som } = await medScener(t);
  const scen = await medDockan(pool, studio);
  for (const roll of ['webb', 'dealerworker'] as const) await assert.rejects(frys(som(roll), scen), { code: '42501' }, roll);
  await assert.rejects(transaktion(studio, (tx) => frysDocka(tx, scen), { lage: 'las' }), { kod: 'ogiltig_transaktion' });
  assert.equal(await versioner(pool), 0);
});

test('personerna låses delat och sedan alla scenens dealrar ensamt, i id-ordning och före raden', async (t) => {
  const { pool, studio } = await medScener(t);
  const scen = await medDockan(pool, studio);
  const [forsta, andra] = [await fixturdocka(pool, 1), await fixturdocka(pool, 2)];
  await laggInFilm(pool, 7);
  const film = String((await raden(pool, 'studio.dealers', "kind = 'film'")).id);
  // Scenen har haft fixturens andra docka, filmdealern och en stillbild. Två av dealrarna har en person, i omvänd ordning.
  for (const [version, andrat] of [[1, { dealer_id: andra }], [2, somFilm(7)], [3, SOM_STILLBILD]] as const) {
    await nyScenversion(pool, ID.scener.scen1, version, { scene_id: SCEN, still_asset_id: null, ...andrat });
  }
  const [person1, person2] = [nyttId(3001), nyttId(3002)];
  for (const [id, slug] of [[person1, 'person-1'], [person2, 'person-2']]) {
    await laggIn(pool, 'studio.persons', { id, slug, label: 'Person', created_by: skapadAv });
  }
  await pool.query('UPDATE studio.dealers SET person_id = $2 WHERE id = $1', [forsta, person2]);
  await pool.query('UPDATE studio.dealers SET person_id = $2 WHERE id = $1', [andra, person1]);

  const stegen = async (arbete: (tx: Tx) => Promise<unknown>): Promise<string[]> => {
    const steg: string[] = [];
    await transaktion(studio, (tx) => arbete({
      lage: tx.lage,
      query: <R extends Rad = Rad>(sql: string, varden?: readonly unknown[]) => {
        const las = /pg_advisory_xact_lock(_shared)?\((\d+)/.exec(sql);
        if (las) steg.push(`${las[2]} ${las[1] ? 'delat' : 'ensamt'} ${String(varden?.[0])}`);
        else if (/^\s*INSERT INTO studio\.scene_versions/.test(sql)) steg.push('raden');
        return tx.query<R>(sql, varden);
      },
    }));
    return steg;
  };
  const alla = [`10 delat ${person1}`, `10 delat ${person2}`, ...[forsta, andra, film].toSorted().map((id) => `11 ensamt ${id}`), 'raden'];
  // Sist läser prövningen underlaget, som tar dealerns lås delat. Det har transaktionen redan.
  assert.deepEqual(await stegen((tx) => frysDocka(tx, { ...scen, version: 4 })), [...alla, `11 delat ${forsta}`]);
  // En stillbild tar samma lås för dealrarna som scenen har haft, och inget när scenen aldrig har haft någon.
  const { dealer: _dealer, schema: _schema, ...bild } = scen;
  assert.deepEqual(await stegen((tx) => frysStillbild(tx, { ...bild, version: 5 })), alla);
  const tom = nyttId(1302);
  await transaktion(studio, (tx) => skapaScen(tx, { id: tom, namn: 'Scen 4', skapadAv }));
  for (const version of [1, 2]) assert.deepEqual(await stegen((tx) => frysStillbild(tx, { ...bild, sceneId: tom, version })), ['raden']);
});

/** Två anslutningar mot en riktig PostgreSQL, med den hela dockan. */
async function samtidigt(t: TestContext) {
  const { admin, som } = await nyProvdatabas(t);
  await laggInFixtur(admin);
  const studio = som('studio');
  const scen = await medDockan(admin, studio);
  const bakad = nyttId(2003);
  const begard = async (): Promise<boolean> => (await raden(admin, 'studio.assets', `id = '${bakad}'`)).delete_requested_at !== null;
  return { admin, studio, scen, bakad, begard };
}

test('den som begär bort en bakad rörelse medan scenen låses väntar och nekas', async (t) => {
  const { admin, studio, scen, bakad, begard } = await samtidigt(t);
  const scenen = await osparad(studio, (tx) => frysDocka(tx, scen));
  const nekas = assert.rejects(utfor(studio, (tx) => begarRadering(tx, { ids: [bakad] })), { kod: 'anvands', status: 409 });
  await Promise.race([iKo(admin, 1), nekas]);
  scenen.slapp();
  await scenen.klar;
  await nekas;
  assert.deepEqual([await versioner(admin), await begard()], [1, false]);
});

test('den som låser en scen medan en bakad rörelse begärs bort väntar och nekas', async (t) => {
  const { admin, studio, scen, bakad, begard } = await samtidigt(t);
  const begaran = await osparad(studio, (tx) => begarRadering(tx, { ids: [bakad] }));
  const nekas = assert.rejects(utfor(studio, (tx) => frysDocka(tx, scen)), { kod: 'saknas', status: 404 });
  await Promise.race([iKo(admin, 1), nekas]);
  begaran.slapp();
  await begaran.klar;
  await nekas;
  assert.deepEqual([await versioner(admin), await begard()], [0, true]);
});
