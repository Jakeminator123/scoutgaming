// Den frysta spelversionen: en ogiltig version stoppar bara nästa fönster, aldrig en runda eller den som vill lämna, och
// en version spelas på sina egna tal, också när dagens nivåer och tider är andra. Belopp är hela ören.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Spelversion } from '@scout/grund-spelbord/portar';
import { ID } from '@scout/prov-fixtur';
import { provversion } from '@scout/prov-fixtur/bordslager';
import type { Valor } from '../kontrakt/lage.ts';
import { RESULT_HOLD_MS } from '../spelbord/koordinator.ts';
import { regler } from '../spelbord/spelversion.ts';
import { BORD, korningen, kvittotal, nekas, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';

const { ett, tva } = SPELARE;
const ANDRA = ID.bord.bOppet;
const { granser: GRANSER, tider: TIDER } = provversion();
/** Går inte att spela: minsta insatsen är inte hela kronor. Databasen nekar den också, men bordet litar inte på det. */
const OGILTIG: Partial<Spelversion> = { granser: { ...GRANSER, minMinor: 550 } };
const OGILTIGT = { name: 'SpelversionFel', kod: 'granser_ogiltiga' };
/** 20 mot dealerns 17. */
const VINST: readonly Valor[] = ['10', '10', 'K', '7'];

/** Satsar tio marker på plats 3, vinner och står i settled. */
async function vunnen(bord: Provbord, vem: string, bordId = BORD): Promise<void> {
  await bord.satsa(vem, 3, 1000, { bordId });
  bord.laggSko(VINST, { bordId });
  await bord.klar(vem, { bordId });
  await bord.gor(vem, 'stand', { bordId });
}

// En ogiltig version ----------------------------------------------------------------------------------------------

test('en ogiltig version mitt i rundan: rundan betalas, bordet syns i hälsan, det andra bordet fortsätter, och en rättad öppnar', async (t) => {
  const bord = nyttBord({ bord: [BORD, ANDRA].map((id) => ({ id, versioner: [provversion()] })) });
  const korning = await korningen(t, bord);
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [3], { bordId: ANDRA });
  await vunnen(bord, ett);
  bord.kontroll.publish(BORD, OGILTIG);
  await vunnen(bord, tva, ANDRA);

  bord.tidigast((await bord.lage(tva, { bordId: ANDRA })).plan!.endAt);
  await korning.pumpa();
  assert.deepEqual([ett, tva].map((p) => bord.kontroll.balance(p)), [101_000, 101_000]);
  assert.deepEqual(bord.kontroll.settlements().map(({ bordId, insats, ater }) => [bordId, insats, ater]).sort(), [[BORD, 1000, 2000], [ANDRA, 1000, 2000]].sort());
  assert.deepEqual(korning.halsa().bord, []);

  bord.tid += RESULT_HOLD_MS;
  for (const fel of [1, 2, 3]) {
    await korning.pumpa();
    assert.deepEqual(korning.halsa().bord.map(({ bordId, fel: antal, sparrat }) => [bordId, antal, sparrat]), [[BORD, fel, fel === 3]]);
    bord.tidigast(korning.bordshalsa(BORD)!.nastaForsok);
  }
  assert.equal(korning.halsa().failed, false);
  assert.deepEqual([(await bord.lage()).phase, (await bord.lage(tva, { bordId: ANDRA })).phase], ['settled', 'bets']);

  bord.kontroll.publish(BORD, { granser: GRANSER });
  await korning.pumpa();
  const { phase, configVersion } = await bord.lage();
  assert.deepEqual([phase, configVersion, korning.halsa().bord], ['bets', 3, []]);
});

test('ingen hindras från att lämna när nästa version är ogiltig, och en rättad version öppnar det tomma bordet', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await vunnen(bord, ett);
  bord.kontroll.publish(BORD, OGILTIG);
  const { roundId, plan } = await bord.spelaKlart();
  bord.tidigast(plan!.endAt);
  const fore = await bord.helaLagret();
  await assert.rejects(bord.nasta(ett), OGILTIGT);
  assert.deepEqual(await bord.helaLagret(), fore, 'ett försök att öppna nästa fönster sparar inget');

  for (const vem of [tva, ett]) await bord.skicka(vem, 'leave', { memberGen: (await bord.lage(vem)).me.memberGen });
  const tomt = await bord.lage();
  assert.deepEqual([tomt.phase, tomt.roundId, tomt.configVersion, tomt.owners.filter(Boolean), tomt.players], ['settled', roundId, 1, [], []]);
  assert.equal(bord.kontroll.balance(ett), 101_000);

  bord.kontroll.publish(BORD, { granser: GRANSER });
  bord.tid += RESULT_HOLD_MS;
  await bord.tomKlockan();
  const { phase, configVersion } = await bord.lage();
  assert.deepEqual([phase, configVersion], ['bets', 3]);
});

test('ingen kommer in på en ogiltig version, men den som redan sitter spelar vidare på sin', async () => {
  const orort = nyttBord({ bord: [{ id: BORD, versioner: [provversion(OGILTIG)] }] });
  const tomt = await orort.helaLagret();
  await assert.rejects(orort.skicka(ett, 'join', { memberGen: 0, seats: [3], seatGens: { 3: 0 } }), OGILTIGT);
  assert.deepEqual(await orort.helaLagret(), tomt);

  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  bord.kontroll.publish(BORD, OGILTIG);
  await bord.anslut(tva, [4]);
  await bord.satsa(tva, 4, 1000);
  await bord.skicka(tva, 'clear', { windowId: (await bord.lage()).windowId });
  for (const vem of [tva, ett]) await bord.skicka(vem, 'leave', { memberGen: (await bord.lage(vem)).me.memberGen });
  // Fönstret är nu orört. Den första som sätter sig hade fått den nya versionen.
  const fore = await bord.helaLagret();
  await assert.rejects(bord.anslut(ett, [3]), OGILTIGT);
  assert.deepEqual(await bord.helaLagret(), fore);
});

// Versionens egna tal ---------------------------------------------------------------------------------------------

test('en version med andra gränser och tider än dagens nivåer spelas, avräknas och får sitt nästa fönster', async () => {
  const egen = provversion({
    sprak: 'sv', granser: { forval: 'borttagen', minMinor: 1100, maxMinor: 3300, sidoMaxMinor: 700, pafyllningMinor: 1300, markerMinor: [1100, 700] },
    tider: { insatsMs: 7000, beslutMs: 3000, ledMs: 0, kortMs: 1 },
  });
  const bord = nyttBord({ bord: [{ id: BORD, versioner: [egen] }] });
  await bord.anslut(ett, [3]);
  await nekas(bord.satsa(ett, 3, 700), 'LIMITS');
  for (let i = 0; i < 3; i++) await bord.satsa(ett, 3, 1100);
  await nekas(bord.satsa(ett, 3, 1100), 'LIMITS');
  await bord.satsa(ett, 3, 700, { field: 'tp' });
  await bord.skicka(ett, 'refill');
  const oppet = await bord.lage();
  assert.deepEqual([oppet.deadline, oppet.settings.language, bord.kontroll.balance(ett)], [bord.tid + 7000, 'sv', 101_300]);

  // Fyra kort à 1 ms, sedan 3 000 ms att välja. 20 mot 17, och ingen träff på 10, K och 10.
  bord.laggSko(VINST);
  bord.tid += 7000;
  await bord.tomKlockan();
  const { plan, actionDeadline } = await bord.lage();
  assert.deepEqual([plan!.startAt, plan!.endAt, actionDeadline], [bord.tid, bord.tid + 4, bord.tid + 3004]);
  bord.tid += 3004;
  await bord.tomKlockan();
  const avgjord = await bord.lage();
  assert.deepEqual([avgjord.phase, kvittotal(avgjord.me.lastSettlement)], ['settled', { roundId: avgjord.roundId, insats: 4000, ater: 6600 }]);
  assert.equal(bord.kontroll.balance(ett), 103_900);
  bord.tid += RESULT_HOLD_MS;
  await bord.tomKlockan();
  const nasta = await bord.lage();
  assert.deepEqual([nasta.phase, nasta.configVersion, nasta.settings.limits], ['bets', 1, { min: 1100, max: 3300, sideMax: 700 }]);
});

test('en publicering mitt i rundan ändrar varken rundans tider eller dess version', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 1000);
  bord.laggSko(['5', '10', '4', '7', '2', 'K']);
  await bord.klar(ett);
  bord.kontroll.publish(BORD, { sprak: 'sv', tider: { insatsMs: 1000, beslutMs: 1000, ledMs: 9000, kortMs: 9000 } });
  await bord.gor(ett, 'hit');
  const { plan, actionDeadline, settings } = await bord.lage();
  assert.deepEqual([plan!.endAt - bord.tid, actionDeadline! - plan!.endAt, settings.language], [1200, 15_000, 'en']);
  await bord.gor(ett, 'hit');
  await bord.spelaKlart();
  assert.deepEqual(bord.kontroll.rundor().map(({ spelversion, avgjord }) => [spelversion, avgjord !== null]), [[1, true]]);
  assert.equal(bord.kontroll.balance(ett), 101_000);
  bord.tid += RESULT_HOLD_MS + 1200;
  await bord.tomKlockan();
  await bord.satsa(ett, 3, 1000);
  const nasta = await bord.lage();
  assert.deepEqual([nasta.configVersion, nasta.settings.language, nasta.deadline], [2, 'sv', bord.tid + 1000]);
});

const medGranser = (andrat: object): Spelversion => provversion({ granser: { ...GRANSER, ...andrat } });
const medTider = (andrat: object): Spelversion => provversion({ tider: { ...TIDER, ...andrat } });

test('tal utanför intervallen går inte att spela', () => {
  const fel = {
    granser_ogiltiga: [
      ...[0, -500, 0.5, '500', null, undefined, Number.NaN, 2 ** 53].flatMap((tal) => [{ minMinor: tal }, { maxMinor: tal }, { sidoMaxMinor: tal }, { markerMinor: [500, tal] }]),
      ...[-100, 0.5, '500', null, undefined].map((tal) => ({ pafyllningMinor: tal })),
      { minMinor: 1000, maxMinor: 900 }, { markerMinor: [] }, { markerMinor: Array(13).fill(500) }, { markerMinor: 500 }, { markerMinor: '500' },
    ].map(medGranser),
    tider_ogiltiga: [
      ...[0, -1, 600_001, 1.5, '1', null, undefined].flatMap((tal) => [{ insatsMs: tal }, { beslutMs: tal }]),
      ...[-1, 60_001, 1.5, '1', null, undefined].flatMap((tal) => [{ ledMs: tal }, { kortMs: tal }]), { kortMs: 0 },
    ].map(medTider),
    sprak_ogiltigt: ['', 'no', 'EN', 'constructor', null].map((sprak) => provversion({ sprak: sprak as 'sv' })),
  };
  for (const [kod, versioner] of Object.entries(fel)) {
    for (const version of versioner) assert.throws(() => regler(version), { name: 'SpelversionFel', kod }, JSON.stringify(version));
  }
  for (const [falt, kod] of [['granser', 'granser_ogiltiga'], ['tider', 'tider_ogiltiga']] as const) {
    assert.throws(() => regler(provversion({ [falt]: null } as object)), { kod });
  }
});

test('intervallens ändar går att spela, och talen är versionens', () => {
  const { limits, chips, refill } = regler(medGranser({ minMinor: 100, maxMinor: 100, sidoMaxMinor: 100, pafyllningMinor: 0, markerMinor: Array(12).fill(100) }));
  assert.deepEqual([limits, chips, refill], [{ min: 100, max: 100, sideMax: 100 }, Array(12).fill(100), 0]);
  for (const [insatsMs, beslutMs, ledMs, kortMs] of [[1, 1, 0, 1], [600_000, 600_000, 60_000, 60_000]]) {
    const { betMs, actionMs, leadMs, cardMs } = regler(medTider({ insatsMs, beslutMs, ledMs, kortMs }));
    assert.deepEqual([betMs, actionMs, leadMs, cardMs], [insatsMs, beslutMs, ledMs, kortMs]);
  }
});
