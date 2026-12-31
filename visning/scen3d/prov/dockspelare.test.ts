// Dockans förlopp med små bakningar, en påhittad figur och egen klocka. Handen är en enda led, och ställningen är dess x.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kortHorn } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { type Bakhuvud, type Bakning, bakningUr, type Stallning } from '@scout/innehall-rigg/bakfil';
import { KAST_MS, kastbana } from '@scout/visning-klippvaljare';
import { OVERGANG, overKorten, PER_SEKUND, skapaDockspelare, skapaForlopp, slutet } from '../dockspelare.ts';
import type { Bordsbild, Bordskort, Dockled, Figur, Forlopp, Lostkort, Pose } from '../typer.ts';

type Tre = [number, number, number];
type Provkort = { c: Tre; l: Tre; n: Tre };
const ESS: Bordskort = { id: 'P4H1C1', motiv: { r: 'A', s: '♠' } };
const SEXA: Bordskort = { id: 'P4H1C2', motiv: { r: '6', s: '♥' } };
const HALV = MATT.kort.tjocklek / 2;

const stallning = (x: number, kort: Provkort | null = null): Stallning => ({ leder: { hand: { lage: [x, 0.1, 0] } }, kort, former: {} });
const lasX = ({ leder }: Stallning): number => leder.hand!.lage![0]!;

/** En rörelse där handen går rakt från `fran.x` till `till.x`, med ett kort per ruta om `kort` svarar med ett. */
function rorelse(
  fran: { namn: string; version?: string; x: number },
  till: { namn: string; version?: string; x: number },
  val: { steg?: number; landning?: number; bilderPerSekund?: number; kort?: (ruta: number) => Provkort | null } = {},
): Bakning {
  const { steg = 10, landning = null, bilderPerSekund = 30, kort = () => null } = val;
  const tider = Array.from({ length: steg + 1 }, (_, i) => i);
  const huvud: Omit<Bakhuvud, 'form' | 'kanaler' | 'stilla' | 'former'> = {
    nyckel: 'prov', handling: 'prov', plats: null, hand: null, kort: null, riktning: null,
    fran: { namn: fran.namn, version: fran.version ?? '1' }, till: { namn: till.namn, version: till.version ?? '1' },
    bilderPerSekund, landning, handbyte: null, docka: 'prov', lage: 'docka', kodversion: 'prov', tider,
  };
  return bakningUr(huvud, tider.map((t) => stallning(fran.x + ((till.x - fran.x) * t) / steg, kort(t))));
}

const VILA = { namn: 'vila', x: 0 };
const SKO = { namn: 'sko', x: 1 };
const BORD = { namn: 'bord', x: 2 };
/** Handen står i vilan när rörelsen är slut. */
const vilan = rorelse(BORD, VILA);
const dra = rorelse(SKO, BORD);
const hem = rorelse(BORD, SKO);

/** Kortet glider mot platsen och ligger där från `landning`. `at` är åt vilket håll spårets långsida pekar på kortet. */
const givet = (id: Bordskort['id'], landning: number, at: 1 | -1 = 1) => (ruta: number): Provkort => {
  const { mitt, vridning } = kortplats(id);
  const v = (vridning * Math.PI) / 180;
  const kvar = Math.max(0, landning - ruta) * 0.02;
  return { c: [mitt[0] + kvar, HALV + kvar, mitt[2]], l: [-Math.sin(v) * at, 0, -Math.cos(v) * at], n: [0, 1, 0] };
};
const ge = rorelse(SKO, BORD, { landning: 6, kort: givet(ESS.id, 6) });

/** Rak övergång. Hur många gånger den räknas står i `antal`. */
function provfigur() {
  const stallda: number[] = [];
  let antal = 0;
  let syns = false;
  const figur: Figur = {
    stall(ny) {
      if (ny.leder.fel) throw new Error('Leden finns inte.');
      syns = ny.leder.hand !== undefined;
      if (ny.leder.hand) stallda.push(lasX(ny));
    },
    punkt: () => null,
    handhojd: () => 0,
    overgang(fran, till) {
      antal++;
      return (andel) => (andel <= 0 ? fran : andel >= 1 ? till : stallning(lasX(fran) + (lasX(till) - lasX(fran)) * andel));
    },
    slapp() {},
  };
  return { figur, stallda, antal: () => antal, syns: () => syns };
}
const forlopp = (led: Parameters<typeof skapaForlopp>[0], fran = slutet(vilan)): Forlopp =>
  skapaForlopp(led, { fran, vila: slutet(vilan), overgang: provfigur().figur.overgang });

function uppstallning(start: Bordsbild = { kort: [] }, { vila = vilan, glesast = 0 }: { vila?: Bakning | null; glesast?: number } = {}) {
  const { figur, stallda, antal, syns } = provfigur();
  let nu = 0;
  let klara = 0;
  let bilder = 0;
  const bordet: { bild: Bordsbild; hand: Lostkort | null } = { bild: start, hand: null };
  const spelare = skapaDockspelare(figur, vila, {
    ligger: () => bordet.bild,
    prova({ kort }) {
      if (new Set(kort.map(({ id }) => id)).size < kort.length) throw new Error('Två kort ligger på samma plats.');
    },
    visa(bild, hand) {
      bilder++;
      // Som i index.ts: utan en ny bild syns korten som förut, också det i handen.
      if (bild) [bordet.bild, bordet.hand] = [bild, hand];
    },
  }, glesast);
  return {
    spelare,
    bordet,
    stallda,
    raknade: antal,
    syns,
    klara: () => klara,
    bilder: () => bilder,
    klar: () => void klara++,
    kort: () => bordet.bild.kort.map(({ id }) => id),
    /** Skärmen går 60 bilder i sekunden. */
    ga(ms: number) {
      for (const slut = nu + ms; nu < slut; nu += 1000 / 60) spelare.tick(nu);
    },
  };
}

const nara = (a: readonly number[], b: readonly number[], hogst: number, vad: string): void => {
  const langst = Math.hypot(...a.map((x, i) => x - b[i]!));
  assert.ok(langst <= hogst, `${vad}: ${langst} m isär, och högst ${hogst} är tillåtet`);
};

test('ett par som möts spelas rakt av, och skarvrutan visas en gång', () => {
  const { rutor, vid } = forlopp([{ bakning: dra, lagger: null }, { bakning: hem, lagger: null }], slutet(rorelse(BORD, SKO)));
  // Två gånger tio steg, och sedan övergången till vilan.
  assert.equal(rutor, 20 + OVERGANG + 1);
  const x = Array.from({ length: 21 }, (_, ruta) => lasX(vid(ruta).stallning));
  assert.equal(x.filter((ett) => Math.abs(ett - 2) < 1e-3).length, 1);
  x.slice(1).forEach((ett, i) => assert.ok(Math.abs(Math.abs(ett - x[i]!) - 0.1) < 1e-3, `ruta ${i + 1} står still eller hoppar`));
});

test('en rörelse med en annan bildfrekvens tar lika lång tid', () => {
  const langsam = rorelse(SKO, BORD, { bilderPerSekund: 15 });
  const { rutor, vid } = forlopp([{ bakning: langsam, lagger: null }], slutet(hem));
  assert.equal(rutor, 20 + OVERGANG + 1);
  assert.ok(Math.abs(lasX(vid(10).stallning) - 1.5) < 1e-3);
});

test('två led som inte möts nekas i klartext, och inget har ändrats', () => {
  const annat = rorelse(VILA, SKO);
  const annanVersion = rorelse({ ...BORD, version: '2' }, SKO);
  const { spelare, bordet, kort, ga, klara, klar } = uppstallning();
  spelare.spela([{ bakning: ge, lagger: ESS }], { klar });
  ga(400);
  const [ruta, rutor, fore] = [spelare.ruta(), spelare.rutor(), structuredClone(bordet)];
  assert.ok(ruta > 0);
  const par = (bakning: Bakning) => () => spelare.spela([{ bakning: dra, lagger: SEXA }, { bakning, lagger: null }], { bord: { kort: [] } });
  assert.throws(par(annat), /Rörelse 1 och 2 går inte att spela efter varandra\. Den andra börjar inte där den första slutar/);
  assert.throws(par(annanVersion), /olika versioner av samma ställning/);
  assert.deepEqual([spelare.ruta(), spelare.rutor(), bordet], [ruta, rutor, fore]);
  // Hon fortsätter med det hon gjorde.
  ga(3000);
  assert.deepEqual([kort(), klara()], [[ESS.id], 1]);
});

test('samma kort två gånger nekas innan något har ändrats', () => {
  const { spelare, kort, ga } = uppstallning({ kort: [ESS] });
  assert.throws(() => spelare.spela([{ bakning: ge, lagger: ESS }]), /samma plats/);
  assert.deepEqual([spelare.gar(), spelare.rutor(), kort()], [false, 1, [ESS.id]]);
  spelare.spela([{ bakning: ge, lagger: ESS }], { bord: { kort: [] } });
  ga(3000);
  assert.deepEqual(kort(), [ESS.id]);
});

test('ett led utan bakning tar ingen tid, lägger kortet direkt, och hon går vidare med en övergång', () => {
  const { rutor, vid } = forlopp([{ bakning: dra, lagger: null }, { bakning: null, lagger: ESS }, { bakning: dra, lagger: null }], slutet(hem));
  assert.equal(rutor, 10 + OVERGANG + 10 + OVERGANG + 1);
  assert.deepEqual([vid(9.9).lagda, vid(10).lagda], [[], [ESS]]);
  assert.ok(Math.abs(lasX(vid(10).stallning) - 2) < 1e-3);
  const { spelare, kort, stallda, ga, klar, klara } = uppstallning();
  spelare.spela([{ bakning: null, lagger: ESS }, { bakning: null, lagger: SEXA }], { klar });
  assert.deepEqual(kort(), [ESS.id, SEXA.id]);
  ga(50);
  assert.equal(klara(), 1);
  assert.ok(stallda.every((x) => Math.abs(x) < 1e-3), 'dealern lämnade vilan');
});

test('en avbruten rörelse lägger sina kort, både när en ny börjar och när dockan tas bort', () => {
  const { spelare, bordet, kort, stallda, ga } = uppstallning();
  spelare.spela([{ bakning: ge, lagger: ESS }]);
  ga(700);
  assert.ok(bordet.hand, 'kortet är inte i handen än');
  const fore = stallda.at(-1)!;
  spelare.spela([{ bakning: rorelse(SKO, BORD, { landning: 6, kort: givet(SEXA.id, 6) }), lagger: SEXA }]);
  assert.deepEqual(kort(), [ESS.id]);
  assert.ok(Math.abs(stallda.at(-1)! - fore) < 1e-9, 'hon hoppade vid avbrottet');
  spelare.stang();
  assert.deepEqual([kort(), bordet.hand], [[ESS.id, SEXA.id], null]);
});

test('kortets fyra hörn och framsida är platsens, åt vilket håll spåret än pekar', () => {
  const facit = kortHorn(kortplats(ESS.id));
  for (const at of [1, -1] as const) {
    const bakning = rorelse(SKO, BORD, { landning: 6, kort: givet(ESS.id, 6, at) });
    const { vid } = forlopp([{ bakning, lagger: ESS }], slutet(hem));
    const { hand } = vid(6 - 1e-6);
    assert.deepEqual(hand?.motiv, ESS.motiv);
    hand!.horn.forEach((punkt, i) => nara(punkt, facit[i]!, 1e-5, `hörn ${i} med långsidan ${at}`));
  }
  // Ett draget kort hör till ledet som lägger det.
  const draget = rorelse(SKO, BORD, { kort: () => ({ c: [0.4, 0.05, -1.4], l: [0, 0, 1], n: [0, 1, 0] }) });
  const lagt = rorelse(BORD, SKO, { landning: 6, kort: givet(ESS.id, 6, -1) });
  const { vid } = forlopp([{ bakning: draget, lagger: null }, { bakning: lagt, lagger: ESS }], slutet(hem));
  assert.deepEqual(vid(3).hand?.motiv, ESS.motiv);
  assert.ok(vid(3).hand!.horn[0][2] > vid(3).hand!.horn[3][2], 'kortet är vänt upp och ner innan det läggs');
  assert.equal(forlopp([{ bakning: draget, lagger: null }], slutet(hem)).vid(3).hand?.motiv, null);
});

test('kortet i handen går varken under filten eller genom ett kort som ligger', () => {
  const lutat = rorelse(SKO, BORD, { kort: () => ({ c: [0, 0.01, -1.1], l: [0, 0.6, -0.8], n: [0, 0.8, 0.6] }) });
  const { horn, motiv } = forlopp([{ bakning: lutat, lagger: null }], slutet(hem)).vid(3).hand!;
  assert.ok(Math.abs(Math.min(...horn.map(([, y]) => y))) < 1e-12);
  // Hela kortet lyfts, så det är lika stort som förut.
  assert.ok(Math.abs(Math.hypot(...horn[3].map((x, i) => x - horn[0][i]!)) - MATT.kort.hojd) < 1e-6);
  const under: Lostkort = { motiv: null, horn: kortHorn({ mitt: [0, 0, -1.1], vridning: 0, skala: 1 }) as Lostkort['horn'] };
  assert.ok(Math.abs(Math.min(...overKorten({ horn, motiv }, [under]).horn.map(([, y]) => y)) - MATT.kort.tjocklek) < 1e-12);
  const langtBort: Lostkort = { motiv: null, horn: kortHorn({ mitt: [0.5, 0, -1.1], vridning: 0, skala: 1 }) as Lostkort['horn'] };
  assert.deepEqual(overKorten({ horn, motiv }, [langtBort]).horn, horn);
});

test('kortet går över till bordet i landningens ruta, också mellan två rutor, och nästa kort ur skon syns', () => {
  const nasta: Provkort = { c: [0.45, 0.03, -1.44], l: [0, 0, 1], n: [0, 1, 0] };
  const kort = (ruta: number): Provkort => (ruta < 9 ? givet(ESS.id, 6)(ruta) : nasta);
  const { vid } = forlopp([{ bakning: rorelse(SKO, BORD, { landning: 6, kort }), lagger: ESS }, { bakning: null, lagger: SEXA }], slutet(hem));
  const syns = [0, 5, 5.99, 6, 6.01, 8.5, 9, 9.5].map((ruta) => [vid(ruta).hand?.motiv?.r ?? null, vid(ruta).lagda.length]);
  assert.deepEqual(syns, [['A', 0], ['A', 0], ['A', 0], [null, 1], [null, 1], [null, 1], ['6', 1], ['6', 1]]);
});

test('hon slutar i vilan, och paus, steg och en dold flik flyttar henne inte för långt', () => {
  const { spelare, stallda, kort, ga, klar, klara, bilder } = uppstallning();
  spelare.spela([{ bakning: ge, lagger: ESS }], { klar });
  ga(500);
  spelare.pausa();
  const [ruta, antal] = [spelare.ruta(), bilder()];
  ga(500);
  assert.deepEqual([spelare.ruta(), bilder()], [ruta, antal]);
  spelare.stall(1e9);
  assert.deepEqual([spelare.ruta(), kort()], [spelare.rutor() - 1, [ESS.id]]);
  spelare.stall(0);
  assert.deepEqual([spelare.ruta(), kort(), klara()], [0, [], 0]);
  spelare.fortsatt();
  spelare.tick(0);
  spelare.tick(60_000);
  assert.ok(Math.abs(spelare.ruta() - 7.5) < 1e-9, `en dold flik flyttade henne till ruta ${spelare.ruta()}`);
  for (let nu = 60_000; spelare.gar(); nu += 20) spelare.tick(nu);
  assert.deepEqual([klara(), kort()], [1, [ESS.id]]);
  assert.equal(stallda.at(-1), lasX(slutet(vilan).stallning));
});

test('en paus före den första bilden skjuter bara upp klar, också när inget led har en bakning', () => {
  for (const bakning of [null, ge]) {
    const { spelare, kort, ga, klar, klara } = uppstallning();
    spelare.spela([{ bakning, lagger: ESS }], { klar });
    spelare.pausa();
    ga(3000);
    assert.equal(klara(), 0);
    spelare.fortsatt();
    ga(3000);
    assert.deepEqual([klara(), kort()], [1, [ESS.id]]);
    spelare.fortsatt();
    assert.equal(spelare.gar(), false);
  }
});

test('stall till sista rutan är slutet utan klar, och från en tidigare ruta går hon vidare, också när hon har varit klar', () => {
  const { spelare, ga, klar, klara } = uppstallning();
  spelare.spela([{ bakning: ge, lagger: ESS }], { klar });
  spelare.stall(1e9);
  spelare.fortsatt();
  assert.deepEqual([spelare.gar(), klara()], [false, 0]);
  for (const antal of [1, 2]) {
    spelare.stall(0);
    spelare.fortsatt();
    ga(3000);
    assert.equal(klara(), antal);
  }
});

test('utan vila syns hon först när en rörelse börjar, och bordet får sina kort ändå', () => {
  const { spelare, syns, stallda, kort, ga } = uppstallning({ kort: [] }, { vila: null });
  assert.equal(syns(), false);
  spelare.spela([{ bakning: null, lagger: ESS }]);
  ga(50);
  assert.deepEqual([syns(), kort()], [false, [ESS.id]]);
  // En rörelse som nekas ställer inte fram henne.
  assert.throws(() => spelare.spela([{ bakning: dra, lagger: null }, { bakning: dra, lagger: null }]), /efter varandra/);
  assert.equal(syns(), false);
  spelare.spela([{ bakning: ge, lagger: SEXA }]);
  assert.equal(syns(), true);
  ga(3000);
  // Rörelsens början är nu vilan.
  assert.deepEqual([syns(), kort()], [true, [ESS.id, SEXA.id]]);
  assert.ok(Math.abs(stallda.at(-1)! - SKO.x) < 1e-3);
});

test('med glesare bilder visas högst trettio i sekunden, i samma takt, och alltid den sista', () => {
  const { spelare, stallda, bilder, klar, klara } = uppstallning({ kort: [] }, { glesast: 1000 / 30 - 1 });
  spelare.spela([{ bakning: ge, lagger: ESS }], { klar });
  const fore = bilder();
  let nu = 0;
  // Skärmen går 120 bilder i sekunden.
  for (; nu <= 500; nu += 1000 / 120) spelare.tick(nu);
  assert.ok(bilder() - fore >= 14 && bilder() - fore <= 16, `${bilder() - fore} bilder på en halv sekund`);
  assert.ok(Math.abs(spelare.ruta() - 15) < 0.3, `hon är i ruta ${spelare.ruta()}`);
  while (spelare.ruta() < spelare.rutor() - 1) spelare.tick((nu += 1000 / 120));
  assert.deepEqual([stallda.at(-1), klara(), spelare.gar()], [lasX(slutet(vilan).stallning), 1, false]);
});

test('en förberedd rörelse syns inte, och ett par som inte möts kastar', () => {
  const { spelare, raknade, bilder, bordet } = uppstallning();
  const fore = [bilder(), spelare.rutor(), structuredClone(bordet)];
  spelare.forbered([{ bakning: ge, lagger: ESS }, { bakning: hem, lagger: null }]);
  // Från vilan till skon, och tillbaka.
  assert.deepEqual([raknade(), bilder(), spelare.rutor(), bordet], [2, ...fore]);
  assert.throws(() => spelare.forbered([{ bakning: dra, lagger: null }, { bakning: dra, lagger: null }]), /efter varandra/);
});

test('inget hopp i ställningen eller kortet mellan två närliggande tider', () => {
  const led = [{ bakning: ge, lagger: ESS }, { bakning: hem, lagger: null }];
  const { rutor, vid } = forlopp(led);
  // Från vilan till skon, två rörelser, och hem till vilan.
  assert.equal(rutor, OVERGANG + 20 + OVERGANG + 1);
  const STEG = 0.05;
  for (let ruta = STEG; ruta <= rutor - 1; ruta += STEG) {
    const [a, b] = [vid(ruta - STEG), vid(ruta)];
    assert.ok(Math.abs(lasX(b.stallning) - lasX(a.stallning)) < 0.2 * STEG, `handen hoppar vid ruta ${ruta}`);
    if (a.hand && b.hand) nara(b.hand.horn[0], a.hand.horn[0], 0.05 * STEG, `kortet hoppar vid ruta ${ruta}`);
  }
});

/** En pose med handen på `x`, och ett kort i luften om `kort` är sant. */
const posen = (x: number, kort = false): Pose => ({ stallning: stallning(x, kort ? { c: [0.2, 0.2, -1.2], l: [0, 0, -1], n: [0, 1, 0] } : null) });
const NEKAD: Pose = { stallning: { leder: { fel: {} }, kort: null, former: {} } };

test('en pose mitt i en rörelse stannar den, och stall och fortsatt går tillbaka till rutan', () => {
  const { spelare, bordet, stallda, kort, ga, klar, klara, bilder } = uppstallning({ kort: [SEXA] });
  spelare.spela([{ bakning: ge, lagger: ESS }, { bakning: hem, lagger: null }], { klar });
  // Kortet har landat, och handen är på väg till skon.
  spelare.stall(OVERGANG + 12);
  spelare.fortsatt();
  ga(50);
  const [ruta, x] = [spelare.ruta(), stallda.at(-1)!];
  assert.ok(ruta > OVERGANG + 12 && ruta < spelare.rutor() - 1);
  spelare.visaPose(posen(5, true));
  assert.deepEqual([stallda.at(-1), spelare.gar(), spelare.pose()?.stallning.kort !== null, kort()], [5, false, true, [SEXA.id, ESS.id]]);
  assert.equal(bordet.hand?.motiv, null);
  const vidPosen = bilder();
  ga(500);
  assert.deepEqual([bilder(), spelare.ruta(), klara()], [vidPosen, ruta, 0]);

  spelare.stall(ruta);
  assert.deepEqual([stallda.at(-1), bordet.hand, spelare.pose(), kort()], [x, null, null, [SEXA.id, ESS.id]]);
  // Till en ruta innan kortet har landat: då är det i handen och inte på bordet.
  spelare.visaPose(posen(5));
  spelare.stall(OVERGANG + 3);
  assert.deepEqual([kort(), bordet.hand?.motiv], [[SEXA.id], ESS.motiv]);
  spelare.visaPose(posen(5));
  assert.deepEqual([bordet.hand], [null]);
  spelare.fortsatt();
  assert.deepEqual([spelare.gar(), spelare.pose(), bordet.hand?.motiv], [true, null, ESS.motiv]);
  ga(3000);
  assert.deepEqual([klara(), kort(), stallda.at(-1)], [1, [SEXA.id, ESS.id], lasX(slutet(vilan).stallning)]);
});

test('spela börjar från posen som syns, och en nekad rörelse lämnar posen', () => {
  const { spelare, bordet, stallda, kort, ga } = uppstallning();
  spelare.visaPose(posen(5, true));
  assert.throws(() => spelare.spela([{ bakning: dra, lagger: null }, { bakning: dra, lagger: null }]), /efter varandra/);
  assert.deepEqual([stallda.at(-1), spelare.pose() !== null, bordet.hand !== null], [5, true, true]);
  spelare.spela([{ bakning: ge, lagger: ESS }]);
  assert.deepEqual([stallda.at(-1), spelare.pose(), bordet.hand], [5, null, null]);
  spelare.stall(1);
  assert.ok(stallda.at(-1)! < 5 && stallda.at(-1)! > 4, `hon hoppade till ${stallda.at(-1)}`);
  // Avbryts en rörelse av en pose och sedan av en ny rörelse läggs dess kort ändå.
  spelare.visaPose(posen(5));
  assert.deepEqual(kort(), []);
  spelare.spela([{ bakning: null, lagger: SEXA }]);
  assert.deepEqual([kort(), stallda.at(-1)], [[ESS.id, SEXA.id], 5]);
  ga(3000);
  assert.equal(stallda.at(-1), lasX(slutet(vilan).stallning));
});

test('en pose i vila behåller kort som någon annan har lagt, också när posen går bort', () => {
  for (const bort of ['stall', 'fortsatt', 'stang'] as const) {
    const { spelare, bordet, stallda, kort, klara, klar, ga } = uppstallning();
    spelare.spela([{ bakning: ge, lagger: ESS }], { klar });
    ga(3000);
    // Som lagg i index.ts.
    bordet.bild = { kort: [SEXA] };
    spelare.visaPose(posen(5, true));
    assert.deepEqual([kort(), bordet.hand?.motiv], [[SEXA.id], null]);
    spelare[bort](spelare.ruta());
    assert.deepEqual([kort(), bordet.hand, klara()], [[SEXA.id], null, 1], bort);
    if (bort !== 'stang') assert.deepEqual([stallda.at(-1), spelare.gar()], [lasX(slutet(vilan).stallning), false]);
  }
});

test('en pose för en annan docka kastar, och hon fortsätter med det hon gjorde', () => {
  const { spelare, bordet, kort, ga, klar, klara } = uppstallning();
  spelare.spela([{ bakning: ge, lagger: ESS }], { klar });
  ga(400);
  const [ruta, fore] = [spelare.ruta(), structuredClone(bordet)];
  assert.throws(() => spelare.visaPose(NEKAD), /Leden finns inte/);
  assert.deepEqual([spelare.ruta(), spelare.gar(), spelare.pose(), bordet], [ruta, true, null, fore]);
  ga(3000);
  assert.deepEqual([kort(), klara()], [[ESS.id], 1]);
  spelare.stang();
  spelare.visaPose(posen(5));
  assert.equal(spelare.pose(), null);
});

const DOLT: Bordskort = { id: 'DC2', motiv: null };
const VANT: Bordskort = { id: 'DC2', motiv: { r: 'K', s: '♦' } };
const ms = (rutor: number): number => (rutor * 1000) / PER_SEKUND;
/** Från vilan och tillbaka, med det dolda kortet i handen hela vägen. Filen säger inte när det ligger, som i dagens bakning. */
const vand = rorelse(VILA, VILA, { kort: givet('DC2', 0) });
const till = rorelse(VILA, SKO);

test('ett kort som läggs igen lämnar bordet i ledets första ruta, och ett som bara tas i den sista', () => {
  const { spelare, kort, bordet } = uppstallning();
  const led: Dockled[] = [{ bakning: vand, lagger: VANT, tar: ['DC2'] }, { bakning: till, lagger: null, tar: ['DC2', ESS.id] }];
  spelare.spela(led, { bord: { kort: [ESS, DOLT, SEXA] } });
  // I handen, och aldrig på bordet samtidigt.
  for (const ruta of [0, 5, 9.99]) {
    spelare.stall(ruta);
    assert.deepEqual([kort(), bordet.hand?.motiv], [[ESS.id, SEXA.id], VANT.motiv], `ruta ${ruta}`);
  }
  for (const ruta of [10, 19.99]) {
    spelare.stall(ruta);
    assert.deepEqual([bordet.bild.kort, bordet.hand], [[ESS, SEXA, VANT], null], `ruta ${ruta}`);
  }
  spelare.stall(20);
  assert.deepEqual(kort(), [SEXA.id]);
  // Ensamt ligger kortet i sista rutan, och syns inte i handen också.
  spelare.spela(led.slice(0, 1), { bord: { kort: [DOLT] } });
  spelare.stall(1e9);
  assert.deepEqual([bordet.bild.kort, bordet.hand], [[VANT], null]);
  // Utan film byts kortet i samma bild.
  spelare.spela([{ bakning: null, lagger: VANT, tar: ['DC2'] }], { bord: { kort: [DOLT] } });
  assert.deepEqual(bordet.bild.kort, [VANT]);
});

test('bordets prövning räknar bort de tagna korten, också mitt i, och ett avbrott både lägger och tar bort', () => {
  const { spelare, kort, ga } = uppstallning();
  const bord = { kort: [DOLT, ESS] };
  assert.throws(() => spelare.spela([{ bakning: vand, lagger: VANT }], { bord }), /samma plats/);
  // Kortet läggs innan det gamla är borta: bilden på slutet är hel, men inte den på vägen dit.
  assert.throws(() => spelare.spela([{ bakning: null, lagger: VANT }, { bakning: null, lagger: null, tar: ['DC2'] }], { bord }), /samma plats/);
  spelare.spela([{ bakning: vand, lagger: VANT, tar: ['DC2'] }, { bakning: till, lagger: null, tar: [ESS.id] }], { bord });
  ga(100);
  assert.deepEqual(kort(), [ESS.id]);
  spelare.spela([{ bakning: null, lagger: SEXA }]);
  assert.deepEqual(kort(), ['DC2', SEXA.id]);
});

test('ett led börjar tidigast på sin tid från planens början, hon står still till dess, och ett bortfall skjuter inte upp det', () => {
  const led: Dockled[] = [{ bakning: till, lagger: null }, { bakning: dra, lagger: null, tidigast: 500 }, { bakning: hem, lagger: ESS, tidigast: ms(40) }];
  const start = (leden: readonly Dockled[], x: number): number => {
    const { rutor, vid } = forlopp(leden);
    return Array.from({ length: rutor * 10 }, (_, i) => i / 10).findLast((ruta) => ruta <= 41 && Math.abs(lasX(vid(ruta).stallning) - x) < 1e-3)!;
  };
  const { vid } = forlopp(led);
  // Framme vid skon i ruta 10, draget från 15 till 25, och given från 40.
  assert.deepEqual([10, 12, 15, 20, 25, 39].map((ruta) => Math.round(lasX(vid(ruta).stallning) * 10) / 10), [1, 1, 1, 1.5, 2, 2]);
  assert.equal(start(led, 2), 40);
  // Utan filen till draget går hon till bordet med en övergång, och given börjar ändå i ruta 40.
  assert.equal(start([led[0]!, { ...led[1]!, bakning: null }, led[2]!], 2), 40);
  // Kortet hon redan har dragit stannar i handen medan hon väntar.
  const draget = rorelse(SKO, BORD, { kort: () => ({ c: [0.4, 0.05, -1.4], l: [0, 0, 1], n: [0, 1, 0] }) });
  const medKort = forlopp([{ bakning: draget, lagger: null }, { ...led[2]!, lagger: ESS }], slutet(hem));
  assert.deepEqual([9, 11, 39].map((ruta) => medKort.vid(ruta).hand?.motiv), [ESS.motiv, ESS.motiv, ESS.motiv]);
});

test('farten gör leden kortare, och kortet landar i samma bild av rörelsen', () => {
  const led = (fart?: number): Dockled[] => [{ bakning: ge, lagger: ESS, ...(fart ? { fart } : {}) }, { bakning: hem, lagger: null }];
  const [vanlig, snabb] = [forlopp(led(), slutet(hem)), forlopp(led(1.5), slutet(hem))];
  assert.equal(vanlig.rutor, 20 + OVERGANG + 1);
  assert.equal(snabb.rutor, Math.ceil(10 / 1.5 + 10) + OVERGANG + 1);
  assert.ok(Math.abs(lasX(snabb.vid(4).stallning) - lasX(vanlig.vid(6).stallning)) < 1e-6);
  assert.deepEqual([snabb.vid(3.99).lagda, snabb.vid(4.01).lagda, snabb.vid(3.99).hand?.motiv, snabb.vid(4.01).hand], [[], [ESS], ESS.motiv, null]);
});

test('ett kast glider till platsen medan hon står still, och kortet ligger när det är framme', () => {
  const { spelare, bordet, kort, stallda, ga, klar, klara } = uppstallning();
  const kast = (lagger: Bordskort, tidigast: number): Dockled => ({ bakning: null, lagger, kast: true, tidigast });
  spelare.spela([kast(ESS, 100), kast(SEXA, 1000)], { klar });
  const langd = (KAST_MS * PER_SEKUND) / 1000;
  assert.deepEqual([kort(), bordet.hand], [[], null]);
  spelare.stall(3 + langd / 2);
  assert.deepEqual([kort(), bordet.hand], [[], { horn: kastbana(ESS.id, 0.5), motiv: ESS.motiv }]);
  spelare.stall(3 + langd);
  assert.deepEqual([kort(), bordet.hand], [[ESS.id], null]);
  spelare.fortsatt();
  ga(3000);
  assert.deepEqual([kort(), bordet.hand, klara()], [[ESS.id, SEXA.id], null, 1]);
  assert.ok(stallda.every((x) => Math.abs(x) < 1e-3), 'dealern rörde sig under kastet');
  // Med en bakning är det rörelsen som gäller.
  assert.equal(forlopp([{ ...kast(ESS, 0), bakning: ge }]).rutor, forlopp([{ bakning: ge, lagger: ESS }]).rutor);
});

test('den som kommer sent ställs på rätt ruta och ser sedan samma sak som de andra', () => {
  const led: Dockled[] = [
    { bakning: till, lagger: null }, { bakning: ge, lagger: ESS, tidigast: 700, fart: 1.2 }, { bakning: null, lagger: SEXA, kast: true, tidigast: 1500 },
    { bakning: rorelse(BORD, VILA), lagger: null, tidigast: 2300 }, { bakning: vand, lagger: VANT, tar: ['DC2'], fart: 1.4 },
  ];
  const bord = { kort: [DOLT] };
  const med = uppstallning();
  med.spelare.spela(led, { bord });
  let sen = med;
  for (const ruta of [15, 27, 50, 75, 85]) {
    while (med.spelare.ruta() < ruta) med.ga(1000 / 60);
    sen = uppstallning();
    sen.spelare.spela(led, { bord, klar: sen.klar });
    sen.spelare.stall(med.spelare.ruta());
    assert.deepEqual([sen.bordet, sen.stallda.at(-1)], [med.bordet, med.stallda.at(-1)], `ruta ${ruta}`);
  }
  sen.spelare.fortsatt();
  med.ga(3000);
  sen.ga(3000);
  assert.deepEqual([sen.kort(), sen.klara(), sen.bordet], [[ESS.id, SEXA.id, 'DC2'], 1, med.bordet]);
  assert.equal(sen.bordet.hand, null);
});
