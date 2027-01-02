// Flytta över valen mot någon annan som skriver samtidigt, i en riktig PostgreSQL: ett val på samma kort, Lägg ut och samma flytt en
// gång till. Den ena håller dealerns lås tills den andra väntar på det, så ordningen är given.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as vila } from 'node:timers/promises';
import type { Tx } from '@scout/grund-databas';
import { taDealerlas } from '@scout/innehall-personer/lagring';
import { nyProvdatabas } from '@scout/prov-databas';
import type { Klippref, Overflyttsvar, Schemasvar } from '../format.ts';
import { flyttaOverValen, frysDealernsSchema, sparaKlippval } from '../lagring.ts';
import { DOCKA, egen, gor, INAKTUELL, lasFilmen, type Varld, varld } from './klippval-hjalp.ts';
import { begart, kartan, klippet, last, lasta, rad, raden, satt, type Utgava, utgava, vilande } from './utgavor.ts';

const [GAMMAL, NY] = [rad('vila', 'vila 1'), rad('vila', 'vila 2')];
const [gammal, ny] = [klippet(GAMMAL), klippet(NY)];
type Arbete<T> = (tx: Tx) => Promise<T>;
type Varlden = Varld & { readonly tva: Utgava; readonly eget: Klippref; readonly flytten: Arbete<Overflyttsvar>; readonly lagg: Arbete<Schemasvar> };

/** Dealerns förval på vilan är utbytt, och kortet har en egen rörelse utan val. */
async function start(t: TestContext): Promise<Varlden> {
  const { admin, som } = await nyProvdatabas(t);
  const v = await varld(admin, som('studio'));
  await satt(v, await utgava(v, 1, GAMMAL), gammal, 'forval', { beskrivning: 'Flyttad' });
  const eget = await egen(v, 201, GAMMAL);
  const tva = await utgava(v, 2, NY);
  const val = { dealerId: DOCKA, lista: tva.lista };
  const forslag = begart(await vilande(v, tva));
  return {
    ...v, tva, eget, flytten: (tx) => flyttaOverValen(tx, { ...val, forslag }, tva.paket),
    lagg: async (tx) => {
      await taDealerlas(tx, DOCKA, 'ensamt');
      return frysDealernsSchema(tx, val, tva.paket);
    },
  };
}
/** Den första är klar men inte sparad när den andra börjar, och den andra väntar tills den är det. */
async function efterVarandra<A, B>({ admin, studio }: Varld, forsta: Arbete<A>, andra: Arbete<B>): Promise<[A, PromiseSettledResult<B>]> {
  const [inne, slut] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const ena = gor(studio, async (tx) => {
    const svar = await forsta(tx);
    inne.resolve();
    await slut.promise;
    return svar;
  });
  await Promise.race([inne.promise, ena]);
  const vantar = Promise.allSettled([gor(studio, andra)]);
  const sql = 'SELECT FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE NOT l.granted AND a.datname = current_database()';
  try {
    for (const sist = Date.now() + 30_000; (await admin.query(sql)).rows.length === 0; await vila(20)) assert.ok(Date.now() < sist, 'ingen väntade på låset');
  } finally {
    slut.resolve();
  }
  return [await ena, (await vantar)[0]];
}
const nekad = (svar: PromiseSettledResult<unknown>): boolean => svar.status === 'rejected' && INAKTUELL(svar.reason);
const forvalen = async (v: Varlden): Promise<Klippref[]> =>
  (await kartan(v, v.tva)).filter(({ val, kort }) => val === 'forval' && kort?.handling === 'vila').map(({ klipp }) => klipp);

test('flytten och ett nytt förval på samma kort: den som kommer sist får en krock, och kortet har ett förval', async (t) => {
  for (const flyttenForst of [true, false]) {
    await t.test(flyttenForst ? 'flytten först' : 'valet först', async (t2) => {
      const v = await start(t2);
      // Skärmen visade listans nya klipp som förval på kortet, utan rad.
      const valet = (tx: Tx) => sparaKlippval(
        tx, { dealerId: DOCKA, klipp: v.eget, revision: null, val: 'forval', visatForval: { klipp: ny, revision: null } }, lasFilmen(v), v.tva.paket,
      );
      const [, sist] = flyttenForst ? await efterVarandra(v, v.flytten, valet) : await efterVarandra(v, valet, v.flytten);
      assert.ok(nekad(sist));
      assert.deepEqual(await forvalen(v), [flyttenForst ? ny : v.eget]);
      // Skärmen läser om, och då går det andra också. Det som valdes sist gäller.
      if (flyttenForst) await satt(v, v.tva, v.eget, 'forval');
      else assert.equal((await gor(v.studio, async (tx) => flyttaOverValen(tx, { dealerId: DOCKA, lista: v.tva.lista, forslag: begart(await vilande(v, v.tva)) }, v.tva.paket))).utfall, 'sparat');
      assert.deepEqual(await forvalen(v), [v.eget]);
      assert.partialDeepStrictEqual(await raden(v, ny), { val: 'variant', beskrivning: 'Flyttad', vilande: false });
    });
  }
});

test('flytten och Lägg ut: det låsta är allt före eller allt efter flytten, och ändras aldrig sedan', async (t) => {
  for (const flyttenForst of [true, false]) {
    await t.test(flyttenForst ? 'flytten först' : 'Lägg ut först', async (t2) => {
      const v = await start(t2);
      const klart = (svar: PromiseSettledResult<Schemasvar>): Schemasvar => {
        assert.ok(svar.status === 'fulfilled', String(svar.status === 'rejected' && svar.reason));
        return svar.value;
      };
      const utlagt = flyttenForst ? klart((await efterVarandra(v, v.flytten, v.lagg))[1]) : (await efterVarandra(v, v.lagg, v.flytten))[0];
      const schemat = await last(v, utlagt);
      assert.deepEqual([schemat[ny.id], schemat[gammal.id]], [flyttenForst ? 'forval, Flyttad' : 'forval', undefined]);
      const [fore, nasta] = [await lasta(v), await gor(v.studio, v.lagg)];
      assert.equal((await last(v, nasta))[ny.id], 'forval, Flyttad');
      const nu = new Set(await lasta(v));
      assert.deepEqual(fore.filter((en) => !nu.has(en)), []);
    });
  }
});

test('samma flytt två gånger samtidigt ger en ändring', async (t) => {
  const v = await start(t);
  const [ena, andra] = await efterVarandra(v, v.flytten, v.flytten);
  assert.ok(andra.status === 'fulfilled');
  assert.deepEqual([ena.utfall, andra.value.utfall], ['sparat', 'oforandrat']);
  assert.deepEqual(andra.value.andrade.map(({ efter }) => efter), ena.andrade.map(({ efter }) => efter));
  assert.equal((await raden(v, ny))!.revision, 1);
});
