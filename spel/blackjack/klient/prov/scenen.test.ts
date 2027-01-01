// Scenen får läsa bordets ramar, men inget den gör når tillbaka till bordet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Bordet, Oppning } from '../uppstart.ts';
import { avgjortLage, BORD, giv, korten, nyHand, nyPresentation, nyttLage, RUNDA, rundlage, vandning } from './lage.ts';
import { lugn, oppnat } from './oppnat.ts';

const bygg = () => oppnat(() => assert.fail('inget kommando ska skickas'));
const min = (valorer: Parameters<typeof korten>[0]) => nyHand(3, { cards: korten(valorer, 2) });
const planen = (nr: number, startAt: number, endAt: number) => ({ id: `plan-${nr}`, startAt, endAt, turnAt: endAt });

/** Kvittot: 20 mot dealerns 19. */
const KVITTOT = {
  roundId: RUNDA, insats: 2_500, ater: 5_000, hands: [{ ...min(['5', '7', '8']), done: true, result: 5_000 }], dealer: [...korten(['10'], 4), ...korten(['9'], 7)],
};
/** En hel runda: insatsen, given, ett kort till, dealerns tur, kvittot och insamlingen. Tiden är när ramen kommer. */
const RUNDAN: readonly (readonly [number, Bordslage, Presentation?])[] = [
  [0, nyttLage({ mina: [3], serverNow: 0, insatser: { 3: { main: 2_500 } } })],
  [0, rundlage([min(['5', '7'])], { mina: [3], version: 2, serverNow: 0 }), nyPresentation([giv(2), giv(3), giv(4, null), giv(7, null, true)])],
  [6_500, rundlage([min(['5', '7', '8'])], { mina: [3], version: 4, serverNow: 6_500, actionDeadline: null, plan: planen(2, 6_500, 9_000), runda: { phase: 'dealer' } }),
    nyPresentation([giv(8), vandning(7)], { ver: 2, startAt: 6_500, endAt: 9_000 })],
  [9_000, { ...avgjortLage([], { mina: [3], version: 5, serverNow: 9_000, plan: planen(2, 6_500, 9_000), me: { available: 102_500, lastSettlement: KVITTOT } }), round: null },
    nyPresentation([{ type: 'idle' }], { ver: 3, kind: 'collect', startAt: 9_000, endAt: 9_000 })],
  [14_000, nyttLage({ mina: [3], version: 6, serverNow: 14_000, windowId: 'fonster-2', me: { available: 102_500 } }),
    nyPresentation([{ type: 'idle' }], { ver: 4, kind: 'window', windowId: 'fonster-2', startAt: 14_000, endAt: 14_000 })],
];

/** Allt som bordet visar genom rundan, när, och vad som skickas. Ett kort begärs vid 6 000. */
async function spela(scen: ((bord: Bordet) => void) | null) {
  const h = oppnat(() => Response.json({ result: { op: 'act', version: 4 }, replay: false, snapshot: { roomId: BORD } }));
  const sett: [number, Oppning][] = [];
  let nu = 0;
  const ga = async (till: number): Promise<void> => { await h.gaLugnt(till - nu); nu = till; };
  h.bord.lyssna(() => sett.push([h.bord.scenen.nu(), h.bord.las()]));
  scen?.(h.bord);
  for (const [vid, lage, presentation] of RUNDAN) {
    if (vid > 6_000 && nu < 6_000) {
      await ga(6_000);
      h.bord.tryck({ slag: 'drag', drag: 'hit' });
    }
    await ga(vid);
    h.lage(lage, presentation);
  }
  await ga(20_000);
  return { sett, skickat: h.anrop.map(({ kropp }) => kropp) };
}

/** Tömmer varje lista och skriver över varje fält, hela vägen in. */
function forstor(varde: object): void {
  for (const [falt, del] of Object.entries(varde)) {
    if (typeof del === 'object' && del !== null) forstor(del as object);
    else Reflect.set(varde, falt, null);
  }
  if (Array.isArray(varde)) varde.length = 0;
}

test('en scen som kastar, aldrig svarar, anmäler sig på nytt eller skriver i sin ram ändrar varken knappar, kort eller utfall', async () => {
  const utan = await spela(null);
  assert.deepEqual([...new Set(utan.sett.map(([, { bild }]) => bild?.fas))], ['insats', 'given', 'min_tur', 'avgjord']);
  assert.ok(utan.sett.some(([, { bild }]) => bild?.rutor[3]!.hander[0]?.utfall === 'vinst' && bild.dealer.kort.length === 2));
  assert.deepEqual([utan.skickat.length, utan.sett.at(-1)![1].bild!.saldo], [1, 102_500]);
  const scener: Record<string, (bord: Bordet) => void> = {
    kastar: ({ scenen }) => { scenen.lyssna(() => { throw new Error('bilden är trasig'); }); },
    'svarar aldrig': ({ scenen }) => { scenen.lyssna(async () => { await new Promise(() => {}); }); },
    'anmäler sig på nytt': ({ scenen }) => {
      const gor = (): void => { slapp(); slapp = scenen.lyssna(gor); };
      let slapp = scenen.lyssna(gor);
    },
    'skriver i sin ram': ({ scenen }) => { scenen.lyssna(() => forstor(scenen.las()!)); },
  };
  for (const [namn, scen] of Object.entries(scener)) {
    let horda = 0;
    const med = await spela((bord) => {
      scen(bord);
      bord.scenen.lyssna(() => { horda++; });
    });
    assert.deepEqual(med, utan, namn);
    assert.equal(horda, RUNDAN.length, `${namn}: nästa scen hörs ändå`);
  }
});

test('scenen hörs en gång per ram, när bordet är klart med den, och aldrig av ett tryck eller av tiden', async () => {
  const h = oppnat(() => Response.json({ result: { op: 'bet', version: 2 }, replay: false, snapshot: { roomId: BORD } }));
  const sett: unknown[] = [];
  h.bord.scenen.lyssna(() => sett.push([h.bord.scenen.las()!.lage.version, h.bord.sen, h.bord.las().kommando.lage]));
  h.ga(30_000);
  assert.equal(h.bord.sen, true);
  h.lage(nyttLage({ mina: [3] }));
  h.bord.tryck({ slag: 'mark', mark: 500 });
  await lugn();
  assert.equal(h.bord.las().kommando.lage, 'skickar', 'svaret har kommit, men inte läget');
  h.lage(nyttLage({ mina: [3], version: 2 }));
  await h.gaLugnt(60_000);
  assert.deepEqual(sett, [[1, false, 'ledig'], [2, false, 'ledig']]);
});

test('scenen får serverns presentation av alla slag, med insamlingen, och läget med den behållna rundan', () => {
  const h = bygg();
  const [insatsen, , dealern, kvittot, fonstret] = RUNDAN;
  h.lage(insatsen![1]);
  assert.equal(h.bord.scenen.las()!.presentation, null);
  h.lage(dealern![1], dealern![2]);
  const { round } = h.bord.scenen.las()!.lage;
  h.lage(kvittot![1], kvittot![2]);
  const betald = h.bord.scenen.las()!;
  assert.equal(kvittot![1].round, null);
  assert.deepEqual([betald.lage.phase, betald.lage.round, betald.presentation], ['settled', round, kvittot![2]]);
  h.lage(fonstret![1], fonstret![2]);
  assert.deepEqual([h.bord.scenen.las()!.lage.round, h.bord.scenen.las()!.presentation], [null, fonstret![2]]);
  // Bordets egen bild är densamma som utan presentationen.
  const utan = bygg();
  utan.lage(insatsen![1]);
  utan.lage({ ...fonstret![1], presentationVer: 0 });
  assert.deepEqual(h.bord.las().bild, utan.bord.las().bild);
});

test('ny och forsta följer ramen, också efter en återanslutning, och las ger samma objekt tills nästa ram', () => {
  const h = bygg();
  const { scenen } = h.bord;
  const ram = () => { const { ny, forsta, presentation } = scenen.las()!; return [ny, forsta, presentation!.ver]; };
  const lage = (version: number, serverNow = 0) => rundlage([min(['5', '6'])], { mina: [3], version, serverNow });
  const plan = nyPresentation([giv(2), giv(3)]);
  assert.equal(scenen.las(), null);
  h.lage(lage(1), plan);
  const forst = scenen.las();
  assert.deepEqual(ram(), [true, true, 1]);
  h.ga(4_000);
  assert.equal(scenen.las(), forst, 'kort har blivit synliga, men ingen ram har kommit');
  assert.equal(scenen.nu(), 4_000);
  h.lage(lage(2, 4_000), plan);
  assert.notEqual(scenen.las(), forst);
  assert.deepEqual(ram(), [false, false, 1]);
  h.hand('close', { code: 1006, reason: '' }); h.ga(250);
  assert.deepEqual(ram(), [false, false, 1], 'ramen ligger kvar under avbrottet');
  // En annan server, vars klocka går efter.
  h.lage(lage(2, 3_000), plan);
  assert.deepEqual([ram(), scenen.nu()], [[false, true, 1], 3_000]);
  h.lage(lage(3, 3_000), { ...plan, ver: 2 });
  assert.deepEqual(ram(), [true, false, 2]);
});

test('efter stang är scenen tyst och har ingen ram, också när en av dess lyssnare stängde bordet', () => {
  const stangt = ({ bord, timrar, kontakter }: ReturnType<typeof bygg>) => [bord.scenen.las(), timrar.size, kontakter[0]!.readyState];
  const h = bygg(), horda: string[] = [];
  const slapp = h.bord.scenen.lyssna(() => horda.push('första'));
  h.bord.scenen.lyssna(() => horda.push('andra'));
  h.lage(nyttLage());
  slapp();
  h.lage(nyttLage({ version: 2 }));
  h.bord.stang();
  assert.deepEqual([horda, stangt(h)], [['första', 'andra', 'andra'], [null, 0, 3]]);
  const g = bygg();
  g.bord.scenen.lyssna(() => { horda.push('stänger'); g.bord.stang(); });
  g.bord.scenen.lyssna(() => horda.push('för sent'));
  g.lage(nyttLage());
  assert.deepEqual([horda.at(-1), stangt(g)], ['stänger', [null, 0, 3]]);
});
