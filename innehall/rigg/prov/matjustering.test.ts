// Mätningen av en justering, på provdockan. Varje prov gör sin egen justerade rörelse i kod, så att den kan bli fel på ett känt sätt.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MATT } from '@scout/innehall-bord/matt';
import { justera, toning } from '@scout/innehall-rorelser/justera';
import type { Andring, Arm, Rorelse, Ruta } from '@scout/innehall-rorelser/format';
import { provdocka } from '@scout/prov-klick/provdocka';
import { Vector3 } from 'three';
import { dealerlage, forScen, loadFigure, type Figure } from '../figur/index.ts';
import { HANDLED } from '../figur/hand-rule.ts';
import { matJustering, type Utfall } from '../matjustering.ts';
import { medDokument, PERSON, provperson } from './gor-facit.ts';
import { rorelseUr, rutorUr } from './provrorelse.ts';

type Sida = 'R' | 'L';
type Tre = readonly [number, number, number];

const TAKT = 30;
/** Rutan mitt i ändringen, när inget annat sägs. */
const MITT = 30;
const docka = await loadFigure(forScen(provdocka()));
const kalla = rorelseUr(rutorUr('vila'));

const hand = (sida: Sida, flytt: Tre, ruta = MITT): Andring => ({ del: 'hand', sida, tid: ruta / TAKT, varar: 0.2, flytt, huvud: false });
const armbage = (sida: Sida, flytt: Tre): Andring => ({ ...hand(sida, flytt), del: 'armbage' });
const blick = (flytt: Tre): Andring => ({ ...hand('R', flytt), del: 'blick', sida: null });

const plus = (p: readonly number[], d: Tre, andel = 1): number[] => p.map((x, i) => x + d[i]! * andel);
const flyttadArm = (arm: Arm, d: Tre, andel = 1): Arm => ({ ...arm, w: plus(arm.w, d, andel), p: arm.p.map((p) => plus(p, d, andel)), e: plus(arm.e, d, andel / 2) });

/** Rutan med ändringen lagd på, utan någon gräns. */
function medAndring(ruta: Ruta, { del, sida, flytt }: Andring, andel: number): Ruta {
  if (del === 'blick') return { ...ruta, g: plus(ruta.g, flytt, andel) };
  const arm = ruta[sida!];
  return { ...ruta, [sida!]: del === 'hand' ? flyttadArm(arm, flytt, andel) : { ...arm, e: plus(arm.e, flytt, andel) } };
}

/** En justerad rörelse med ett recept. `rutan` säger hur varje ruta blev. Utan den blev allt som receptet bad om, eller en del av det. */
function justerad(fore: Rorelse, andringar: readonly Andring[], blev: number | ((ruta: Ruta, nr: number) => Ruta) = 1): Rorelse {
  const rutan = typeof blev === 'function' ? blev : (ruta: Ruta, nr: number) =>
    andringar.reduce((r, a) => (toning(a, nr / TAKT) ? medAndring(r, a, toning(a, nr / TAKT) * blev) : r), ruta);
  return {
    ...fore, version: 7, namn: 'Provets justering',
    gjordUr: { rorelse: fore.id, version: fore.version, satt: 'justerad', andringar },
    spar: { ...fore.spar, frames: fore.spar.frames.map(rutan) },
  };
}
/** Bara de här rutorna ändras. */
const iRutor = (rutor: Record<number, (ruta: Ruta) => Ruta>) => (ruta: Ruta, nr: number): Ruta => rutor[nr]?.(ruta) ?? ruta;

const enda = (figur: Figure, andring: Andring, del = 1): Utfall => matJustering(figur, kalla, justerad(kalla, [andring], del))[0]!;
const nara = (a: Tre, b: Tre, hogst: number, vad: string): void => {
  const langt = Math.hypot(...a.map((x, i) => x - b[i]!));
  assert.ok(langt < hogst, `${vad}: ${(langt * 1000).toFixed(2)} mm fel`);
};

test('samma rörelse ger en tom lista, och dockan rörs inte', () => {
  assert.deepEqual(matJustering({} as Figure, kalla, kalla), []);
});

test('handen flyttar sig det begärda, och mätningen kommer från dockan', () => {
  for (const sida of ['R', 'L'] as const) {
    const flytt: Tre = [0.02, 0.03, 0.04];
    const utfall = enda(docka, hand(sida, flytt));
    assert.deepEqual([utfall.andring, utfall.ruta, utfall.begart, utfall.racker, utfall.samre], [0, MITT, flytt, true, []]);
    nara(utfall.blev, flytt, 0.001, `hand ${sida}`);
    assert.ok(utfall.andel > 0.98);
  }
});

test('det som inte blev av syns: en fjärdedel ger 0,25 och räcker inte, och 0,6 räcker', () => {
  const del = (hur: number): Utfall => enda(docka, hand('L', [0, 0.04, 0.04]), hur);
  assert.ok(Math.abs(del(0.25).andel - 0.25) < 0.01);
  assert.deepEqual([del(0.25).racker, del(0.45).racker, del(0.6).racker], [false, false, true]);
  // Åt fel håll är inget, och mer än det begärda är inte mer än allt.
  assert.deepEqual([del(-0.5).andel, del(1.5).andel], [0, 1]);
});

test('en ändring som inte rörde någon ruta får ändå ett utfall', () => {
  const [stoppad, ingen] = matJustering(docka, kalla, justerad(kalla, [hand('L', [0, 0.03, 0]), hand('R', [0, 0, 0], 50)], (ruta) => ruta));
  assert.deepEqual([stoppad!.andel, stoppad!.racker, stoppad!.ruta], [0, false, MITT]);
  assert.deepEqual([ingen!.andel, ingen!.racker, ingen!.ruta], [1, true, 50]);
});

test('begärt är summan av receptets ändringar för samma led, med toningen i rutan', () => {
  const recept = [hand('L', [0.02, 0, 0]), hand('L', [0, 0.02, 0], MITT + 3), armbage('L', [0, 0, 0.04]), hand('R', [0, 0, 0.02])];
  const [forsta, andra, armen, hoger] = matJustering(docka, kalla, justerad(kalla, recept)) as [Utfall, Utfall, Utfall, Utfall];
  const del = toning(recept[1]!, MITT / TAKT);
  assert.ok(del > 0.1 && del < 0.9);
  nara(forsta.begart, [0.02, 0.02 * del, 0], 1e-9, 'den första');
  nara(andra.begart, [0.02 * toning(recept[0]!, (MITT + 3) / TAKT), 0.02, 0], 1e-9, 'den andra');
  // Halva handens flytt hör till armbågen, men bara på samma sida.
  nara(armen.begart, [0.01, 0.01 * del, 0.04], 1e-9, 'armbågen');
  nara(hoger.begart, [0, 0, 0.02], 1e-9, 'höger hand');
  nara(forsta.blev, forsta.begart, 0.001, 'dockans hand');
  assert.deepEqual([forsta, andra, armen, hoger].map(({ andring, ruta }) => [andring, ruta]), [[0, MITT], [1, MITT + 3], [2, MITT], [3, MITT]]);
});

test('blicken når det begärda inom ögonens och huvudets gränser, och under 1 förbi dem', () => {
  const inom = enda(docka, blick([0.1, 0, 0]));
  assert.ok(inom.andel > 0.99, `${inom.andel}`);
  nara(inom.blev, inom.begart, 0.003, 'blickpunkten');
  const forbi = enda(docka, blick([8, 0, -1]));
  assert.ok(forbi.andel < 0.95, `${forbi.andel}`);
  // Längre bort åt samma håll syns inte på ögonen, så nästan inget av de 40 centimetrarna är begärt.
  const { g, h } = kalla.spar.frames[MITT]!;
  const bort = new Vector3().fromArray(g).sub(new Vector3().fromArray(h)).setLength(0.4).toArray();
  assert.ok(Math.hypot(...enda(docka, blick(bort)).begart) < 0.03);
});

test('en docka utan ögonleder mäts på huvudet', async () => {
  const utan = await loadFigure(forScen(medDokument(provdocka(), (d) => {
    for (const nod of d.nodes) if (/^eye\.[LR]$/.test(nod.name)) nod.name = `utan-${nod.name.at(-1)}`;
  })));
  assert.equal(utan.about.eyes, 'none');
  const utfall = enda(utan, blick([0.1, 0, 0]));
  assert.ok(utfall.andel > 0.99, `${utfall.andel}`);
});

test('armbågen följer på den neutrala dockan och nästan inte på en person', async () => {
  const andring = armbage('L', [-0.1, 0, 0]);
  assert.ok(enda(docka, andring).andel > 0.8);
  const person = await loadFigure(forScen(provperson()), PERSON);
  const stallda: string[] = [];
  const [utan] = matJustering(person, kalla, justerad(kalla, [andring]));
  const [utfall] = matJustering(person, kalla, justerad(kalla, [andring]), ({ version }, ruta) => {
    stallda.push(`${version} ${ruta}`);
    return dealerlage([0], 0, 8);
  });
  assert.ok(utfall!.andel < 0.3 && !utfall!.racker, `${utfall!.andel}`);
  assert.notDeepEqual(utfall!.blev, utan!.blev);
  // Toningen är sex rutor åt varje håll och noll i ytterkanten. Först hela källan, sedan hela den justerade.
  const rutor = Array.from({ length: 11 }, (_, i) => MITT - 5 + i);
  assert.deepEqual(stallda, [1, 7].flatMap((version) => rutor.map((ruta) => `${version} ${ruta}`)));
});

/** Ett finger sänkt: pekfingrets eller lillfingrets fyra punkter. */
const sankt = (sida: Sida, forsta: number, m: number) => (ruta: Ruta): Ruta => ({
  ...ruta, [sida]: { ...ruta[sida], p: ruta[sida].p.map((p, i) => (i >= forsta && i < forsta + 4 ? plus(p, [0, -m, 0]) : p)) },
});
/** Handen vriden runt handleden, åt sidan om inget annat sägs. */
const vriden = (sida: Sida, grader: number, runt: Tre = [0, 1, 0]) => (ruta: Ruta): Ruta => {
  const handled = new Vector3().fromArray(ruta[sida].w);
  const punkt = (p: number[]) => new Vector3().fromArray(p).sub(handled).applyAxisAngle(new Vector3(...runt), (grader * Math.PI) / 180).add(handled).toArray();
  return { ...ruta, [sida]: { ...ruta[sida], p: ruta[sida].p.map(punkt) } };
};
/** Ett kort platt i luften, så långt under pekfingrets topp. */
const medKort = (sida: Sida, under: number) => (ruta: Ruta): Ruta =>
  ({ ...ruta, card: { c: plus(ruta[sida].p[8]!, [0, -under, 0]), l: [0, 0, 1], n: [0, 1, 0] } });
const PEK = 5, LILL = 17;

for (const [sida, andra] of [['L', 'R'], ['R', 'L']] as const) {
  const recept = [hand(sida, [0, 0, 0.01]), hand(andra, [0, 0, 0.01], 10), blick([0.1, 0, 0])];
  const samre = (fore: Rorelse, rutor: Parameters<typeof iRutor>[0]) =>
    matJustering(docka, fore, justerad(fore, recept, iRutor(rutor))).map((u) => u.samre);

  test(`${sida}: ett finger i filten syns i den värsta rutan, och bara på sin ändring`, () => {
    const [min, ovriga, ogonen] = samre(kalla, { 29: sankt(sida, PEK, 0.03), 31: sankt(sida, PEK, 0.04) });
    assert.deepEqual(min!.map((s) => [s.regel, s.sida, s.ruta, s.enhet]), [['filten', sida, 31, 'mm']]);
    assert.ok(min![0]!.mer > 20 && min![0]!.mer < 45, `${min![0]!.mer}`);
    assert.deepEqual([ovriga, ogonen], [[], []]);
  });

  test(`${sida}: ett finger i kortet syns`, () => {
    // Kortet ligger fritt under handen i källan och flyttas upp i fingret.
    const fri = { ...kalla, spar: { ...kalla.spar, frames: kalla.spar.frames.map(medKort(sida, 0.03)) } };
    const [min, ...ovriga] = samre(fri, { 30: medKort(sida, 0.001) });
    assert.deepEqual(min!.map((s) => [s.regel, s.sida, s.ruta, s.enhet]), [['kortet', sida, 30, 'mm']]);
    assert.deepEqual(ovriga, [[], []]);
    // Ett kort som spåret säger inte syns ger ingen rad. Säger spåret att det syns är raden kvar.
    const [dolt, synligt] = [false, true].map((syns) =>
      samre({ ...fri, spar: { ...fri.spar, synligt: fri.spar.frames.map(() => syns) } }, { 30: medKort(sida, 0.001) }));
    assert.deepEqual(dolt, [[], [], []]);
    assert.deepEqual(synligt, [min, ...ovriga]);
    // Kortet räknas som det ritas: böjt uppåt går det djupare in i fingrarna än böjt nedåt.
    const [upp, ned] = [-0.01, 0.01].map((boj) => samre(fri, { 30: (ruta) => {
      const { card, ...resten } = medKort(sida, 0.006)(ruta);
      return { ...resten, card: { ...card!, b: [boj, 0] } };
    } })[0]![0]!.mer);
    assert.ok(upp! > ned! + 5, `${upp} mot ${ned}`);
  });

  test(`${sida}: en vriden handled syns i den värsta rutan`, () => {
    const [min, ...ovriga] = samre(kalla, { 28: vriden(sida, 70), 30: vriden(sida, 50) });
    assert.deepEqual(min!.map((s) => [s.regel, s.sida, s.ruta, s.enhet]), [['handleden', sida, 28, 'grader']]);
    assert.deepEqual(ovriga, [[], []]);
  });

  test(`${sida}: handleden har en gräns mot tummen, en mot lillfingret och en för böjningen`, () => {
    // Tummen sitter in mot kroppens mitt.
    const inat = sida === 'R' ? 1 : -1;
    const slar = (grader: number, runt?: Tre) => samre(kalla, { 30: vriden(sida, grader, runt) })[0]!.length;
    assert.deepEqual([20, 30, -30, -40, -46].map((grader) => slar(grader * inat)), [0, 1, 0, 0, 1]);
    assert.deepEqual([-30, -60].map((grader) => slar(grader, [1, 0, 0])), [0, 1]);
    // Därför räcker vinkeln från underarmen för handledens egna gränser åt handflatan och handryggen.
    assert.ok(HANDLED.kon <= Math.min(HANDLED.bojd, HANDLED.strackt));
  });

  test(`${sida}: ett fel som källan redan har räknas inte, bara det som är mer`, () => {
    const fel = (ruta: Ruta) => medKort(sida, 0.001)(vriden(sida, 70)(sankt(sida, PEK, 0.03)(ruta)));
    const trasig = { ...kalla, spar: { ...kalla.spar, frames: kalla.spar.frames.map(fel) } };
    assert.deepEqual(samre(trasig, { 30: (ruta) => ({ ...ruta, h: plus(ruta.h, [0, 0.001, 0]) }) }), [[], [], []]);
    const lag = { ...kalla, spar: { ...kalla.spar, frames: kalla.spar.frames.map(sankt(sida, PEK, 0.03)) } };
    const [[mer]] = samre(lag, { 30: sankt(sida, PEK, 0.005) }) as [[Utfall['samre'][number]]];
    assert.deepEqual([mer.regel, mer.mer], ['filten', 5]);
    // En tiondel är bara avrundning.
    assert.deepEqual(samre(lag, { 30: sankt(sida, PEK, 0.0001) })[0], []);
    const sned = { ...kalla, spar: { ...kalla.spar, frames: kalla.spar.frames.map(vriden(sida, 70)) } };
    assert.deepEqual([0.3, -0.3].map((grader) => samre(sned, { 30: vriden(sida, grader) })[0]), [[], []]);
    // Ett annat finger lika djupt är ett nytt fel.
    assert.deepEqual(samre(lag, { 30: sankt(sida, LILL, 0.03) })[0]!.map((s) => s.regel), ['filten']);
  });
}

test('ett fel på en arm som receptet inte rör där visas på ändringen som verkar i rutan', () => {
  const recept = [hand('R', [0, 0, 0.01]), hand('L', [0, 0, 0.01], 10), blick([0.1, 0, 0])];
  const utfall = matJustering(docka, kalla, justerad(kalla, recept, iRutor({ 30: sankt('L', PEK, 0.03) })));
  assert.deepEqual(utfall.map(({ samre }) => samre.map((s) => [s.regel, s.sida])), [[['filten', 'L']], [], []]);
});

test('när båda händerna ändras i samma ruta hör felet till sin egen arm', () => {
  const recept = [hand('R', [0, 0, 0.01]), hand('L', [0, 0, 0.01])];
  const utfall = matJustering(docka, kalla, justerad(kalla, recept, iRutor({ 30: sankt('L', PEK, 0.03) })));
  assert.deepEqual(utfall.map(({ samre }) => samre.length), [0, 1]);
});

test('en annan källa, en annan version och olika många rutor nekas', () => {
  const ny = justerad(kalla, [hand('L', [0, 0.01, 0])]);
  const nekas = (fore: Rorelse, efter: Rorelse, mening: RegExp) => assert.throws(() => matJustering(docka, fore, efter), mening);
  nekas({ ...kalla, id: 'en-annan' }, ny, /är inte justerad ur den här versionen/);
  nekas({ ...kalla, version: 2 }, ny, /är inte justerad ur den här versionen/);
  nekas(kalla, { ...ny, gjordUr: { rorelse: kalla.id, version: kalla.version, satt: 'flyttat kort' } }, /är inte justerad ur den här versionen/);
  nekas(kalla, { ...ny, gjordUr: null }, /är inte justerad ur den här versionen/);
  nekas(kalla, { ...ny, spar: { ...ny.spar, frames: ny.spar.frames.slice(1) } }, /har inte lika många rutor/);
});

test('hela vägen: det som justera gör av receptet är det som mäts på dockan', () => {
  // Bakningens nyckel är inte ett vanligt id. Den sätts först när rörelsen bakas.
  const fore: Rorelse = { ...kalla, id: 'prov-vila' };
  const gor = (...recept: Andring[]) => {
    const efter = justera(fore, recept, { id: 'prov-justerad', version: 1, namn: 'Provets justering' }, MATT);
    return { efter, utfall: matJustering(docka, fore, efter) };
  };
  for (const sida of ['R', 'L'] as const) {
    // Uppåt är vägen fri. Nedåt stannar handen vid filten, och då säger mätningen det.
    const upp = gor(hand(sida, [0, 0.03, 0])).utfall[0]!;
    nara(upp.blev, [0, 0.03, 0], 0.001, `${sida} uppåt`);
    assert.deepEqual([upp.racker, upp.samre], [true, []]);
    const { efter, utfall: [ned] } = gor(hand(sida, [0, -0.3, 0]));
    const gick = efter.spar.frames[MITT]![sida].w.map((x, i) => x - fore.spar.frames[MITT]![sida].w[i]!) as [number, number, number];
    assert.ok(gick[1] < -0.001 && gick[1] > -0.02, `${gick[1]}`);
    nara(ned!.blev, gick, 0.001, `${sida} nedåt`);
    assert.deepEqual([ned!.begart, ned!.racker, ned!.samre], [[0, -0.3, 0], false, []]);
  }
  // En ändring i en fast ruta görs inte, men får sitt utfall bredvid de andra.
  const { utfall } = gor(armbage('L', [-0.05, 0, 0]), blick([0.1, 0, 0]), { ...blick([0.1, 0, 0]), tid: 0 });
  assert.deepEqual(utfall.map(({ andring, ruta, racker }) => [andring, ruta, racker]), [[0, MITT, true], [1, MITT, true], [2, 0, false]]);
  // Ändras ingen ruta svarar justera med källan, och listan är tom.
  assert.deepEqual(gor(hand('R', [0, 0.03, 0], 0)).utfall, []);
});
