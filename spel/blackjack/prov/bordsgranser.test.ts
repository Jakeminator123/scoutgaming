// Nivåernas gränser vid bordet, från publiceringen till insatsen. Belopp är hela ören och skrivna för hand.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Spelversion } from '@scout/grund-spelbord/portar';
import { provversion } from '@scout/prov-fixtur/bordslager';
import type { Gransniva, Sprak } from '../kontrakt/granser.ts';
import type { Insats } from '../kontrakt/lage.ts';
import { RORELSETIDER } from '../kontrakt/tider.ts';
import { provaRegler, regler, SpelversionFel } from '../spelbord/spelversion.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { BORD, kommandoId, kvittotal, nekas, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';

const { ett, tva } = SPELARE;
/** Rörelsernas tider räknas om med varje rörelsepaket, och prov/tider.test.ts vaktar talen. Här prövas att de når bordet. */
const TIDER = { insatsMs: 20_000, beslutMs: 15_000, ledMs: RORELSETIDER.leadMs, kortMs: RORELSETIDER.cardMs };
const NIVAER: Record<Gransniva, Spelversion['granser']> = {
  casual: { forval: 'casual', minMinor: 100, maxMinor: 50_000, sidoMaxMinor: 5000, pafyllningMinor: 50_000, markerMinor: [100, 500, 1000, 2500, 5000, 10_000] },
  prive: { forval: 'prive', minMinor: 500, maxMinor: 200_000, sidoMaxMinor: 20_000, pafyllningMinor: 100_000, markerMinor: [500, 1000, 2500, 5000, 10_000, 50_000] },
  high: { forval: 'high', minMinor: 10_000, maxMinor: 2_500_000, sidoMaxMinor: 100_000, pafyllningMinor: 5_000_000, markerMinor: [10_000, 50_000, 100_000, 500_000, 1_000_000, 2_500_000] },
};
/** Ett bord på nivån, med spelare som har råd med allt. */
const bordPa = (niva: Gransniva): Provbord =>
  nyttBord({
    bord: [{ id: BORD, versioner: [provversion({ granser: NIVAER[niva], tider: TIDER })] }],
    spelare: Object.values(SPELARE).map((id) => ({ id, saldo: 20_000_000 })),
  });

/** marker och antal ger tillsammans exakt nivåns högsta insats, och sida dess högsta sidoinsats. */
const VID_BORDET = [
  { niva: 'casual', frammande: 50_000, minsta: 100, marker: 10_000, antal: 5, sida: 5000, antalSida: 1 },
  { niva: 'prive', frammande: 100, minsta: 500, marker: 50_000, antal: 4, sida: 10_000, antalSida: 2 },
  { niva: 'high', frammande: 100, minsta: 10_000, marker: 2_500_000, antal: 1, sida: 100_000, antalSida: 1 },
] as const;
for (const { niva, frammande, minsta, marker, antal, sida, antalSida } of VID_BORDET) {
  test(`${niva}: bara nivåns marker, insatsen till högst max, sidoinsatsen till högst sitt tak, och nivåns påfyllning`, async () => {
    const { maxMinor, sidoMaxMinor, pafyllningMinor } = NIVAER[niva];
    const bord = bordPa(niva);
    await bord.anslut(ett, [3, 4]);
    await nekas(bord.satsa(ett, 3, frammande), 'INVALID_CHIP');
    await bord.satsa(ett, 3, minsta);
    for (let i = 0; i < antal; i++) await bord.satsa(ett, 4, marker);
    for (const field of ['pp', 'tp'] as const) {
      for (let i = 0; i < antalSida; i++) await bord.satsa(ett, 4, sida, { field });
      await nekas(bord.satsa(ett, 4, minsta, { field }), 'LIMITS');
    }
    await nekas(bord.satsa(ett, 4, minsta), 'LIMITS');
    const { bets } = await bord.lage();
    assert.deepEqual([bets[3], bets[4]], [{ main: minsta, pp: 0, tp: 0 }, { main: maxMinor, pp: sidoMaxMinor, tp: sidoMaxMinor }]);

    const commandId = kommandoId(900);
    await bord.skicka(ett, 'refill', { amount: 1 }, { commandId });
    await bord.skicka(ett, 'refill', { amount: 1 }, { commandId });
    assert.equal(bord.kontroll.balance(ett), 20_000_000 + pafyllningMinor);
    assert.deepEqual(bord.kontroll.ledger().map(({ slag, belopp }) => [slag, belopp]), [['refill', pafyllningMinor]]);
  });
}

test('ett öppet fönster behåller sin version och sina insatser, och nästa fönster får den som är publicerad då', async () => {
  const bord = bordPa('casual');
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await bord.satsa(ett, 3, 2500);
  await bord.satsa(tva, 4, 2500);
  bord.kontroll.publish(BORD, { granser: NIVAER.high });
  await bord.satsa(ett, 3, 2500);
  const oppet = await bord.lage();
  assert.deepEqual([oppet.configVersion, oppet.bets[3]!.main, oppet.bets[4]!.main], [1, 5000, 2500]);
  await bord.klar(ett);
  await bord.klar(tva);
  const avgjord = await bord.spelaKlart();
  assert.equal(avgjord.configVersion, 1);
  bord.tidigast(avgjord.plan!.endAt);
  await bord.nasta(ett);
  const nytt = await bord.lage();
  assert.equal(nytt.configVersion, 2);
  assert.notEqual(nytt.windowId, oppet.windowId);
  await nekas(bord.satsa(ett, 3, 2500), 'INVALID_CHIP');
  await bord.satsa(ett, 3, 10_000);
  assert.equal((await bord.lage()).bets[3]!.main, 10_000);
});

test('den som sitter över en runda behåller kvittot från sin egen senaste', async () => {
  const bord = bordPa('prive');
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await bord.satsa(ett, 3, 2500);
  await bord.satsa(tva, 4, 2500);
  // 20 och 20 mot dealerns 17.
  bord.laggSko(['10', '10', '9', '10', '10', '8']);
  await bord.klar(ett);
  await bord.klar(tva);
  const forsta = await bord.spelaKlart();
  const kvitto = (await bord.lage(tva)).me.lastSettlement;
  assert.deepEqual(kvittotal(kvitto), { roundId: forsta.roundId, insats: 2500, ater: 5000 });

  bord.tidigast(forsta.plan!.endAt);
  await bord.nasta(ett);
  await bord.satsa(ett, 3, 1000);
  // 19 mot 20.
  bord.laggSko(['10', 'K', '9', 'Q']);
  await bord.klar(ett);
  const andra = await bord.spelaKlart();
  assert.notEqual(andra.roundId, forsta.roundId);
  assert.deepEqual(kvittotal((await bord.lage(ett)).me.lastSettlement), { roundId: andra.roundId, insats: 1000, ater: 0 });
  assert.deepEqual((await bord.lage(tva)).me.lastSettlement, kvitto, 'med händerna och dealerns kort från hans egen runda');
});

// Hela kronor och publiceringen -----------------------------------------------------------------------------------

test('en insats som inte är hela kronor nekas innan plånboken och kärnan ser den', async () => {
  const medSenaste = async (insats: Insats) => {
    const bord = bordPa('prive');
    await bord.anslut(ett, [3]);
    bord.kontroll.mutateRoom(BORD, (rad) => { (rad as unknown as Bordstillstand).lastBets[ett] = { 3: insats }; });
    return { bord, upprepa: async () => bord.skicka(ett, 'repeat', { windowId: (await bord.lage()).windowId }) };
  };
  for (const insats of [{ main: 1050, pp: 0, tp: 0 }, { main: 1000, pp: 550, tp: 0 }, { main: 1000, pp: 0, tp: 501 }]) {
    const { bord, upprepa } = await medSenaste(insats);
    const fore = await bord.helaLagret();
    await nekas(upprepa(), 'LIMITS');
    assert.deepEqual(await bord.helaLagret(), fore);
  }
  const hel = { main: 1000, pp: 500, tp: 500 };
  const { bord, upprepa } = await medSenaste(hel);
  await upprepa();
  assert.deepEqual((await bord.lage()).bets[3], hel);
});

test('publiceringen ger nivåns tal och de fasta tiderna, och bordet spelar på dem', () => {
  for (const [forval, granser] of Object.entries(NIVAER)) {
    for (const sprak of ['sv', 'en'] as const) {
      const prov = provaRegler({ sprak, forval });
      assert.deepEqual(prov, { spel: 'blackjack', sprak, granser, tider: TIDER });
      assert.deepEqual(regler(provversion({ version: 7, sprak: prov.sprak, granser: prov.granser, tider: prov.tider })), {
        configVersion: 7, language: sprak, limits: { min: granser.minMinor, max: granser.maxMinor, sideMax: granser.sidoMaxMinor },
        chips: granser.markerMinor, refill: granser.pafyllningMinor, betMs: 20_000, actionMs: 15_000, ...RORELSETIDER,
      });
    }
  }
});

test('en okänd nivå och ett okänt språk går inte att publicera', () => {
  for (const forval of ['', 'Prive', 'vip', '__proto__', 'constructor', 'toString', null, undefined, 1, ['prive']]) {
    assert.throws(() => provaRegler({ sprak: 'sv', forval: forval as string }), { code: 'studio_invalid_room_game_config' }, String(forval));
  }
  for (const sprak of ['', 'SV', 'no', 'constructor', null, undefined, ['sv']]) {
    assert.throws(() => provaRegler({ sprak: sprak as Sprak, forval: 'prive' }), { name: 'SpelversionFel', kod: 'sprak_ogiltigt' }, String(sprak));
  }
});

test('ett eget belopp eller en egen tid i publiceringen läses aldrig, och en ändrad lista når inte nästa', () => {
  const egna = { minMinor: 1, maxMinor: 9_999_999, sidoMaxMinor: 9_999_999, pafyllningMinor: 9_999_999, markerMinor: [1] };
  const tider = { insatsMs: 1, beslutMs: 1, ledMs: 0, kortMs: 1 };
  const val = { sprak: 'sv', forval: 'prive', ...egna, granser: egna, limits: egna, ...tider, tider } as const;
  const forsta = provaRegler(val);
  assert.deepEqual(forsta, { spel: 'blackjack', sprak: 'sv', granser: NIVAER.prive, tider: TIDER });
  Reflect.set(forsta.granser, 'minMinor', 1);
  Reflect.set(forsta.granser.markerMinor, 0, 1);
  assert.deepEqual(provaRegler(val).granser, NIVAER.prive);
});

test('en version där något belopp inte är hela kronor går inte att spela', () => {
  const { granser } = provversion();
  assert.doesNotThrow(() => regler(provversion()));
  for (const fel of [{ minMinor: 550 }, { maxMinor: 200_050 }, { sidoMaxMinor: 200_001 }, { pafyllningMinor: 100_099 }, { markerMinor: [100, 550] }]) {
    assert.throws(() => regler(provversion({ granser: { ...granser, ...fel } })), (e) => e instanceof SpelversionFel && e.kod === 'granser_ogiltiga', JSON.stringify(fel));
  }
});
