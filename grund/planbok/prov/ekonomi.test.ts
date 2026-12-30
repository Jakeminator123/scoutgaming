// Bolagets och chefens rapport, lästa som webben. Beloppen är hela ören och räknade för hand.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { type Lasbevis, transaktion, type Tx } from '@scout/grund-databas';
import { ID, NU } from '@scout/prov-fixtur';
import { aktivaSpelare, bolagsrapport, chefsrapport, type Period } from '../rapport.ts';
import { avraknad, lasbevis, type Provbas, rigga } from './hjalp.ts';

const { a1, a2, b1, b2, scout1, scout2 } = ID.spelare;
const DYGN = 86_400_000;
/** NU är 2030-01-01 kl. 12 UTC. */
const dagarForNu = (dagar: number): Date => new Date(NU.getTime() - dagar * DYGN);
const MANADEN: Period = { fran: dagarForNu(30), till: NU };
const INGEN_SCOUT = { rundor: 0, insats: 0, ater: 0 };

type Rapport<T> = (tx: Tx, bevis: Lasbevis, i: { period: Period }) => Promise<T>;

const forBolag = <T>(bas: Provbas, bolagId: string, rapport: Rapport<T>, period = MANADEN): Promise<T> =>
  transaktion(bas.som('webb'), (tx) => rapport(tx, lasbevis(tx, { slag: 'bolag', bolagId }, 'rapport.lasa'), { period }), { lage: 'las' });

const forAlla = <T>(bas: Provbas, rapport: Rapport<T>, period = MANADEN): Promise<T> =>
  transaktion(bas.som('webb'), (tx) => rapport(tx, lasbevis(tx, { slag: 'alla' }, 'rapport.lasa_alla'), { period }), { lage: 'las' });

/** Bord, spelare, insats, åter, dagar före NU och runda. */
type Kort = [bord: string, spelare: string, insats: number, ater: number, dagar: number, rundaId?: string];
const laggIn = (bas: Provbas, [bord, spelare, insats, ater, dagar, rundaId]: Kort): Promise<string> =>
  avraknad(bas.admin, { bord, spelare, insats, ater, vid: dagarForNu(dagar), ...(rundaId === undefined ? {} : { rundaId }) });

/** Ett till spel hos bordets bolag, i en annan valuta: en kopia av bordets spel, version och bord. Svaret är det nya bordet. */
const spelIValuta = (bas: Provbas, bord: string, valuta: string): Promise<string> =>
  transaktion(bas.admin, async (tx) => {
    const [spelId, bordId] = [randomUUID(), randomUUID()];
    // Varje rad får egna id:n för begäran. En tabell utan kolumnen bortser från den.
    const kopia = (tabell: string, villkor: string, nytt: Record<string, string>) =>
      tx.query(
        `INSERT INTO ${tabell} SELECT (jsonb_populate_record(r, $2::jsonb
           || jsonb_build_object('request_id', gen_random_uuid(), 'create_request_id', gen_random_uuid()))).* FROM ${tabell} r
         WHERE ${villkor} = (SELECT game_id FROM play.tables WHERE id = $1::uuid)`,
        [bord, JSON.stringify(nytt)],
      );
    await kopia('publish.games', 'r.id', { id: spelId, currency: valuta });
    await kopia('publish.game_versions', 'r.game_id', { game_id: spelId });
    await kopia('play.tables', 'r.game_id', { id: bordId, game_id: spelId });
    return bordId;
  });

test('bolagets rapport har en rad per spel och dag, och hittar aldrig på ett spel eller en dag', async (t) => {
  const bas = await rigga(t);
  const { oppet, pausat, borttaget, bOppet } = ID.bord;
  const rader: Kort[] = [
    [oppet, a1, 2_000, 1_500, 1], [oppet, a2, 2_500, 1_000, 1], [oppet, a1, 500, 500, 2],
    [pausat, a1, 10_000, 15_000, 3], [borttaget, a2, 300, 0, 3],
    // Ett annat bolags spel, och en runda före perioden.
    [bOppet, b1, 77_700, 0, 1], [oppet, a1, 99_900, 0, 31],
  ];
  for (const rad of rader) await laggIn(bas, rad);
  const rad = (spelId: string, dag: string, rundor: number, insats: number, ater: number, netto: number) =>
    ({ spelId, dag, valuta: 'SEK', rundor, insats, ater, netto, varavScout: INGEN_SCOUT });
  assert.deepEqual(await forBolag(bas, ID.bolag.a, bolagsrapport), [
    rad(ID.spel.pausat, '2029-12-29', 1, 10_000, 15_000, -5_000),
    // Ett borttaget spel har kvar sina rundor.
    rad(ID.spel.borttaget, '2029-12-29', 1, 300, 0, 300),
    rad(ID.spel.oppet, '2029-12-30', 1, 500, 500, 0),
    rad(ID.spel.oppet, '2029-12-31', 2, 4_500, 2_500, 2_000),
  ]);
  assert.deepEqual((await forBolag(bas, ID.bolag.b, bolagsrapport)).map((ett) => [ett.spelId, ett.insats]), [[ID.spel.bOppet, 77_700]]);
  assert.deepEqual(await forBolag(bas, ID.bolag.avstangt, bolagsrapport), []);
});

test('två bolag med två valutor ger fyra rader, och inget läggs ihop över valutan', async (t) => {
  const bas = await rigga(t);
  const { oppet, bOppet } = ID.bord;
  const [oppetEur, bOppetSek] = [await spelIValuta(bas, oppet, 'EUR'), await spelIValuta(bas, bOppet, 'SEK')];
  const rader: Kort[] = [
    [oppet, a1, 10_000, 8_000, 1], [oppet, a2, 5_000, 0, 2], [oppetEur, scout2, 1_000, 3_000, 1],
    [bOppet, b1, 400, 0, 1], [bOppetSek, scout1, 70, 20, 1],
  ];
  for (const rad of rader) await laggIn(bas, rad);
  assert.deepEqual(await forAlla(bas, chefsrapport), [
    { bolagId: ID.bolag.a, valuta: 'EUR', aktiva: 1, rundor: 1, insats: 1_000, ater: 3_000, netto: -2_000,
      varavScout: { rundor: 1, insats: 1_000, ater: 3_000 } },
    { bolagId: ID.bolag.a, valuta: 'SEK', aktiva: 2, rundor: 2, insats: 15_000, ater: 8_000, netto: 7_000, varavScout: INGEN_SCOUT },
    { bolagId: ID.bolag.b, valuta: 'EUR', aktiva: 1, rundor: 1, insats: 400, ater: 0, netto: 400, varavScout: INGEN_SCOUT },
    { bolagId: ID.bolag.b, valuta: 'SEK', aktiva: 1, rundor: 1, insats: 70, ater: 20, netto: 50,
      varavScout: { rundor: 1, insats: 70, ater: 20 } },
  ]);
  // Samma dag i två valutor är två rader också i bolagets rapport.
  const dagen = (await forBolag(bas, ID.bolag.a, bolagsrapport)).filter((rad) => rad.dag === '2029-12-31');
  assert.deepEqual(dagen.map((rad) => [rad.valuta, rad.insats, rad.netto]).sort(), [['EUR', 1_000, -2_000], ['SEK', 10_000, 2_000]]);
});

test('flera spelare i samma runda är en runda, och Scouts del står för sig', async (t) => {
  const bas = await rigga(t);
  const { oppet } = ID.bord;
  const delad = await laggIn(bas, [oppet, a1, 1_000, 2_000, 1]);
  await laggIn(bas, [oppet, a2, 3_000, 0, 1, delad]);
  await laggIn(bas, [oppet, scout1, 50, 125, 1, delad]);
  await laggIn(bas, [oppet, a1, 500, 500, 1]);
  await laggIn(bas, [oppet, scout1, 200, 0, 1]);
  const facit = { valuta: 'SEK', rundor: 3, insats: 4_750, ater: 2_625, netto: 2_125, varavScout: { rundor: 2, insats: 250, ater: 125 } };
  const bolagets = await forBolag(bas, ID.bolag.a, bolagsrapport);
  assert.deepEqual(bolagets, [{ spelId: ID.spel.oppet, dag: '2029-12-31', ...facit }]);
  assert.deepEqual(await forAlla(bas, chefsrapport), [{ bolagId: ID.bolag.a, aktiva: 3, ...facit }]);
  // Scouts spelare räknas på spelets bolag, aldrig på Scout.
  assert.deepEqual(await forBolag(bas, ID.bolag.scout, bolagsrapport), []);
  assert.ok([a1, a2, scout1, delad].every((id) => !JSON.stringify(bolagets).includes(id)), 'inga spelare och inga rundor lämnas ut');
});

test('en spelare hos två bolag är en aktiv spelare', async (t) => {
  const bas = await rigga(t);
  const { oppet, bOppet } = ID.bord;
  const bOppetSek = await spelIValuta(bas, bOppet, 'SEK');
  const rader: Kort[] = [
    [oppet, scout1, 100, 0, 1], [oppet, scout1, 100, 0, 2], [bOppetSek, scout1, 100, 0, 3], [oppet, a1, 100, 0, 1],
    [bOppet, b1, 100, 0, 1], [bOppet, b2, 100, 0, 1], [oppet, a2, 100, 0, 40],
  ];
  for (const rad of rader) await laggIn(bas, rad);
  assert.deepEqual(await forAlla(bas, aktivaSpelare), [{ valuta: 'EUR', aktiva: 2 }, { valuta: 'SEK', aktiva: 2 }]);
  const perBolag = (await forAlla(bas, chefsrapport)).filter((rad) => rad.valuta === 'SEK').map((rad) => rad.aktiva);
  assert.deepEqual(perBolag, [2, 1], 'summan över bolagen hade blivit tre');
});

test('perioden tar med sin början men inte sitt slut, och dagen är UTC', async (t) => {
  const bas = await rigga(t);
  const midnatt = Date.parse('2029-12-15T00:00:00.000Z');
  const period = { fran: new Date(midnatt - DYGN), till: new Date(midnatt + DYGN) };
  // Insatsen säger vilken runda det är: precis före perioden, på början, runt midnatt, sist i perioden och på slutet.
  const tider = [[1, -DYGN - 1], [2, -DYGN], [4, -1], [8, 0], [16, DYGN - 1], [32, DYGN]] as const;
  for (const [insats, fran] of tider) {
    await avraknad(bas.admin, { bord: ID.bord.oppet, spelare: a1, insats, ater: 0, vid: new Date(midnatt + fran) });
  }
  // Sessionens tidszon får aldrig flytta en runda till en annan dag.
  for (const zon of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles']) {
    const rader = await forBolag(bas, ID.bolag.a, async (tx, bevis, i) => {
      await tx.query(`SET LOCAL TIME ZONE '${zon}'`);
      return bolagsrapport(tx, bevis, i);
    }, period);
    assert.deepEqual(rader.map((rad) => [rad.dag, rad.rundor, rad.insats]), [['2029-12-14', 2, 6], ['2029-12-15', 2, 24]], zon);
  }
  assert.deepEqual((await forAlla(bas, chefsrapport, period)).map((rad) => [rad.rundor, rad.insats]), [[4, 30]]);
  const ingenting = { fran: period.till, till: period.till };
  assert.deepEqual(await forAlla(bas, aktivaSpelare, ingenting), []);
});

test('en omvänd, ogiltig eller för lång period nekas i stället för att kortas', async (t) => {
  const bas = await rigga(t);
  await laggIn(bas, [ID.bord.oppet, a1, 100, 0, 365]);
  const ett366 = { fran: dagarForNu(366), till: NU };
  assert.equal((await forBolag(bas, ID.bolag.a, bolagsrapport, ett366)).length, 1);
  assert.equal((await forAlla(bas, chefsrapport, ett366)).length, 1);
  assert.equal((await forAlla(bas, aktivaSpelare, ett366)).length, 1);
  const fel: Period[] = [
    { fran: NU, till: dagarForNu(1) },
    { fran: new Date(NU.getTime() - 366 * DYGN - 1), till: NU },
    { fran: new Date(NaN), till: NU },
    { fran: NU, till: new Date(NaN) },
  ];
  for (const period of fel) {
    await assert.rejects(forBolag(bas, ID.bolag.a, bolagsrapport, period), RangeError);
    await assert.rejects(forAlla(bas, chefsrapport, period), RangeError);
    await assert.rejects(forAlla(bas, aktivaSpelare, period), RangeError);
  }
});

test('ett läsfel kastas och blir aldrig noll kronor', async (t) => {
  const bas = await rigga(t);
  assert.deepEqual(await forAlla(bas, chefsrapport), [], 'utan rundor är svaret tomt, och det är inget fel');
  // En summa som inte går att återge exakt är också ett läsfel, aldrig en avrundning.
  for (const spelare of [a1, a2]) await laggIn(bas, [ID.bord.oppet, spelare, Number.MAX_SAFE_INTEGER, 0, 1]);
  await assert.rejects(forBolag(bas, ID.bolag.a, bolagsrapport), RangeError);
  await assert.rejects(forAlla(bas, chefsrapport), RangeError);

  await bas.admin.query('REVOKE SELECT ON play.settlements FROM webb');
  const nekad = { code: '42501' };
  await assert.rejects(forBolag(bas, ID.bolag.a, bolagsrapport), nekad);
  await assert.rejects(forAlla(bas, chefsrapport), nekad);
  await assert.rejects(forAlla(bas, aktivaSpelare), nekad);
});
