// Provar rundans plan på en liten påhittad lista: filmbitarna, och korten i varje ruta. Talen i proven är listans egna.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { KortId, Punkt } from '@scout/innehall-bord/format';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Lista, Rad } from '@scout/innehall-rorelser/paket/format';
import { SKON, VILAN } from '@scout/innehall-rorelser/paket/graf';
import type { Lostkort } from '@scout/visning-scen3d';
import { planera, type Runda } from './rundan.ts';

const [BYTET, SLASK] = ['A2M', 'S1'];

/** En film mellan två ställningar. Med `via` står bilden i en tredje ställning i den rutan. */
const film = (avtryck: string, handling: string, fran: string, till: string, rutor: number, mer: Partial<Rad> = {}, via?: number): Rad => ({
  avtryck, handling, fran, till, rutor, kategori: 'prov', mapp: 'L1', niva: 1,
  segment: via === undefined ? [avtryck] : [`${avtryck}-ut`, `${avtryck}-hem`],
  ...(via === undefined ? {} : { skarvar: [[via, via, `K-${avtryck}`]] }),
  ...mer,
});
/** Ett kort som ligger på sin plats i filmens sjunde ruta. Handen vänder två rutor senare. */
const giv = (lagger: KortId, till: string, rutor: number): Rad => {
  const kort = Number(lagger.at(-1));
  return film(lagger, 'ge-kort', BYTET, till, rutor, {
    mal: lagger.startsWith('P') ? { plats: 2, hand: 1, kort } : { kort },
    kort: [{ rutor: [0, 6], lagger }],
  }, 8);
};

const FILMER: readonly Rad[] = [
  film('till-skon', 'till-skon', VILAN, SKON, 10),
  film('fran-skon', 'fran-skon', SKON, VILAN, 11),
  film('draget', 'dra-kort', SKON, BYTET, 8),
  giv('P2H1C1', BYTET, 15),
  giv('DC1', BYTET, 15),
  giv('P2H1C2', BYTET, 15),
  giv('DC2', SKON, 14),
  giv('DC3', SKON, 14),
  film('andas', 'vila', VILAN, VILAN, 20),
  film('vander', 'vand-kort', VILAN, VILAN, 30, { kort: [{ rutor: [1, 20], tar: 'DC2', lagger: 'DC2' }] }),
  film('samlar-forst', 'samla-in', VILAN, SLASK, 5),
  film('samlar-tva', 'samla-in', SLASK, SLASK, 13, { mal: { plats: 2 } }),
  film('samlar-sist', 'samla-in', SLASK, VILAN, 41),
];
const listan = (...utan: string[]): Lista => {
  const rader = FILMER.filter(({ avtryck }) => !utan.includes(avtryck));
  const namn = rader.flatMap(({ fran, till, skarvar = [] }) => [fran, till, ...skarvar.map(([, , pos]) => pos)]);
  return { bilderPerSekund: 30, bild: { bredd: 16, hojd: 9 }, poser: Object.fromEntries(namn.map((ett) => [ett, { ankare: ett, version: ett }])), rader };
};

const bilden = (runda: Runda, ruta: number) => {
  const { led, ruta: iFilmen } = runda.plats(ruta);
  return runda.kort(led, iFilmen);
};
const idn = (runda: Runda, ruta: number): string => bilden(runda, ruta).kort.map(({ id }) => id).join(' ');
const landar = ({ plan }: Runda, id: KortId): number[] => plan.landar.filter((ett) => ett.id === id).map(({ ruta }) => ruta);

test('bitar i följd ur samma film är ett led, och rutan mellan två led räknas en gång', () => {
  const { plan, plats } = planera(listan());
  assert.deepEqual(plan.led.slice(0, 4), [
    { avtryck: 'till-skon', forsta: 0, sista: 9, start: 0 },
    { avtryck: 'draget', forsta: 0, sista: 7, start: 9 },
    { avtryck: 'P2H1C1', forsta: 0, sista: 14, start: 16 },
    { avtryck: 'DC1', forsta: 0, sista: 14, start: 30 },
  ]);
  assert.equal(plan.led.length, 16);
  assert.equal(plan.rutor, 225);
  assert.deepEqual([9, 10, 16, 17, 224].map(plats), [
    { led: 0, ruta: 9 }, { led: 1, ruta: 1 }, { led: 1, ruta: 7 }, { led: 2, ruta: 1 }, { led: 15, ruta: 40 },
  ]);
  for (const ruta of [-1, 225, 1.5]) assert.throws(() => plats(ruta), RangeError);
});

test('ett kort ligger på bordet från rutan där det landar, och bilden är samma objekt tills något ändras', () => {
  const runda = planera(listan());
  assert.deepEqual(runda.plan.landar.map(({ id, ruta }) => `${id} ${ruta}`), ['P2H1C1 22', 'DC1 36', 'P2H1C2 50', 'DC2 64', 'DC2 120', 'DC3 151']);
  assert.deepEqual([21, 22, 35, 36].map((ruta) => idn(runda, ruta)), ['', 'P2H1C1', 'P2H1C1', 'P2H1C1 DC1']);
  assert.equal(bilden(runda, 22), bilden(runda, 35));
  assert.equal(runda.kort(2, 14), runda.kort(3, 0), 'skarvens ruta har samma kort i båda leden');
});

test('dealerns andra kort är borta medan det vänds och visar sitt motiv först när det ligger igen', () => {
  const runda = planera(listan());
  const motivet = (ruta: number) => bilden(runda, ruta).kort.find(({ id }) => id === 'DC2')?.motiv;
  assert.deepEqual([64, 100].map(motivet), [null, null]);
  assert.deepEqual([101, 119].map(motivet), [undefined, undefined]);
  assert.ok(motivet(120));
});

/** Var ett löst kort är: mitten mellan två motsatta hörn. */
const mitten = ({ horn: [a, , c] }: Lostkort): Punkt => [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2];

test('platsens kort ligger stilla tills handen har nått dem, och följer sedan med till mitten', () => {
  const runda = planera(listan());
  const [borjan, slutet] = [172, 184];
  // Handen är framme vid korten knappt halvvägs in i ledet.
  for (const ruta of [158, borjan, borjan + 5]) assert.equal(bilden(runda, ruta), bilden(runda, 157), `ruta ${ruta}`);
  for (let ruta = borjan + 6; ruta <= slutet; ruta++) {
    const { kort, losa = [] } = bilden(runda, ruta);
    assert.deepEqual([kort.map(({ id }) => id), losa.length], [['DC1', 'DC2', 'DC3'], 2], `ruta ${ruta}`);
  }
  const [forst, sist] = [borjan + 6, slutet].map((ruta) => mitten(bilden(runda, ruta).losa![0]!));
  const plats = kortplats('P2H1C1').mitt;
  assert.ok(Math.hypot(forst![0] - plats[0], forst![2] - plats[2]) < 0.05, 'korten börjar där de låg');
  assert.ok(sist![0] < forst![0] && sist![0] > kortplats('DC2').mitt[0], 'mitten är mellan platsen och dealerns kort');
});

test('till slasken ligger alla kort under samma hand, och dealerns väntar tills platsens kort är framme vid dem', () => {
  const runda = planera(listan());
  const borjan = 184;
  const antal: number[] = [];
  for (let ruta = borjan + 1; bilden(runda, ruta).losa!.length > 0; ruta++) {
    const { kort, losa = [] } = bilden(runda, ruta);
    assert.equal(kort.length + losa.length, 5, `ruta ${ruta}`);
    const [hand, ...andra] = losa.map(mitten);
    for (const [x, , z] of andra) assert.ok(Math.hypot(x - hand![0], z - hand![2]) < 1e-9, `ruta ${ruta}: korten ligger isär`);
    // Kameran ser dealerns högra sida till vänster, så slasken ligger åt minus x.
    for (const { id } of kort) assert.ok(kortplats(id).mitt[0] < hand![0], `ruta ${ruta}: bunten har gått förbi ${id}`);
    antal.push(losa.length);
  }
  assert.deepEqual([...new Set(antal)], [2, 3, 4, 5]);
  assert.ok(bilden(runda, borjan + antal.length).losa!.map(mitten).every(([, y]) => y > 0), 'korten går in över slaskens kant');
  for (let ruta = borjan + antal.length + 1; ruta < runda.plan.rutor; ruta++) assert.deepEqual(bilden(runda, ruta), { kort: [], losa: [] });
});

test('ett kort, en vändning och en insamling utan film hamnar ändå rätt', () => {
  const utanKort = planera(listan('DC3'));
  const [vant, saknat] = [landar(utanKort, 'DC2')[1]!, landar(utanKort, 'DC3')[0]!];
  assert.ok(vant < saknat, 'kortet kommer efter vändningen');
  assert.equal(idn(utanKort, saknat), 'P2H1C1 DC1 P2H1C2 DC2 DC3');

  const utanVandning = planera(listan('vander'));
  assert.equal(landar(utanVandning, 'DC2').length, 2);
  assert.ok(bilden(utanVandning, landar(utanVandning, 'DC3')[0]!).kort.find(({ id }) => id === 'DC2')?.motiv);

  const utanInsamling = planera(listan('samlar-forst', 'samlar-tva', 'samlar-sist'));
  assert.equal(idn(utanInsamling, utanInsamling.plan.rutor - 1), '');
});

test('utan väg mellan filmerna, eller utan filmer, säger planen ifrån', () => {
  assert.throws(() => planera(listan('till-skon')), /räcker inte/);
  assert.throws(() => planera(listan(...FILMER.map(({ avtryck }) => avtryck))), /räcker inte/);
});
