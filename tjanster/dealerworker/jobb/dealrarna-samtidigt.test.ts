// Två anslutningar mot en riktig PostgreSQL. Någon raderar en dealer, eller tar den ur listan, medan någon annan låser en scen med
// den, köar ett jobb för den eller väljer den i ett utkast. Den som kommer sist väntar och får svaret som gäller efter väntan, så
// en låst scen står aldrig utan sin dealer. Dealrarna och filerna är påhittade: raderna finns, men ingen fil.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, type Rad, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { type Jobb, koa } from '@scout/grund-jobb';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import { MATT } from '@scout/innehall-bord/matt';
import { raderaDealer, sattDealerlage, skapaDealer } from '@scout/innehall-dockor/lagring';
import { dealerbevis } from '@scout/innehall-personer/lagring';
import { frysDocka, frysFilm, skapaScen, skapaUtkast, sparaUtkast } from '@scout/innehall-scener/lagring';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';

const av = ID.konton.scout;
/** Fyra siffror, så att inget id är fixturens. */
const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000${nr}`;

type Slag = 'docka' | 'film';
const SLAGEN = ['docka', 'film'] as const;
const DEALER = { docka: { id: nyttId(5101), namn: 'Provdealer A' }, film: { id: nyttId(5102), namn: 'Provdealer B' } };
const SCEN = { docka: { id: nyttId(5111), namn: 'Provscen A' }, film: { id: nyttId(5112), namn: 'Provscen B' } };
/** Dockans fem filer och filmens två. Den första av dem är underlaget, som är privat. */
const FILER = { docka: [5121, 5122, 5123, 5124, 5125].map(nyttId), film: [5131, 5132].map(nyttId) };
const [KLIPP, BAKGRUND] = [nyttId(5141), nyttId(5142)];

// Världen ----------------------------------------------------------------------------------------------------------------

async function laggIn(pool: Databaspool, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  const platser = kolumner.map((_, nr) => `$${nr + 1}`);
  await pool.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${platser.join(', ')})`, Object.values(rad));
}
/** Kopierar en av fixturens rader, med några värden utbytta. */
async function kopiera(pool: Databaspool, tabell: string, urval: string, andrat: Rad): Promise<void> {
  const { rows } = await pool.query(
    `INSERT INTO ${tabell} SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM ${tabell} r WHERE ${urval} RETURNING 1 AS ny`, [JSON.stringify(andrat)],
  );
  assert.equal(rows.length, 1, `${tabell} där ${urval}`);
}

/** Fixturen, en godkänd docka och en godkänd filmdealer utan person, och en tom scen för var och en. */
async function start(t: TestContext) {
  const { admin, som } = await nyProvdatabas(t);
  await laggInFixtur(admin);
  const studio = som('studio');
  const gor = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(studio, arbete);
  await gor(async (tx) => {
    for (const slag of SLAGEN) {
      await skapaDealer(tx, { ...DEALER[slag], slag, person: null, agare: 'scout' });
      await skapaScen(tx, { ...SCEN[slag], skapadAv: av });
    }
  });
  for (const [kind, filer] of [['dockor', FILER.docka.slice(0, 3)], ['rorelser', FILER.docka.slice(3)], ['filmklipp', FILER.film]] as const) {
    for (const id of filer) {
      const store = id === FILER.docka[0] || id === FILER.film[0] ? 'blob' : 'public';
      await laggIn(admin, 'studio.assets', { id, kind, store, path: `prov/${id}`, sha256: 'ab'.repeat(32), bytes: 1, content_type: 'application/octet-stream' });
    }
  }

  const { rows: [fixturens] } = await admin.query<{
    dealer: string; schema: { id: string; version: number }; delar: { bord: string; sko: string; slask: string };
  }>(
    `SELECT dealer_id AS dealer, jsonb_build_object('id', schedule_id, 'version', schedule_version) AS schema,
      jsonb_build_object('bord', table_design_id, 'sko', shoe_id, 'slask', discard_id) AS delar
    FROM studio.scene_versions WHERE scene_id = $1 AND version = 1`,
    [ID.scener.scen1],
  );
  const { dealer, schema, delar } = fixturens!;
  const [kalla, dator, telefon, ...bakade] = FILER.docka;
  await kopiera(admin, 'studio.dealer_versions', `r.dealer_id = '${dealer}'`, {
    dealer_id: DEALER.docka.id, source_asset_id: kalla, play_desktop_asset_id: dator, play_mobile_asset_id: telefon,
  });
  for (const [nr, slug] of ['vila', 'kort-1'].entries()) {
    await kopiera(admin, 'studio.motion_bakes', `r.dealer_id = '${dealer}' AND r.motion_id = (SELECT id FROM studio.motions WHERE slug = '${slug}')`, {
      dealer_id: DEALER.docka.id, asset_id: bakade[nr],
    });
  }
  const [filmdealer, kamera] = [DEALER.film.id, { camera: 'kamera-1', table_shape: MATT.form }];
  await laggIn(admin, 'studio.film_clips', {
    id: KLIPP, dealer_id: filmdealer, action: 'vila', start_anchor: 'vila', start_anchor_version: 'vila-1', end_anchor: 'vila', end_anchor_version: 'vila-1',
    original_asset_id: FILER.film[0], film_asset_id: FILER.film[1], method: 'docka-filmad', frames: 24, fps: 24, crop: {}, transparency: 'mask',
    generation: 'prov-1', rights: 'cleared', ...kamera,
  });
  await laggIn(admin, 'studio.film_dealer_versions', {
    dealer_id: filmdealer, version: 1, schedule_id: schema.id, schedule_version: schema.version, review: 'approved', reviewed_by: av, reviewed_at: NU, ...kamera,
  });
  await laggIn(admin, 'studio.film_dealer_clips', { dealer_id: filmdealer, dealer_version: 1, position: 0, clip_id: KLIPP });
  await laggIn(admin, 'studio.backgrounds', { id: BAKGRUND, label: 'Provgrön', kind: 'farg', colour: GRONT });

  const scenen = (slag: Slag) => ({ sceneId: SCEN[slag].id, version: 1, ...delar, bakgrund: BAKGRUND, schema, stol: null, stillbild: null, skapadAv: av });
  const las: Readonly<Record<Slag, (tx: Tx) => Promise<'ny' | 'fanns'>>> = {
    docka: (tx) => frysDocka(tx, { ...scenen('docka'), dealer: { id: DEALER.docka.id, version: 1, bakning: 1 } }),
    film: (tx) => frysFilm(tx, { ...scenen('film'), filmdealer: { id: filmdealer, version: 1 } }),
  };
  const rader = async <R extends Rad>(sql: string, ...varden: unknown[]): Promise<R[]> => (await admin.query<R>(sql, varden)).rows;
  return {
    admin, studio, gor, las, rader,
    /** Filerna som är begärda bort, i id-ordning. */
    begarda: async () => (await rader<{ id: string }>('SELECT id FROM studio.assets WHERE delete_requested_at IS NOT NULL ORDER BY id')).map(({ id }) => id),
    versioner: async (slag: Slag) => (await rader('SELECT FROM studio.scene_versions WHERE scene_id = $1', SCEN[slag].id)).length,
    dealern: async (slag: Slag) => (await rader('SELECT label, status FROM studio.dealers WHERE id = $1', DEALER[slag].id))[0],
  };
}

// De två ----------------------------------------------------------------------------------------------------------------

/**
 * Den första är gjord men inte sparad när den andra börjar, och sparas när den andra står i databasens låskö. Ingen paus avgör
 * något. Kommer den andra fram utan att vänta faller provet.
 */
async function samtidigt<A, B>(
  { admin, studio }: { admin: Databaspool; studio: Databaspool }, forst: (tx: Tx) => Promise<A>, sedan: (tx: Tx) => Promise<B>,
): Promise<{ forsta: A; andra: PromiseSettledResult<B> }> {
  const lang = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(studio, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } });
  const [gjort, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const forsta = lang(async (tx) => {
    const svar = await forst(tx);
    gjort.resolve();
    await grind.promise;
    return svar;
  });
  await Promise.race([gjort.promise, forsta]);
  let klar = false;
  const andra = Promise.allSettled([lang(sedan)]).finally(() => { klar = true; });
  try {
    const iKo = async (): Promise<boolean> =>
      (await admin.query("SELECT FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).rows.length > 0;
    for (const slut = Date.now() + 30_000; !(await iKo()); await vanta(10)) {
      assert.equal(klar, false, 'den andra väntade inte på den första');
      assert.ok(Date.now() < slut, 'den andra kom aldrig till låskön');
    }
  } finally {
    grind.resolve();
  }
  return { forsta: await forsta, andra: (await andra)[0] };
}

const svaret = <T>(utfall: PromiseSettledResult<T>): T => {
  if (utfall.status === 'rejected') throw utfall.reason;
  return utfall.value;
};
function nekas(utfall: PromiseSettledResult<unknown>, kod: string, status: number): void {
  assert.ok(utfall.status === 'rejected', 'den andra gick igenom');
  const fel: unknown = utfall.reason;
  assert.ok(fel instanceof SakertFel, String(fel));
  assert.deepEqual([fel.kod, fel.status], [kod, status]);
}

const radera = (slag: Slag) => (tx: Tx) => raderaDealer(tx, { dealerId: DEALER[slag].id });

// Mot den som låser en scen --------------------------------------------------------------------------------------------

test('låses scenen först väntar raderingen och nekas med scenens namn, och ingen fil är begärd bort', async (t) => {
  const v = await start(t);
  for (const slag of SLAGEN) {
    const fore = await v.dealern(slag);
    const { forsta, andra } = await samtidigt(v, v.las[slag], radera(slag));
    assert.equal(forsta, 'ny', slag);
    assert.deepEqual(svaret(andra), { utfall: 'anvands', scener: [{ ...SCEN[slag], undanlagd: false, versioner: [1] }] }, slag);
    assert.deepEqual([await v.versioner(slag), await v.begarda(), await v.dealern(slag)], [1, [], fore], slag);
  }
});

test('raderas dealern först väntar låsningen och nekas, och ingen scenversion finns', async (t) => {
  const v = await start(t);
  for (const slag of SLAGEN) {
    const { forsta, andra } = await samtidigt(v, radera(slag), v.las[slag]);
    assert.deepEqual(forsta, { utfall: 'raderad', filer: FILER[slag].length }, slag);
    nekas(andra, 'ogiltigt', 422);
    assert.equal(await v.versioner(slag), 0, slag);
  }
  assert.deepEqual(await v.begarda(), [...FILER.docka, ...FILER.film]);
});

// Mot en radering till, och mot ett jobb --------------------------------------------------------------------------------

test('av två raderingar samtidigt raderar den ena, den andra svarar redan, och filerna begärs bort en gång', async (t) => {
  const v = await start(t);
  const { forsta, andra } = await samtidigt(v, async (tx) => {
    const svar = await radera('docka')(tx);
    return { svar, tid: (await tx.query<{ nu: Date }>('SELECT now() AS nu')).rows[0]!.nu };
  }, radera('docka'));
  assert.deepEqual(forsta.svar, { utfall: 'raderad', filer: FILER.docka.length });
  assert.deepEqual(svaret(andra), { utfall: 'redan' });
  assert.deepEqual(await v.begarda(), FILER.docka);
  const tider = await v.rader<{ tid: Date }>('SELECT DISTINCT delete_requested_at AS tid FROM studio.assets WHERE delete_requested_at IS NOT NULL');
  assert.deepEqual(tider.map(({ tid }) => tid), [forsta.tid], 'bara den första begärde bort dem');
});

test('köas ett jobb för dealern först nekas raderingen, och raderas dealern först köas inget jobb', async (t) => {
  const v = await start(t);
  /** Som i studions rutter: beviset och jobbet i samma transaktion. */
  const koaJobb = (slag: Slag) => async (tx: Tx): Promise<Jobb> => {
    const dealerId = DEALER[slag].id;
    const person = await dealerbevis(tx, { dealerId, andamal: 'bygga', nu: NU });
    return (await koa(tx, { typ: 'baka-rorelser', payload: {}, bestallning: null, mal: `dealer/${dealerId}/1`, person, efter: null, skapadAv: av, nu: NU })).jobb;
  };
  const jobben = async (slag: Slag) =>
    (await v.rader<{ id: string }>('SELECT id FROM studio.jobs WHERE target_key = $1', `dealer/${DEALER[slag].id}/1`)).map(({ id }) => id);

  const fore = await v.dealern('docka');
  const jobbet = await samtidigt(v, koaJobb('docka'), radera('docka'));
  nekas(jobbet.andra, 'jobb_pagar', 409);
  assert.deepEqual([await jobben('docka'), await v.begarda(), await v.dealern('docka')], [[jobbet.forsta.id], [], fore]);

  const raderingen = await samtidigt(v, radera('film'), koaJobb('film'));
  assert.equal(raderingen.forsta.utfall, 'raderad');
  nekas(raderingen.andra, 'saknas', 404);
  assert.deepEqual([await jobben('film'), await v.begarda()], [[], FILER.film]);
});

// Ur listan mot den som väljer dealern ---------------------------------------------------------------------------------

test('tas dealern ur listan medan någon väljer den sparas valet först, eller så nekas det och utkastet är orört', async (t) => {
  const v = await start(t);
  const utkast = { dealer: 'docka', bakgrund: 'gron', bord: 'grafit', sko: 'sko-svart', slask: 'slask-svart' };
  const filmdealer = DEALER.film.id;
  const ny = async (nr: number): Promise<{ sceneId: string; namn: string }> => {
    const scen = { sceneId: nyttId(nr), namn: `Provscen ${nr}` };
    await v.gor((tx) => skapaUtkast(tx, { ...scen, utkast, skapadAv: av, nu: NU }));
    return scen;
  };
  const valj = (scen: { sceneId: string; namn: string }) => (tx: Tx) =>
    sparaUtkast(tx, { ...scen, utkast: { ...utkast, dealer: filmdealer }, expectedRevision: 1, nu: NU });
  const urListan = (tx: Tx) => sattDealerlage(tx, { dealerId: filmdealer, urListan: true });
  const sparat = async (id: string) => (await v.rader('SELECT draft, revision FROM studio.scenes WHERE id = $1', id))[0];
  const laget = async () => (await v.dealern('film'))?.status;

  const forst = await ny(5151);
  const valet = await samtidigt(v, valj(forst), urListan);
  assert.deepEqual([valet.forsta.utfall, svaret(valet.andra), await laget()], ['sparat', 'sparat', 'retired']);
  assert.deepEqual(await sparat(forst.sceneId), { draft: { ...utkast, dealer: filmdealer }, revision: 2 });

  assert.equal(await v.gor((tx) => sattDealerlage(tx, { dealerId: filmdealer, urListan: false })), 'sparat');
  const sedan = await ny(5152);
  const listan = await samtidigt(v, urListan, valj(sedan));
  assert.deepEqual([listan.forsta, await laget()], ['sparat', 'retired']);
  nekas(listan.andra, 'ogiltigt', 422);
  assert.deepEqual(await sparat(sedan.sceneId), { draft: utkast, revision: 1 });
});
