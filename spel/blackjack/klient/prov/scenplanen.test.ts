// Korten i scenen är alltid de som bordet visar, och dealern har en ruta att stå på vid varje tid.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Scenrorelse } from '@scout/innehall-scener/format';
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { dockleden, type Scenplan, scenplanen, vilan } from '../scenplanen.ts';
import { giv, korten, nyHand, nyPresentation, nyttLage, rundlage } from './lage.ts';
import { oppnat } from './oppnat.ts';
import { bildensKort, DELNINGEN, ordnade, type Ram, RUNDAN } from './rundan.ts';
import { bakningen, LANDNING, RORELSERNA } from './scen.ts';

const planerna = (ramar: readonly Ram[]): Scenplan[] => {
  const ut: Scenplan[] = [];
  for (const [, lage, presentation = null] of ramar) ut.push(scenplanen({ lage, presentation, ny: true, forsta: ut.length === 0 }, ut.at(-1) ?? null));
  return ut;
};
const id = (plan: Scenplan, nu: number): string[] => plan.kort(nu).map((kort) => kort.id).sort();
/** Bordet med en ram i taget. `prova` körs med planen vid varje steg. */
function folj(ramar: readonly Ram[], till: number, prova: (plan: Scenplan, nu: number, bild: Parameters<typeof bildensKort>[0]) => void): void {
  const h = oppnat(() => assert.fail('inget kommando ska skickas'));
  let plan: Scenplan | null = null, nu = 0;
  for (const [nr, [, lage, presentation]] of ramar.entries()) {
    h.lage(lage, presentation);
    plan = scenplanen(h.bord.scenen.las()!, plan);
    const slut = ramar[nr + 1]?.[0] ?? till, skarvar = new Set(plan.tider.flatMap((tid) => [tid - 1, tid, tid + 1]));
    for (; ; nu++) {
      if (nu % 50 === 0 || skarvar.has(nu) || nu === slut) prova(plan, h.bord.scenen.nu(), h.bord.las().bild);
      if (nu >= slut) break;
      h.ga(1);
    }
  }
}

test('vid varje tid i en hel hand är korten i scenen de som bordet visar, också med en delad hand', () => {
  for (const [namn, ramar, till] of [['rundan', RUNDAN, 20_000], ['delningen', DELNINGEN, 13_000]] as const) {
    const sett = new Set<string>();
    folj(ramar, till, (plan, nu, bild) => {
      assert.deepEqual(ordnade(plan.kort(nu)), bildensKort(bild), `${namn}, ${nu} ms`);
      sett.add(id(plan, nu).join(' '));
    });
    // Annars hade ett tomt bord räckt.
    assert.ok(sett.size >= 6, `${namn}: ${[...sett].join(' | ')}`);
  }
});

test('exakt på ett korts tid ligger det, och en millisekund före ligger det inte', () => {
  const [, given] = planerna(RUNDAN);
  const kort = ['P4H1C1', 'P4H1C2', 'DC1', 'DC2'];
  assert.equal(given!.tider.length, kort.length, 'det sista kortet, turen och slutet är samma tid');
  for (const [nr, tid] of given!.tider.entries()) {
    assert.deepEqual([id(given!, tid - 1), id(given!, tid)], [kort.slice(0, nr).sort(), kort.slice(0, nr + 1).sort()], String(tid));
  }
});

test('vid startAt ligger bara det som låg före planen, och vid turnAt och endAt ligger allt', () => {
  const [, given, dealern] = planerna(RUNDAN);
  assert.deepEqual([given!.borjan, id(given!, 0), given!.slut, id(given!, 5_000).length], [0, [], 5_000, 4]);
  assert.deepEqual([dealern!.borjan, id(dealern!, 6_500), dealern!.slut, id(dealern!, 9_000).length], [6_500, id(given!, 5_000), 9_000, 5]);
  // Säger servern att turen öppnar före planens slut är det en egen tid.
  const [, lage, presentation] = RUNDAN[1]!;
  const tidig = scenplanen({ lage: { ...lage, plan: { ...lage.plan!, turnAt: 4_900 } }, presentation: presentation!, ny: true, forsta: true }, null);
  assert.deepEqual(tidig.tider.slice(-2), [4_900, 5_000]);
});

test('avräkningen har ingen egen plan: korten ligger kvar från endAt, och dealern börjar inte om', () => {
  const [, , dealern, kvittot] = planerna(RUNDAN);
  assert.equal(kvittot, dealern);
  // Den som kommer när rundan är bokförd ser korten ur kvittot, från samma tid som utfallet.
  const [, lage, presentation] = RUNDAN[3]!;
  const sen = scenplanen({ lage, presentation: presentation!, ny: false, forsta: true }, null);
  assert.deepEqual([id(sen, 8_999), ordnade(sen.kort(9_000)), sen.tider, sen.slut], [[], ordnade(dealern!.kort(9_000)), [9_000], null]);
  assert.deepEqual(sen.leden(RORELSERNA).steg, []);
});

test('rutan för nu räknas från planens början med 30 rutor i sekunden, och går aldrig under 0', () => {
  const [, , dealern] = planerna(RUNDAN);
  assert.deepEqual([6_000, 6_500, 7_500, 7_517, 9_000].map((nu) => dealern!.ruta(nu)), [0, 0, 30, 30.51, 75]);
  // Samma ram en gång till är samma plan, och en ny presentation är en ny.
  const [, lage, presentation] = RUNDAN[2]!, ram = { lage, presentation: presentation!, ny: false, forsta: false };
  assert.equal(scenplanen(ram, dealern!), dealern);
  assert.notEqual(scenplanen({ ...ram, presentation: { ...presentation!, ver: 9 } }, dealern!).nyckel, dealern!.nyckel);
});

test('en delad hand: kortet flyttas till den nya handen direkt, och de två nya korten kommer på sina tider', () => {
  const [, delad] = planerna(DELNINGEN);
  const [forst, sist] = delad!.tider;
  assert.deepEqual(id(delad!, 6_500), ['DC1', 'DC2', 'P4H1C1', 'P4H2C1']);
  assert.deepEqual([id(delad!, forst!).length, id(delad!, sist!)], [5, ['DC1', 'DC2', 'P4H1C1', 'P4H1C2', 'P4H2C1', 'P4H2C2']]);
  const { bord, steg } = delad!.leden(RORELSERNA);
  assert.deepEqual(bord.kort.map((kort) => kort.id).sort(), ['DC1', 'DC2', 'P4H1C1', 'P4H1C2'], 'före planen låg det på den gamla handen');
  assert.deepEqual(steg.flatMap(({ lagger, tar }) => (lagger ? [[lagger.id, ...tar]] : [])), [['P4H2C1', 'P4H1C2'], ['P4H1C2'], ['P4H2C2']]);
});

test('det dolda kortet har baksidan upp tills det vänds, och en rörelse som inte kom fram blir ett kort som glider', () => {
  const [, , dealern] = planerna(RUNDAN);
  const dolt = (nu: number) => dealern!.kort(nu).find((kort) => kort.id === 'DC2')!.motiv;
  assert.deepEqual([dolt(8_999), dolt(9_000)], [null, { r: '9', s: '♠' }]);
  const { steg } = dealern!.leden(RORELSERNA);
  const utan = dockleden(steg, () => null).led;
  assert.ok(steg.some(({ klipp }) => klipp?.handling === 'ge-kort'));
  assert.deepEqual(utan.map(({ bakning, lagger, kast }) => [bakning, lagger?.id, kast]).filter(([, lagger]) => lagger), [[null, 'P4H1C3', true], [null, 'DC2', false]]);
});

/** När varje kort ligger i scenen, i ms från planens början, räknat som dockan räknar när ingen väntar på något annat. */
const landar = ({ led }: ReturnType<typeof dockleden>): [string, number][] => led.flatMap(({ bakning, lagger, kast, tidigast = 0, fart = 1 }) =>
  (lagger ? [[lagger.id, tidigast + (bakning ? (LANDNING * 1_000) / 30 : kast ? 600 : 0) / fart] as [string, number]] : []));

test('rörelsens landning, inte dess slut, hamnar på kortets tid, med och utan fil, och aldrig efter den', () => {
  const [, given, dealern] = planerna(RUNDAN);
  const bakad = (fil: string) => bakningen(RORELSERNA.find((rad) => rad.fil === fil)!);
  for (const [namn, filen] of [['alla filer', bakad], ['inga filer', () => null]] as const) {
    for (const plan of [given!, dealern!]) {
      const { steg } = plan.leden(RORELSERNA), gjorda = dockleden(steg, filen), nar = landar(gjorda);
      const tider = plan === given ? plan.tider.map((tid) => tid - plan.borjan) : [2_500, 2_500];
      assert.equal(nar.length, tider.length);
      for (const [i, [id, ms]] of nar.entries()) {
        // Kortet som delas i samma stund som dealerns kort vänds ligger före, så länge som handen är på väg tillbaka.
        const hem = plan === dealern && id === 'P4H1C3' && filen === bakad ? ((20 - LANDNING) * 1_000) / 30 : 0, fore = tider[i]! - ms;
        assert.ok(fore >= hem && fore < hem + 3, `${namn}, ${id}: landar ${ms}, ska ligga ${tider[i]}`);
      }
      // Rutan då allt ligger är strax efter den sista landningen, aldrig före.
      const sist = Math.max(...nar.map(([, ms]) => ms)) * 0.03;
      assert.ok(gjorda.ligger >= sist && gjorda.ligger < sist + 3, `${namn}: ${gjorda.ligger} mot ${sist}`);
    }
  }
});

test('en rörelse som byter ett kort väljs aldrig, för filen säger inte när: baksidan ligger kvar tills kortet vänds', () => {
  const [, , dealern] = planerna(RUNDAN), { steg } = dealern!.leden(RORELSERNA);
  assert.ok(RORELSERNA.some(({ handling }) => handling === 'vand-kort'), 'scenen har en vändning');
  assert.deepEqual(steg.flatMap(({ klipp, tar, lagger }) => (tar.length > 0 ? [[klipp, lagger?.id, tar]] : [])), [[null, 'DC2', ['DC2']]]);
  // Den riktiga listan har också en.
  assert.ok(dealern!.leden(FORSTA_RADERNA.map((rad) => ({ ...rad, fil: 'f' }))).steg.every(({ klipp, tar }) => tar.length === 0 || klipp === null));
});

test('ett nytt insatsfönster: korten är borta genast, och dealern samlar in dem som låg utan att någon väntar', () => {
  const [, , , , fonstret] = planerna(RUNDAN);
  assert.deepEqual([id(fonstret!, 14_000), fonstret!.tider, fonstret!.slut], [[], [], null]);
  const { bord, steg } = fonstret!.leden(RORELSERNA);
  assert.deepEqual([bord.kort.length, steg.flatMap(({ tar }) => tar).sort()], [5, ['DC1', 'DC2', 'P4H1C1', 'P4H1C2', 'P4H1C3']]);
  // Den som öppnar bordet då ser ett tomt bord.
  assert.deepEqual(planerna(RUNDAN.slice(4))[0]!.leden(RORELSERNA), { bord: { kort: [] }, steg: [] });
});

test('vilan: förvalet medan någon satsar eller väljer, och variationer bara mellan rundor', () => {
  const rad = (val: Scenrorelse['val'], fil: string): Scenrorelse => ({ ...RORELSERNA.find(({ handling }) => handling === 'vila')!, val, fil, hurOfta: val === 'forval' ? null : 'ofta' });
  const vilor = [rad('forval', 'lugn'), rad('variant', 'nick')];
  const filer = (lage: Bordslage): string[] => [...new Set(Array.from({ length: 60 }, (_, i) => vilan(vilor, { ...lage, windowId: `fonster-${i}` }, lage.serverNow)?.fil ?? 'ingen'))].sort();
  assert.deepEqual(filer(nyttLage()), ['lugn', 'nick']);
  const plan: Presentation = nyPresentation([giv(2)]);
  for (const lage of [nyttLage({ insatser: { 3: { main: 500 } } }), rundlage([nyHand(3, { cards: korten(['5', '6']) })], { serverNow: 5_000, presentationVer: plan.ver })]) {
    assert.deepEqual(filer(lage), ['lugn']);
  }
  assert.equal(vilan([], nyttLage(), 1_000), null);
});
