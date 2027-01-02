// Leden som dockan spelar: filens namn, korten på bordet och var en följd delas.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { KortId } from '@scout/innehall-bord/format';
import type { Bakning } from '@scout/innehall-rigg/bakfil';
import type { Klippmal } from '@scout/innehall-rorelsescheman/format';
import { STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { HANDLINGAR, type Handling } from '@scout/spel-blackjack/kontrakt/handlingar';
import type { Dockled } from '@scout/visning-scen3d';
import { valoren } from '../../../../spelplan.ts';
import type { Vald } from '../grannar.ts';
import { byggKarta } from '../karta.ts';
import { delaDarDeInteMots, filnamn, planera, VILANS_FIL } from '../leden.ts';

function vald(handling: Handling, mal: Klippmal = {}, vagen = 'A2.3-A2.3'): Vald {
  const [fran, till] = vagen.split('-') as [string, string];
  const { stadium, kravs } = HANDLINGAR[handling];
  return { ruta: { id: handling, stadium, handling, mal, kravs, vagar: [] }, vag: { id: vagen, fran, till, klipp: [] } };
}
const giv = (kort: number, plats?: number, hand = 1): Vald => vald('ge-kort', plats === undefined ? { kort } : { plats, hand, kort });
/** Korten före, och sedan vad varje led lägger och tar. */
function korten(...folj: readonly Vald[]) {
  const { led, bord } = planera(folj);
  return { fore: bord.kort.map(({ id }) => id), led: led.map(({ lagger, tar }) => [lagger?.id ?? null, ...tar]) };
}

test('handens tidigare kort ligger, men inte de som följden själv lägger', () => {
  assert.deepEqual(korten(giv(3, 2)), { fore: ['P2H1C1', 'P2H1C2'], led: [['P2H1C3']] });
  assert.deepEqual(korten(giv(2, 2, 3)), { fore: ['P2H3C1'], led: [['P2H3C2']] });
  assert.deepEqual(korten(giv(3, 2), giv(4, 2), giv(5, 2)), { fore: ['P2H1C1', 'P2H1C2'], led: [['P2H1C3'], ['P2H1C4'], ['P2H1C5']] });
  // Kortet i delar: draget lägger inget, och vägen hem går från kortet som just lades.
  const hem = vald('hand-hem', { plats: 2, hand: 1, kort: 2 }, 'A3-A1');
  assert.deepEqual(korten(vald('dra-kort'), giv(2, 2), hem), { fore: ['P2H1C1'], led: [[null], ['P2H1C2'], [null]] });
  assert.deepEqual(korten(hem).fore, ['P2H1C1', 'P2H1C2']);
  assert.deepEqual(planera([giv(3, 2)]), planera([giv(3, 2)]));
});

test('vändningen, delningen och insamlingen tar rätt kort, och dealerns andra är dolt tills det vänds', () => {
  const oppna = (...folj: readonly Vald[]) => {
    const { led, bord } = planera(folj);
    const dolda = (kort: readonly ({ id: KortId; motiv: unknown } | null)[]) => kort.flatMap((ett) => (ett?.motiv === null ? [ett.id] : []));
    return { fore: dolda(bord.kort), lagda: dolda(led.map(({ lagger }) => lagger)) };
  };
  const vand = vald('vand-kort', {}, 'A1-A1');
  assert.deepEqual(korten(giv(2), vand, giv(3)), { fore: ['DC1'], led: [['DC2'], ['DC2', 'DC2'], ['DC3']] });
  assert.deepEqual(oppna(giv(2), vand, giv(3)), { fore: [], lagda: ['DC2'] });
  assert.deepEqual(oppna(vand, giv(3)), { fore: ['DC2'], lagda: [] });
  assert.deepEqual(oppna(vald('titta', {}, 'A1-A1')), { fore: ['DC2'], lagda: [] });
  // Har dealern ett tredje kort är det andra redan vänt.
  assert.deepEqual([korten(giv(3)).fore, oppna(giv(3)).fore], [['DC1', 'DC2'], []]);

  const dela = planera([vald('dela', { plats: 4, hand: 2 })]);
  assert.deepEqual(dela.led[0]?.tar, ['P4H1C2']);
  assert.deepEqual(dela.led[0]?.lagger, { id: 'P4H2C1', motiv: valoren('P4H1C2') });
  // Kortet tas ur den närmaste handen före, aldrig ur hand 1 när det finns en närmare. Alla händerna före ligger med två kort.
  assert.deepEqual(korten(vald('dela', { plats: 4, hand: 3 })), { fore: ['P4H1C1', 'P4H1C2', 'P4H2C1', 'P4H2C2'], led: [['P4H3C1', 'P4H2C2']] });
  const fjarde = planera([vald('dela', { plats: 4, hand: 4 })]).led[0];
  assert.deepEqual([fjarde?.tar, fjarde?.lagger], [['P4H3C2'], { id: 'P4H4C1', motiv: valoren('P4H3C2') }]);

  // Säger målet en annan hand tas kortet ur den, och handen närmast före rörs inte.
  const ettan = vald('dela', { plats: 4, hand: 3, franHand: 1 });
  assert.deepEqual(korten(ettan), { fore: ['P4H1C1', 'P4H1C2', 'P4H2C1', 'P4H2C2'], led: [['P4H3C1', 'P4H1C2']] });
  assert.deepEqual(planera([ettan]).led[0]?.lagger, { id: 'P4H3C1', motiv: valoren('P4H1C2') });

  const plats = (nr: number): Vald => vald('samla-in', { plats: nr }, 'S1-S1');
  assert.deepEqual(korten(giv(3), vald('samla-in', {}, 'A1-S1'), plats(1)), {
    fore: ['DC1', 'DC2', 'P1H1C1', 'P1H1C2'], led: [['DC3'], [null], [null, 'P1H1C1', 'P1H1C2']],
  });
  assert.deepEqual(korten(plats(6), plats(7), vald('samla-in', {}, 'S1-A1')).led, [[null, 'P6H1C1', 'P6H1C2'], [null, 'P7H1C1', 'P7H1C2'], [null, 'DC1', 'DC2']]);
});

test('följden delas där två bakade led har olika ankare eller olika version, och aldrig vid ett led utan bakning', () => {
  const led = (fran: string, till: string): Dockled => {
    const ankare = (text: string) => { const [namn, version = 'v1'] = text.split('/'); return { namn, version }; };
    return { bakning: { huvud: { fran: ankare(fran), till: ankare(till) } } as unknown as Bakning, lagger: null };
  };
  const [ett, moter, annatAnkare, annanVersion] = [led('A1', 'A2.3'), led('A2.3', 'A2.3'), led('A1', 'A1'), led('A2.3/v2', 'A1')];
  const utan: Dockled = { bakning: null, lagger: null };
  assert.deepEqual(delaDarDeInteMots([ett!, moter!, moter!]), [[ett, moter, moter]]);
  assert.deepEqual(delaDarDeInteMots([ett!, annatAnkare!]), [[ett], [annatAnkare]]);
  assert.deepEqual(delaDarDeInteMots([ett!, moter!, annanVersion!]), [[ett, moter], [annanVersion]]);
  assert.deepEqual(delaDarDeInteMots([utan, ett!, utan, annatAnkare!]), [[utan, ett, utan, annatAnkare]]);
  assert.deepEqual(delaDarDeInteMots([]), []);
});

test('ett klipp med en egen fil spelas ur den, på vägens kort', () => {
  const given = giv(3, 2);
  const [vagens, egen] = [planera([given]), planera([{ ...given, fil: 'ge-kort.p5.h1.k1.A2.3-A2.3' }])];
  assert.deepEqual([vagens.led[0]!.fil, egen.led[0]!.fil], [filnamn(given), 'ge-kort.p5.h1.k1.A2.3-A2.3']);
  assert.deepEqual(egen, { ...vagens, led: [{ ...vagens.led[0]!, fil: egen.led[0]!.fil }] });
  assert.equal(planera([{ ...given, fil: null }]).led[0]!.fil, filnamn(given));
});

test('varje väg i standard-1 har ett eget filnamn som går att skriva i en adress, och vilan är en av dem', () => {
  const vagarna = byggKarta(STANDARD_1, { bilderPerSekund: 25, metod: 'rorelse' }).flatMap((ruta) => ruta.vagar.map((vag) => ({ ruta, vag })));
  const namnen = vagarna.map(filnamn);
  assert.ok(namnen.length > 0);
  assert.equal(new Set(namnen).size, namnen.length);
  for (const namn of namnen) assert.match(namn, /^[\w.-]+$/);
  assert.ok(namnen.includes('ge-kort.p2.h1.k3.A2.3-A2.3'));
  assert.ok(namnen.includes(VILANS_FIL));
});
