// Spelversionen mot databasen: en version är fryst genom fönster, runda och avräkning, och en ny gäller från nästa fönster.
// Versionerna läggs ut med publiceringens egen kod. Bara tal som provaRegler aldrig ger läggs in med SQL. Belopp är hela ören.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Bordslager, Klockenhet, Lasplan } from '@scout/grund-spelbord/portar';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Bordslage, Valor } from '../kontrakt/lage.ts';
import { RESULT_HOLD_MS } from '../spelbord/koordinator.ts';
import type { Bordstillstand, Utkorgsinnehall } from '../spelbord/typer.ts';
import { type Bordet, bordMot, korningen, kvittotal, nekas, SPELARE } from './bordshjalp.ts';
import {
  allt, avrakningar, type Databasbas, lagret, laggInVersion, laggSko, laggUtSpel, nyVersion, pglite, sattSpelet, START, type Utlagt,
} from './databashjalp.ts';

const { ett, tva } = SPELARE;
/** 20 mot dealerns 17. */
const VINST: readonly Valor[] = ['10', '10', 'K', '7'];
/** Bolaget byter språk och nivå, så att det syns vilken version som gäller. Utan val lägger hjälpen ut sv och casual. */
const ANNAN = { sprak: 'en', forval: 'prive' } as const;
const CASUAL = { min: 100, max: 50_000, sideMax: 5_000 };
const PRIVE = { min: 500, max: 200_000, sideMax: 20_000 };
const OGILTIGT = { name: 'SpelversionFel', kod: 'granser_ogiltiga' };

// Facit, läst som ägaren ------------------------------------------------------------------------------------------

/** Bordets rader i kedjan av ett visst slag, i ordning. */
async function kedjan(bas: Databasbas, { bordId }: Utlagt, typ: string): Promise<Record<string, unknown>[]> {
  const { rows } = await bas.admin.query<{ payload: string }>(
    'SELECT payload FROM play.table_audit WHERE table_id = $1 AND type = $2 ORDER BY seq', [bordId, typ],
  );
  return rows.map(({ payload }) => JSON.parse(payload) as Record<string, unknown>);
}
/** Rundornas version, och om de är avgjorda, i den ordning de spelades. */
async function rundorna(bas: Databasbas, { bordId }: Utlagt): Promise<[number, boolean][]> {
  const { rows } = await bas.admin.query<{ version: number; avgjord: boolean }>(
    'SELECT game_version AS version, settled_at IS NOT NULL AS avgjord FROM play.rounds WHERE table_id = $1 ORDER BY started_at', [bordId],
  );
  return rows.map(({ version, avgjord }) => [version, avgjord]);
}
/** Versionens rad som text. Den ändras aldrig. */
async function versionsraden(bas: Databasbas, { spelId }: Utlagt, version: number): Promise<string> {
  const { rows } = await bas.admin.query<{ rad: string }>(
    'SELECT row_to_json(v)::text AS rad FROM publish.game_versions v WHERE v.game_id = $1 AND v.version = $2', [spelId, version],
  );
  assert.ok(rows[0], `version ${version} finns inte`);
  return rows[0].rad;
}
const saldo = async (bord: Bordet, vem: string): Promise<number> => (await bord.lager.read.funds(vem)).available;

// Bordet ----------------------------------------------------------------------------------------------------------

async function upplagt(t: TestContext) {
  const bas = await pglite(t);
  const spel = await laggUtSpel(bas);
  const random = deterministicRandom('bordet');
  let fran = 0;
  return {
    bas,
    spel,
    /** En egen koordinator och ett eget lager, som i en ny process. Porten delas, annars kommer samma id:n en gång till. */
    process: (start = START): Bordet => bordMot(lagret(bas), { start, bordId: spel.bordId, random, fran: (fran += 1000) }),
  };
}

/** Satsar tio marker på plats 3, får 20 mot 17 och stannar. Rundan är sedan bara inte avräknad. */
async function vunnen(bas: Databasbas, bord: Bordet, vem: string, { bordId }: Utlagt): Promise<void> {
  await bord.satsa(vem, 3, 1000, { bordId });
  await laggSko(bas, bordId, VINST);
  await bord.klar(vem, { bordId });
  await bord.gor(vem, 'stand', { bordId });
}

/** Bara klockan driver, från insatsen till avräkningen. Spelaren är uppkopplad, och varje steg har samma version. */
async function klockanSpelar(bord: Bordet, { bordId }: Utlagt, version: number): Promise<Bordslage> {
  for (let varv = 0; varv < 12; varv++) {
    const lage = await bord.lage();
    assert.equal(lage.configVersion, version, `versionen i ${lage.phase}`);
    if (lage.phase === 'settled') return lage;
    bord.tidigast(lage.actionDeadline ?? lage.plan?.endAt ?? lage.deadline);
    await bord.koordinator.seen(bordId, ett);
    await bord.tomKlockan();
  }
  throw new Error('Klockan avgjorde aldrig rundan.');
}

// Fryst genom fönster, runda och avräkning --------------------------------------------------------------------------

test('versionen är fryst genom fönster, runda och avräkning, också för en ny koordinator', async (t) => {
  const { bas, spel, process } = await upplagt(t);
  const forsta = process();
  await forsta.anslut(ett, [0]);
  const oppet = await forsta.lage();
  const raden = await versionsraden(bas, spel, 1);
  assert.deepEqual([oppet.configVersion, oppet.settings.language, oppet.settings.limits], [1, 'sv', CASUAL]);
  assert.equal(await nyVersion(bas, spel, ANNAN), 2);

  const bord = process();
  const { settings, windowId, configVersion } = await bord.lage();
  assert.deepEqual([configVersion, windowId, settings], [1, oppet.windowId, oppet.settings]);
  await bord.satsa(ett, 0, 100); // en marker som version 2 inte har
  await bord.klar(ett);
  assert.equal((await bord.lage()).phase, 'round');
  const klar = await klockanSpelar(bord, spel, 1);
  assert.equal(await versionsraden(bas, spel, 1), raden);
  assert.deepEqual([await rundorna(bas, spel), (await avrakningar(bas, spel.bordId)).length], [[[1, true]], 1]);

  bord.tidigast(klar.plan!.endAt);
  await bord.nasta(ett);
  const nasta = await bord.lage();
  assert.deepEqual([nasta.phase, nasta.configVersion, nasta.settings.language, nasta.settings.limits], ['bets', 2, 'en', PRIVE]);
  assert.notEqual(nasta.windowId, oppet.windowId);
  await nekas(bord.satsa(ett, 0, 100), 'INVALID_CHIP');
});

test('en ny version med samma tal rör inte ett öppet fönster, och gäller bara från nästa', async (t) => {
  const { bas, spel, process } = await upplagt(t);
  const forsta = process();
  await forsta.anslut(ett, [0]);
  await forsta.satsa(ett, 0, 100);
  await forsta.klar(ett);
  const { plan } = await klockanSpelar(forsta, spel, 1);
  forsta.tidigast(plan!.endAt);
  await forsta.nasta(ett);

  const oppet = await forsta.lage(), raden = await versionsraden(bas, spel, 1), sparat = await allt(bas);
  assert.equal(await nyVersion(bas, spel), 2);
  assert.deepEqual(await allt(bas), sparat, 'publiceringen skriver inget vid bordet');
  assert.equal(await versionsraden(bas, spel, 1), raden);
  const [{ version: _v, request_id: gammal, published_at: _p, ...fore }, { version: _w, request_id: ny, published_at: _q, ...efter }] =
    [raden, await versionsraden(bas, spel, 2)].map((rad) => JSON.parse(rad) as Record<string, unknown>) as [Record<string, unknown>, Record<string, unknown>];
  assert.deepEqual(efter, fore, 'bara numret, tiden och begäran skiljer');
  assert.notEqual(ny, gammal);

  const bord = process(forsta.tid);
  const samma = await bord.lage();
  assert.deepEqual([samma.configVersion, samma.windowId], [1, oppet.windowId]);
  await bord.satsa(ett, 0, 100);
  await bord.klar(ett);
  const klar = await klockanSpelar(bord, spel, 1);
  bord.tidigast(klar.plan!.endAt);
  await bord.nasta(ett);
  const nasta = await bord.lage();
  assert.deepEqual([nasta.phase, nasta.configVersion], ['bets', 2]);
  assert.notEqual(nasta.windowId, oppet.windowId);
  assert.deepEqual({ ...nasta.settings, configVersion: 1 }, oppet.settings);
  assert.deepEqual(await rundorna(bas, spel), [[1, true], [1, true]]);
});

// En publicering mitt i en runda ------------------------------------------------------------------------------------

test('version 2 läggs ut mitt i rundan: den spelas klart på version 1, också av en ny koordinator, och nästa fönster följer 2', async (t) => {
  const { bas, spel, process } = await upplagt(t);
  const forsta = process();
  await forsta.anslut(ett, [3]);
  await forsta.anslut(tva, [4]);
  await forsta.satsa(ett, 3, 1000);
  await forsta.satsa(tva, 4, 1000);
  // Den andra får 19 och den första 11, som dubblas till 21. Dealern har 17.
  await laggSko(bas, spel.bordId, ['10', '6', '9', '9', '5', '8', 'K']);
  await forsta.klar(ett);
  await forsta.klar(tva);
  const { phase, settings } = await forsta.lage();
  assert.equal(phase, 'round');

  assert.equal(await nyVersion(bas, spel, ANNAN), 2);
  await forsta.gor(tva, 'stand');
  const bord = process(forsta.tid);
  const mitt = await bord.lage();
  assert.deepEqual([mitt.phase, mitt.configVersion, mitt.settings], ['round', 1, settings]);
  await bord.gor(ett, 'double');
  const klar = await bord.spelaKlart();
  assert.deepEqual([klar.phase, klar.configVersion, klar.settings], ['settled', 1, settings]);
  assert.deepEqual(await avrakningar(bas, spel.bordId), [[ett, 2000, 4000], [tva, 1000, 2000]]);
  assert.deepEqual([await saldo(bord, ett), await saldo(bord, tva)], [102_000, 101_000]);
  // Varje steg i rundan är planerat med version 1, också de två som spelarna gör efter publiceringen. Klockans steg: se nästa fall.
  assert.deepEqual((await kedjan(bas, spel, 'presentation.plan')).map(({ language }) => language), ['sv', 'sv', 'sv']);
  assert.deepEqual(await rundorna(bas, spel), [[1, true]]);

  bord.tid += RESULT_HOLD_MS;
  await bord.tomKlockan();
  const nasta = await bord.lage();
  assert.deepEqual([nasta.phase, nasta.configVersion, nasta.settings.language, nasta.settings.limits], ['bets', 2, 'en', PRIVE]);
  assert.deepEqual(await kedjan(bas, spel, 'presentation.window'), [{ windowId: nasta.windowId, configVersion: 2 }]);
  await nekas(bord.satsa(ett, 3, 100), 'INVALID_CHIP');
  await bord.satsa(ett, 3, 500);
});

test('version 2 läggs ut i ett fönster med insats: klockan ensam startar, svarar på försäkringen, stannar och avräknar på version 1', async (t) => {
  const { bas, spel, process } = await upplagt(t);
  const bord = process();
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 100); // under version 2:s minsta insats
  assert.equal(await nyVersion(bas, spel, ANNAN), 2);
  // 16 mot dealerns ess, som ger frågan om försäkring och sedan 18.
  await laggSko(bas, spel.bordId, ['10', 'A', '6', '7']);

  for (const slag of ['window.close', 'insurance.timeout', 'turn.autostand', 'round.settle']) {
    const { deadline, actionDeadline, plan } = await bord.lage();
    bord.tidigast(actionDeadline ?? plan?.endAt ?? deadline);
    await bord.koordinator.seen(spel.bordId, ett);
    const iTur = await bord.koordinator.dueTicks(bord.tid, {});
    assert.deepEqual(iTur.map(({ kind }) => kind), [slag]);
    assert.equal((await bord.koordinator.tick(iTur[0]!)).outcome, 'applied', slag);
  }
  // Starten, försäkringen och stannandet. Språket visar vilken version varje steg räknade med: läget säger alltid rundans.
  assert.deepEqual((await kedjan(bas, spel, 'presentation.plan')).map(({ language }) => language), ['sv', 'sv', 'sv']);
  assert.deepEqual([await rundorna(bas, spel), await avrakningar(bas, spel.bordId)], [[[1, true]], [[ett, 100, 0]]]);
  assert.equal(await saldo(bord, ett), 99_900);

  bord.tid += RESULT_HOLD_MS;
  await bord.tomKlockan();
  const nasta = await bord.lage();
  assert.deepEqual([nasta.phase, nasta.configVersion, nasta.settings.language, nasta.settings.limits], ['bets', 2, 'en', PRIVE]);
});

test('rundans rad och round.started säger samma version, vem som än startar rundan och hur många versioner som läggs ut', async (t) => {
  const { bas, spel, process } = await upplagt(t);
  const bord = process();
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 1000);
  assert.equal(await nyVersion(bas, spel, ANNAN), 2);
  await bord.klar(ett); // spelaren startar, på fönstrets version och inte den nyaste
  assert.equal((await bord.lage()).phase, 'round');
  assert.equal(await nyVersion(bas, spel, { forval: 'high' }), 3);
  await bord.spelaKlart();
  bord.tid += RESULT_HOLD_MS;
  await bord.tomKlockan();

  // Ingen runda spelades på version 2.
  assert.equal((await bord.lage()).configVersion, 3);
  await bord.satsa(ett, 3, 10_000);
  assert.equal(await nyVersion(bas, spel), 4);
  bord.tidigast((await bord.lage()).deadline);
  await bord.tomKlockan(); // klockan startar
  const iRundan = await bord.lage();
  assert.deepEqual([iRundan.phase, iRundan.configVersion], ['round', 3]);
  assert.deepEqual(await rundorna(bas, spel), [[1, true], [3, false]]);
  await bord.spelaKlart();

  const startade = (await kedjan(bas, spel, 'round.started')).map(({ configVersion }) => configVersion);
  assert.deepEqual([await rundorna(bas, spel), startade], [[[1, true], [3, true]], [1, 3]]);
  assert.deepEqual((await avrakningar(bas, spel.bordId)).map(([vem, insats]) => [vem, insats]), [[ett, 1000], [ett, 10_000]]);
});

test('en paus mitt i rundan: den avräknas, och nästa fönster kommer först när spelet öppnas, på den version som gäller då', async (t) => {
  const { bas, spel, process } = await upplagt(t);
  const bord = process();
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 1000);
  await laggSko(bas, spel.bordId, VINST);
  await bord.klar(ett);
  await sattSpelet(bas, spel, 'paused');
  assert.equal(await nyVersion(bas, spel, ANNAN), 2);
  const klar = await bord.spelaKlart();
  assert.deepEqual([klar.phase, klar.configVersion, await saldo(bord, ett)], ['settled', 1, 101_000]);
  assert.deepEqual([await rundorna(bas, spel), await avrakningar(bas, spel.bordId)], [[[1, true]], [[ett, 1000, 2000]]]);

  bord.tid += RESULT_HOLD_MS;
  assert.deepEqual(await bord.tomKlockan(), []);
  assert.deepEqual((await bord.nasta(ett)).result, { op: 'next', version: klar.version });
  const kvar = await bord.lage();
  assert.deepEqual([kvar.phase, kvar.windowId, kvar.configVersion], ['settled', klar.windowId, 1]);

  await sattSpelet(bas, spel, 'live');
  await bord.tomKlockan();
  const nasta = await bord.lage();
  assert.deepEqual([nasta.phase, nasta.configVersion, nasta.settings.limits], ['bets', 2, PRIVE]);
  assert.notEqual(nasta.windowId, klar.windowId);
});

// En version som inte går att spela ---------------------------------------------------------------------------------

/** Ingen sidoinsats alls: det enda som databasen tar emot och regler() nekar. */
async function laggInOspelbar(bas: Databasbas, bord: Bordet, spel: Utlagt): Promise<number> {
  const { granser, tider } = await bord.lager.read.version(spel.bordId);
  return laggInVersion(bas, spel, { granser: { ...granser, sidoMaxMinor: 0 }, tider });
}

test('en ospelbar version mitt i rundan: rundan betalas, bordet syns i hälsan, det andra bordet går vidare, och en rättad öppnar', async (t) => {
  const { bas, spel, process } = await upplagt(t);
  const annat = await laggUtSpel(bas);
  const bord = process();
  const korning = await korningen(t, bord);
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [3], annat);
  await vunnen(bas, bord, ett, spel);
  assert.equal(await laggInOspelbar(bas, bord, spel), 2);
  await vunnen(bas, bord, tva, annat);

  bord.tidigast((await bord.lage(tva, annat)).plan!.endAt);
  await korning.pumpa();
  assert.deepEqual([await avrakningar(bas, spel.bordId), await avrakningar(bas, annat.bordId)], [[[ett, 1000, 2000]], [[tva, 1000, 2000]]]);
  assert.deepEqual([await saldo(bord, ett), await saldo(bord, tva)], [101_000, 101_000]);
  assert.deepEqual(korning.halsa().bord, []);

  bord.tid += RESULT_HOLD_MS;
  for (const fel of [1, 2, 3]) {
    await korning.pumpa();
    assert.deepEqual(korning.halsa().bord.map(({ bordId, fel: antal, sparrat }) => [bordId, antal, sparrat]), [[spel.bordId, fel, fel === 3]]);
    bord.tidigast(korning.bordshalsa(spel.bordId)!.nastaForsok);
  }
  assert.equal(korning.halsa().failed, false);
  assert.deepEqual([(await bord.lage()).phase, (await bord.lage(tva, annat)).phase], ['settled', 'bets']);

  assert.equal(await nyVersion(bas, spel), 3);
  await korning.pumpa();
  const { phase, configVersion } = await bord.lage();
  assert.deepEqual([phase, configVersion, korning.halsa().bord], ['bets', 3, []]);
});

test('en ospelbar version hindrar ingen från att lämna och släpper in ingen, och en rättad öppnar det tomma bordet', async (t) => {
  const { bas, spel, process } = await upplagt(t);
  const bord = process();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await vunnen(bas, bord, ett, spel);
  await laggInOspelbar(bas, bord, spel);
  const { roundId, plan } = await bord.spelaKlart();
  bord.tidigast(plan!.endAt);
  const avgjort = await allt(bas);
  await assert.rejects(bord.nasta(ett), OGILTIGT);
  assert.deepEqual(await allt(bas), avgjort, 'ett försök att öppna nästa fönster sparar inget');

  for (const vem of [tva, ett]) await bord.skicka(vem, 'leave', { memberGen: (await bord.lage(vem)).me.memberGen });
  const tomt = await bord.lage();
  assert.deepEqual([tomt.phase, tomt.roundId, tomt.configVersion, tomt.owners.filter(Boolean), tomt.players], ['settled', roundId, 1, [], []]);
  assert.equal(await saldo(bord, ett), 101_000);
  assert.equal(await nyVersion(bas, spel), 3);
  bord.tid += RESULT_HOLD_MS;
  await bord.tomKlockan();
  const oppet = await bord.lage();
  assert.deepEqual([oppet.phase, oppet.configVersion], ['bets', 3]);

  // Fönstret är orört, så den första som sätter sig hade fått den nya versionen.
  assert.equal(await laggInOspelbar(bas, bord, spel), 4);
  const fore = await allt(bas);
  await assert.rejects(bord.anslut(ett, [3]), OGILTIGT);
  assert.deepEqual(await allt(bas), fore);
  assert.equal(await nyVersion(bas, spel), 5);
  await bord.anslut(ett, [3]);
  assert.equal((await bord.lage()).configVersion, 5);
});

// Versionens egna tal -----------------------------------------------------------------------------------------------

test('en version med andra gränser och tider än dagens förval spelas av klockan, avräknas och får sitt nästa fönster', async (t) => {
  const { bas, spel, process } = await upplagt(t);
  assert.equal(await laggInVersion(bas, spel, {
    granser: { forval: 'borttagen', minMinor: 1100, maxMinor: 3300, sidoMaxMinor: 1100, pafyllningMinor: 1300, markerMinor: [1100, 2200] },
    tider: { insatsMs: 7000, beslutMs: 3000, ledMs: 0, kortMs: 1 },
  }), 2);
  const bord = process();
  await bord.anslut(ett, [3]);
  await nekas(bord.satsa(ett, 3, 1000), 'INVALID_CHIP'); // en marker i dagens förval
  await bord.satsa(ett, 3, 2200);
  await nekas(bord.satsa(ett, 3, 2200), 'LIMITS');
  await bord.satsa(ett, 3, 1100);
  await bord.satsa(ett, 3, 1100, { field: 'tp' });
  await nekas(bord.satsa(ett, 3, 1100, { field: 'tp' }), 'LIMITS');
  await bord.skicka(ett, 'refill');
  const oppet = await bord.lage();
  assert.deepEqual([oppet.configVersion, oppet.deadline, await saldo(bord, ett)], [2, bord.tid + 7000, 101_300 - 4400]);

  // Fyra kort à 1 ms, sedan 3 000 ms att välja. 20 mot 17, och ingen träff på 10, K och 10.
  await laggSko(bas, spel.bordId, VINST);
  bord.tid += 7000;
  await bord.tomKlockan();
  const { plan, actionDeadline } = await bord.lage();
  assert.deepEqual([plan!.startAt, plan!.endAt, actionDeadline], [bord.tid, bord.tid + 4, bord.tid + 3004]);
  bord.tid += 3004;
  await bord.tomKlockan();
  const avgjord = await bord.lage();
  assert.deepEqual([avgjord.phase, avgjord.configVersion, kvittotal(avgjord.me.lastSettlement)], ['settled', 2, { roundId: avgjord.roundId, insats: 4400, ater: 6600 }]);
  assert.deepEqual([await avrakningar(bas, spel.bordId), await rundorna(bas, spel)], [[[ett, 4400, 6600]], [[2, true]]]);
  assert.equal(await saldo(bord, ett), 103_500);
  bord.tid += RESULT_HOLD_MS;
  await bord.tomKlockan();
  const nasta = await bord.lage();
  assert.deepEqual([nasta.phase, nasta.configVersion, nasta.settings.limits], ['bets', 2, { min: 1100, max: 3300, sideMax: 1100 }]);
});

test('databasens ytterligheter går att spela: de längsta tiderna, tolv marker, en enda insats och ingen påfyllning', async (t) => {
  const { bas, spel, process } = await upplagt(t);
  const markerMinor = Array<number>(12).fill(100);
  await laggInVersion(bas, spel, {
    granser: { forval: 'a', minMinor: 100, maxMinor: 100, sidoMaxMinor: 100, pafyllningMinor: 0, markerMinor },
    tider: { insatsMs: 600_000, beslutMs: 600_000, ledMs: 60_000, kortMs: 60_000 },
  });
  const bord = process();
  await bord.anslut(ett, [3]);
  await nekas(bord.skicka(ett, 'refill'), 'REFILL_REFUSED');
  await bord.satsa(ett, 3, 100);
  await nekas(bord.satsa(ett, 3, 100), 'LIMITS');
  const oppet = await bord.lage();
  assert.deepEqual([oppet.deadline, oppet.settings.chips], [bord.tid + 600_000, markerMinor]);

  // 11 som dubblas till 21, över versionens högsta insats. Dealern har 17.
  await laggSko(bas, spel.bordId, ['6', '10', '5', '7', 'K']);
  await bord.klar(ett);
  const { plan, actionDeadline } = await bord.lage();
  assert.deepEqual([plan!.endAt - bord.tid, actionDeadline! - bord.tid], [300_000, 900_000]);
  await bord.gor(ett, 'double');
  const visas = (await bord.lage()).plan!;
  assert.ok(visas.endAt - visas.startAt >= 120_000, 'ledtiden och minst ett kort');
  // Korten tar längre tid att visa än en frånvaro får vara, så provet håller henne uppkopplad.
  bord.tidigast(visas.endAt);
  await bord.koordinator.seen(spel.bordId, ett);
  await bord.tomKlockan();
  assert.deepEqual([await avrakningar(bas, spel.bordId), await saldo(bord, ett)], [[[ett, 200, 400]], 100_200]);
  bord.tid += RESULT_HOLD_MS;
  await bord.tomKlockan();
  const nasta = await bord.lage();
  assert.deepEqual([nasta.phase, nasta.configVersion, nasta.me.seats], ['bets', 2, [3]]);
});

// En publicering kring en avgjord runda. Minnets variant av alla fallen står i avgjort-bord.test.ts. ----------------

/** Räknar varje läsning av den aktuella versionen inne i en enhet. */
function avlyssnat(lager: Bordslager) {
  type Kor = (plan: Lasplan, slag: string, gor: (tx: Klockenhet) => Promise<unknown>) => Promise<unknown>;
  const aktuella: string[] = [];
  const runLocked = lager.runLocked as Kor;
  const bevakat: Kor = (plan, slag, gor) =>
    runLocked(plan, slag, (tx) => gor({
      ...tx,
      versioner: {
        ...tx.versioner,
        aktuell: (bordId) => {
          aktuella.push(bordId);
          return tx.versioner.aktuell(bordId);
        },
      },
    }));
  return { lager: { ...lager, runLocked: bevakat as typeof lager.runLocked }, aktuella };
}
async function stall(t: TestContext) {
  const bas = await pglite(t);
  const spel = await laggUtSpel(bas);
  const { lager, aktuella } = avlyssnat(lagret(bas));
  // Ett enda försök: en låsplan som inte räcker fäller provet.
  const bord = bordMot(lager, { start: START, bordId: spel.bordId, maxLockAttempts: 1 });
  const fonstren = () => kedjan(bas, spel, 'presentation.window');
  /** En runda är spelad och bordet lämnat: ett tomt fönster som är bundet till version 1. */
  const tomtEfterSpel = async (): Promise<Bordslage> => {
    await bord.anslut(ett, [2]);
    assert.deepEqual(aktuella, [spel.bordId], 'den som öppnar bordet läser den aktuella versionen en gång');
    await bord.satsa(ett, 2, 500);
    await bord.klar(ett);
    await bord.spelaKlart();
    await bord.nasta(ett);
    await bord.skicka(ett, 'leave', { memberGen: (await bord.lage()).me.memberGen });
    const tomt = await bord.lage(tva);
    assert.deepEqual([tomt.phase, tomt.configVersion, tomt.deadline], ['bets', 1, null]);
    assert.deepEqual(tomt.owners, Array(7).fill(null));
    assert.ok(tomt.bets.every(({ main, pp, tp }) => main + pp + tp === 0));
    assert.ok(tomt.presentationVer > 0, 'det tomma fönstret har sin egen presentation');
    aktuella.length = 0;
    return tomt;
  };
  return { bas, spel, bord, aktuella, fonstren, tomtEfterSpel };
}

test('en publicering under en avgjord runda gäller fönstret som öppnas, och den avgjorda rundan har kvar sin version', async (t) => {
  const { bas, spel, bord, fonstren } = await stall(t);
  await bord.anslut(ett, [3, 4, 5]);
  for (const plats of [3, 5]) await bord.satsa(ett, plats, 500);
  await bord.klar(ett);
  const avgjord = await bord.spelaKlart();
  await nyVersion(bas, spel, ANNAN);
  const kvar = await bord.lage();
  assert.deepEqual([kvar.configVersion, kvar.settings], [1, avgjord.settings]);
  await bord.nasta(tva);
  const lage = await bord.lage(tva);
  assert.deepEqual([lage.phase, lage.configVersion, lage.settings.limits], ['bets', 2, PRIVE]);
  assert.deepEqual((await fonstren()).at(-1), { windowId: lage.windowId, configVersion: 2 });
  assert.deepEqual(await rundorna(bas, spel), [[1, true]]);
});

test('en publicering till ett tomt bord gäller när den första sätter sig, som ett nytt fönster', async (t) => {
  const { bas, spel, bord, aktuella, fonstren, tomtEfterSpel } = await stall(t);
  const tomt = await tomtEfterSpel();
  await nyVersion(bas, spel, ANNAN);
  bord.tid += 3 * 3_600_000;
  await bord.tomKlockan();
  assert.equal((await bord.lage(tva)).configVersion, 1, 'inget som tiden driver binder om det tomma fönstret');
  assert.deepEqual(aktuella, [], 'klockan läser inte den aktuella versionen');

  const { result, snapshot } = await bord.anslut(tva, [4]);
  assert.deepEqual(aktuella, [spel.bordId]);
  assert.deepEqual((result as { seats: number[] }).seats, [4]);
  assert.deepEqual([snapshot.phase, snapshot.configVersion, snapshot.settings.limits], ['bets', 2, PRIVE]);
  assert.notEqual(snapshot.windowId, tomt.windowId);
  assert.deepEqual(snapshot.owners, [null, null, null, null, tva, null, null]);
  assert.equal(snapshot.presentationVer, tomt.presentationVer + 1);
  assert.deepEqual((await fonstren()).at(-1), { windowId: snapshot.windowId, configVersion: 2 });
  const { windowAt } = (await bord.lager.read.room(spel.bordId))!.tillstand as Bordstillstand;
  assert.deepEqual(windowAt, { windowId: snapshot.windowId, at: bord.tid });
  // Den sista raden i utkorgen är det nya fönstret på den nya versionen.
  const levererade: { ver: number; payload: unknown }[] = [];
  await bord.koordinator.deliverOutbox(async (rad) => {
    levererade.push(rad);
    return 'applied';
  }, {});
  const { ver, payload } = levererade.at(-1)!, { kind, configVersion, windowId } = (payload as Utkorgsinnehall).presentation;
  assert.deepEqual([ver, kind, configVersion, windowId], [snapshot.presentationVer, 'window', 2, snapshot.windowId]);
  await nekas(bord.satsa(tva, 4, 100), 'INVALID_CHIP'); // den förra versionens marker är borta
  await bord.satsa(tva, 4, 2500);
  assert.equal((await bord.lage(tva)).bets[4]!.main, 2500);
});

for (const [vad, medInsats] of [['en insats', true], ['en plats utan insats', false]] as const) {
  test(`en publicering rör inte ett fönster med ${vad}: den som sätter sig får samma version och samma fönster`, async (t) => {
    const { bas, spel, bord, aktuella } = await stall(t);
    await bord.anslut(ett, [2]);
    if (medInsats) await bord.satsa(ett, 2, 500);
    const fore = await bord.lage();
    await nyVersion(bas, spel, ANNAN);
    aktuella.length = 0;
    await bord.anslut(tva, [4]);
    assert.deepEqual(aktuella, [], 'ett fönster som någon har läser aldrig den aktuella versionen');
    const lage = await bord.lage(tva);
    for (const falt of ['configVersion', 'windowId', 'bets', 'deadline', 'presentationVer', 'settings'] as const) assert.deepEqual(lage[falt], fore[falt], falt);
    assert.equal(lage.configVersion, 1);
    assert.deepEqual(lage.owners, [null, null, ett, null, tva, null, null]);
  });
}

test('utan en ny version behåller den första som sätter sig det tomma fönstret', async (t) => {
  const { spel, bord, aktuella, fonstren, tomtEfterSpel } = await stall(t);
  const tomt = await tomtEfterSpel();
  const fore = await fonstren();
  await bord.anslut(tva, [4]);
  assert.deepEqual(aktuella, [spel.bordId]);
  const lage = await bord.lage(tva);
  for (const falt of ['configVersion', 'windowId', 'presentationVer'] as const) assert.equal(lage[falt], tomt[falt], falt);
  assert.deepEqual(await fonstren(), fore, 'inget nytt fönster');
  assert.deepEqual(lage.owners, [null, null, null, null, tva, null, null]);
});
