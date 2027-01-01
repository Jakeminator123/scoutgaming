// Den nya scenen vid en ny version av spelet: när den hämtas, när den visas, och allt som gör att den förra är kvar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Spelscen } from '@scout/innehall-scener/format';
import { type Scenbytesval, skapaScenbyte } from '../scenbytet.ts';
import type { Scenpaket } from '../scenpaket.ts';
import { lugn } from './oppnat.ts';
import { FILMSCENEN, KLIPPEN, SCENEN } from './scen.ts';

const paket = (version: number, over: Partial<Scenpaket> = {}): Scenpaket => ({ version, scen: SCENEN, klipp: [], utseende: null, ...over });
const NYTT = paket(2, { scen: FILMSCENEN, klipp: KLIPPEN });
type Svar = Scenpaket | null | 'kastar' | 'hanger';

function uppstallning(svar: (nr: number, version: number) => Svar | Promise<Svar>, forst = 1) {
  const timrar = new Map<number, { gor: () => void; vid: number }>(), fragor: { version: number; avbryt: AbortSignal }[] = [], visat: [Scenpaket, boolean][] = [], hallet: boolean[] = [];
  let nu = 0, nr = 0, pagar = 0, flest = 0;
  const hamta: Scenbytesval['hamta'] = async (version, avbryt) => {
    fragor.push({ version, avbryt });
    flest = Math.max(flest, ++pagar);
    avbryt.addEventListener('abort', () => { pagar--; }, { once: true });
    const ett = await svar(fragor.length, version);
    if (ett === 'hanger') return new Promise(() => {});
    pagar--;
    if (ett === 'kastar') throw new Error('nätet');
    return ett;
  };
  const byte = skapaScenbyte({
    paket: paket(forst), hamta, hall: (ja) => void hallet.push(ja), visa: (ny, omstart) => visat.push([ny, omstart]),
    tid: { satt(gor, ms) { timrar.set(++nr, { gor, vid: nu + ms }); return nr; }, rensa: (id) => void timrar.delete(id as number) },
  });
  const ga = async (ms: number): Promise<void> => {
    await lugn();
    nu += ms;
    for (const [id, { gor, vid }] of timrar) if (vid <= nu && timrar.delete(id)) gor();
    await lugn();
  };
  const lage = async (phase: 'bets' | 'round' | 'settled', fonster: number, configVersion: number): Promise<void> => {
    byte.lage({ phase, windowId: `fonster-${fonster}`, configVersion });
    await lugn();
  };
  return { byte, lage, ga, fragor, visat, hallet, timrar, versioner: () => visat.map(([{ version }]) => version), flest: () => flest };
}

test('aldrig mitt i en giv: det nya hämtas under rundan och visas i nästa fönster', async () => {
  const r = uppstallning(() => NYTT);
  await r.lage('bets', 1, 1);
  await r.lage('round', 1, 1);
  assert.equal(r.fragor.length, 0);
  // Bolaget lägger ut en ny version mitt i rundan.
  for (const fas of ['round', 'round', 'settled'] as const) {
    await r.lage(fas, 1, 2);
    await r.ga(1_000);
    assert.deepEqual([r.fragor.length, r.visat], [1, []], fas);
  }
  await r.lage('bets', 2, 2);
  assert.deepEqual(r.visat, [[NYTT, true]]);
  await r.lage('round', 2, 2);
  await r.lage('bets', 3, 2);
  assert.deepEqual([r.fragor.length, r.visat.length, r.timrar.size], [1, 1, 0]);
});

test('nästa fönster: den nya versionen kommer med fönstret och visas genast, och en version till byter igen', async () => {
  const r = uppstallning((_, version) => ({ ...NYTT, version, scen: { ...FILMSCENEN, version } as Spelscen }));
  await r.lage('bets', 2, 2);
  assert.deepEqual(r.versioner(), [2]);
  await r.lage('round', 2, 2);
  await r.lage('bets', 3, 4);
  await r.lage('bets', 3, 4);
  assert.deepEqual([r.versioner(), r.fragor.map(({ version }) => version)], [[2, 4], [2, 4]]);
  // En äldre version än den som visas ger ingen fråga.
  await r.lage('bets', 4, 3);
  assert.equal(r.fragor.length, 2);
});

test('ett sent svar: kommer det mitt i given väntar det på nästa fönster, efter 10 sekunder gäller det inte, och bara en fråga är ute', async () => {
  const svar = Promise.withResolvers<Svar>();
  const r = uppstallning((nr) => (nr === 1 ? svar.promise : NYTT));
  await r.lage('bets', 2, 2);
  await r.lage('round', 2, 2);
  svar.resolve(NYTT);
  await r.ga(500);
  assert.deepEqual(r.visat, []);
  await r.lage('bets', 3, 2);
  assert.deepEqual([r.versioner(), r.fragor.length], [[2], 1]);

  const sent = Promise.withResolvers<Svar>();
  const hanger = uppstallning((nr, version) => (nr === 1 ? sent.promise : { ...NYTT, version }));
  await hanger.lage('bets', 2, 2);
  await hanger.ga(9_900);
  // Medan frågan är ute kommer både ett nytt fönster och en ny version.
  await hanger.lage('bets', 3, 3);
  assert.deepEqual([hanger.fragor.length, hanger.fragor[0]!.avbryt.aborted], [1, false]);
  await hanger.ga(200);
  assert.deepEqual([hanger.fragor[0]!.avbryt.aborted, hanger.versioner(), hanger.flest()], [true, [3], 1]);
  sent.resolve(NYTT);
  await hanger.ga(100);
  assert.deepEqual([hanger.versioner(), hanger.timrar.size], [[3], 0]);
});

test('nej, fel och ett svar för en annan version: den förra är kvar, och nästa fönster frågar igen', async () => {
  for (const fel of [null, 'kastar', { ...NYTT, version: 3 }] as const) {
    const r = uppstallning((nr) => (nr < 3 ? fel : NYTT));
    for (const fonster of [2, 3]) {
      for (const fas of ['bets', 'bets', 'round', 'settled'] as const) await r.lage(fas, fonster, 2);
      assert.deepEqual([r.fragor.length, r.visat], [fonster - 1, []], String(fel));
    }
    await r.lage('bets', 4, 2);
    assert.deepEqual([r.fragor.length, r.versioner()], [3, [2]], String(fel));
  }
  // Stängs bordet avbryts frågan, och ett svar därefter visas inte.
  const svar = Promise.withResolvers<Svar>(), r = uppstallning(() => svar.promise);
  await r.lage('bets', 2, 2);
  r.byte.stang();
  svar.resolve(NYTT);
  await r.ga(0);
  await r.lage('bets', 3, 2);
  assert.deepEqual([r.visat, r.fragor.length, r.fragor[0]!.avbryt.aborted, r.timrar.size], [[], 1, true, 0]);
});

test('samma bild: är scenen, klippen och listan lika byts bara versionen, och bara en ny lista startar inte om bilden', async () => {
  const kopia = structuredClone(paket(2));
  const r = uppstallning((_, version) => (version === 2 ? kopia : paket(3, { utseende: { bakgrunder: [], bord: [] } })));
  await r.lage('bets', 2, 2);
  const [forst, omstart] = r.visat[0]!;
  assert.deepEqual([forst.version, omstart, forst.scen === SCENEN], [2, false, true]);
  await r.lage('bets', 3, 3);
  const [sedan, igen] = r.visat[1]!;
  assert.deepEqual([sedan.version, igen, sedan.scen === SCENEN, sedan.klipp === forst.klipp, sedan.utseende], [3, false, true, true, { bakgrunder: [], bord: [] }]);
});

test('öppnad mitt i en giv efter bolagets byte: ingen dealer syns förrän rundans egen är hämtad, och den nya kommer i nästa fönster', async () => {
  const FILMEN = paket(1, { scen: FILMSCENEN, klipp: KLIPPEN });
  for (const fas of ['round', 'settled', 'bets'] as const) {
    const svar = Promise.withResolvers<Svar>();
    const r = uppstallning((_, version) => (version === 1 ? svar.promise : paket(version)), 2);
    await r.lage(fas, 1, 1);
    assert.deepEqual([r.hallet, r.visat], [[true], []], fas);
    svar.resolve(FILMEN);
    await r.ga(0);
    assert.deepEqual([r.hallet, r.visat], [[true, false], [[FILMEN, true]]], fas);
    await r.lage('round', 1, 1);
    await r.lage('settled', 1, 1);
    assert.deepEqual([r.fragor.length, r.visat.length], [1, 1], fas);
    await r.lage('bets', 2, 2);
    assert.deepEqual([r.versioner(), r.visat[1]![0].scen, r.fragor.map(({ version }) => version), r.hallet.length, r.timrar.size], [[1, 2], SCENEN, [1, 2], 2, 0], fas);
  }
  // Ett nej, ett fel och tio sekunder utan svar: sidans egen scen visas, utan en ny fråga.
  for (const svar of [null, 'kastar', 'hanger'] as const) {
    const r = uppstallning(() => svar, 2);
    await r.lage('round', 1, 1);
    await r.ga(9_900);
    assert.deepEqual(r.hallet, svar === 'hanger' ? [true] : [true, false], String(svar));
    await r.ga(200);
    for (const fas of ['round', 'settled'] as const) await r.lage(fas, 1, 1);
    await r.lage('bets', 2, 2);
    assert.deepEqual([r.hallet, r.visat, r.fragor.length], [[true, false], [], 1], String(svar));
  }
  // Hinner nästa fönster före svaret gäller sidans scen, och det sena svaret visas aldrig.
  const sent = Promise.withResolvers<Svar>(), r = uppstallning(() => sent.promise, 2);
  await r.lage('settled', 1, 1);
  await r.lage('bets', 2, 2);
  sent.resolve(FILMEN);
  await r.ga(0);
  await r.lage('round', 2, 2);
  assert.deepEqual([r.hallet, r.visat, r.fragor.length], [[true, false], [], 1]);
  // Den som öppnar sidan i rätt version väntar aldrig.
  const ratt = uppstallning(() => NYTT);
  await ratt.lage('round', 1, 1);
  await ratt.lage('bets', 2, 2);
  assert.deepEqual([ratt.hallet, ratt.versioner()], [[], [2]]);
});
