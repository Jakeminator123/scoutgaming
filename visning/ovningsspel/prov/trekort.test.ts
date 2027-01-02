// Trekortspoker: vad händerna är värda, rundan, utbetalningen, och husets fördel med alla händer mot alla händer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bokfor, froslump, type Kort, KORTLEKEN, lagg, nyPase, oppnaKort } from '../motor/index.ts';
import { type Drag, dra, FORDEL, jamfor, type Lage, mojliga, type Rang, rang, start, synligt } from '../trekort/index.ts';
import { avgor, utbetalning } from '../trekort/regler.ts';
import { startaMed } from '../trekort/runda.ts';
import { berattelse, fryst, korten, provaAllaKort } from './hjalp.ts';

/** Alla 22 100 händer, som nummer i kortleken. */
const HANDERNA: (readonly [number, number, number])[] = [];
for (let a = 0; a < 52; a++) {
  for (let b = a + 1; b < 52; b++) {
    for (let c = b + 1; c < 52; c++) HANDERNA.push([a, b, c]);
  }
}
const handen = (nummer: readonly number[]): readonly Kort[] => nummer.map((nr) => KORTLEKEN[nr]!);

test('alla 22 100 händer: varje slag finns precis så många gånger som det ska', () => {
  const antal: Record<string, number> = {};
  for (const nummer of HANDERNA) {
    const { slag } = rang(handen(nummer));
    antal[slag] = (antal[slag] ?? 0) + 1;
  }
  assert.deepEqual(antal, { fargstege: 48, triss: 52, stege: 720, farg: 1096, par: 3744, hogt: 16_440 });
});

test('händerna i ordning från sämst till bäst: var och en slår alla före sig', () => {
  const stigande = [
    '2 3 ♥5', '2 4 ♥5', '2 3 ♥6', 'Q 6 ♥3', 'Q 6 ♥4', 'Q 7 ♥2', 'K 2 ♥3', 'A 2 ♥4', 'A K ♥J',
    '2 ♥2 3', '2 ♥2 A', '3 ♥3 2', 'K ♥K A', 'A ♥A 2', 'A ♥A K',
    '2 3 5', '2 4 5', 'A K J',
    'A 2 ♥3', '2 3 ♥4', 'J Q ♥K', 'Q K ♥A',
    '2 ♥2 ♦2', '3 ♥3 ♦3', 'A ♥A ♦A',
    'A 2 3', '2 3 4', 'Q K A',
  ].map((kort) => rang(korten(kort)));
  stigande.forEach((a, nrA) => stigande.forEach((b, nrB) => {
    assert.equal(Math.sign(jamfor(a, b)), Math.sign(nrA - nrB), `${JSON.stringify(a)} mot ${JSON.stringify(b)}`);
  }));
});

test('färgen och ordningen på korten spelar ingen roll för värdet', () => {
  assert.deepEqual(rang(korten('♥9 ♦K 4')), { slag: 'hogt', ordning: [13, 9, 4] });
  for (const samma of ['4 ♥9 ♦K', '♣K ♦4 ♥9', '♥9 ♥4 ♠K']) assert.equal(jamfor(rang(korten(samma)), rang(korten('♥9 ♦K 4'))), 0);
  assert.deepEqual(rang(korten('7 ♥A ♦7')), { slag: 'par', ordning: [7, 14] });
  assert.deepEqual(rang(korten('♥3 A 2')), { slag: 'stege', ordning: [3] });
  // Kung, ess och tvåa är ingen stege.
  assert.equal(rang(korten('♥K A 2')).slag, 'hogt');
  for (const fel of ['A', 'A K', 'A K Q J']) assert.throws(() => rang(korten(fel)), /tre kort/);
});

/** En hel runda med ante 100: spelarens tre kort, dealerns tre kort och draget. */
function spela(spelarens: string, dealerns: string, drag: Drag = 'spela'): Lage {
  return fryst(dra(fryst(startaMed(100, korten(`${spelarens} ${dealerns}`))).lage, drag)).lage;
}

test('given: spelarens tre kort öppet, sedan dealerns tre med baksidan upp, och sedan väntar rundan', () => {
  const { lage, handelser } = startaMed(100, korten('A ♥K 9 2 3 ♥4 7'));
  assert.deepEqual(berattelse(handelser), ['spelare 0: A', 'spelare 1: ♥K', 'spelare 2: 9', 'dealer 0: dolt', 'dealer 1: dolt', 'dealer 2: dolt']);
  assert.deepEqual(synligt(lage), {
    fas: 'spelare', insats: 100, dolda: 3, utfall: null, utbetalt: 0,
    spelare: { kort: korten('A ♥K 9'), rang: { slag: 'hogt', ordning: [14, 13, 9] } },
    dealer: { kort: [], rang: null },
  });
  assert.deepEqual(mojliga(lage), ['spela', 'lagg']);
});

test('spela: en lika stor insats till, dealern vänder sina tre kort, och rundan görs upp', () => {
  const svar = dra(startaMed(100, korten('A ♥K 9 Q 3 ♥4')).lage, 'spela');
  assert.deepEqual(berattelse(svar.handelser), ['insats 200', 'dealer 0 vänds: Q', 'dealer 1 vänds: 3', 'dealer 2 vänds: ♥4', 'vinst ger 400']);
  assert.deepEqual(synligt(svar.lage).dealer, { kort: korten('Q 3 ♥4'), rang: { slag: 'hogt', ordning: [12, 4, 3] } });
  assert.deepEqual([svar.lage.fas, svar.lage.insats, synligt(svar.lage).dolda], ['slut', 200, 0]);
});

test('lägga sig: anten är förlorad, också med den bästa handen, och dealern visar ändå', () => {
  const svar = dra(startaMed(100, korten('Q K A 2 3 ♥5')).lage, 'lagg');
  assert.deepEqual(berattelse(svar.handelser), ['dealer 0 vänds: 2', 'dealer 1 vänds: 3', 'dealer 2 vänds: ♥5', 'lagd ger 0']);
  assert.equal(svar.lage.insats, 100);
});

test('dealern är med på dam hög eller bättre', () => {
  const utfall = (dealerns: string): string | null => spela('A ♥K 9', dealerns).utfall;
  for (const svag of ['J 10 ♥8', 'J 2 ♥3', '2 3 ♥5']) assert.equal(utfall(svag), 'okvalificerad', svag);
  for (const svag of ['Q 2 ♥3', 'Q J ♥9', 'K 2 ♥3']) assert.equal(utfall(svag), 'vinst', svag);
  for (const stark of ['2 ♥2 3', '♦2 ♦4 ♦6', '9 10 ♥J', '♦A ♦2 ♥3']) assert.equal(utfall(stark), 'forlust', stark);
});

test('utbetalningen för varje utfall, med och utan antebonus', () => {
  // Spelarens kort, dealerns kort, utfallet och allt som kommer tillbaka på anten 100 och den andra insatsen 100.
  const facit: readonly [string, string, string, number][] = [
    ['K ♥9 2', 'Q ♥8 3', 'vinst', 400],
    ['K ♥9 2', 'J ♥8 3', 'okvalificerad', 300],
    ['K ♥9 2', '♦K ♦9 ♥2', 'lika', 200],
    ['K ♥9 2', 'A ♥8 3', 'forlust', 0],
    // Dealern är inte med, så det räcker med vilken hand som helst.
    ['2 ♥3 5', 'J ♥8 3', 'okvalificerad', 300],
    ['2 ♥3 5', 'Q ♥8 3', 'forlust', 0],
    // En stege ger en ante till, vad dealern än har.
    ['5 ♥6 7', 'Q ♥8 3', 'vinst', 500],
    ['5 ♥6 7', 'J ♥8 3', 'okvalificerad', 400],
    ['5 ♥6 7', '♦5 ♦6 ♥7', 'lika', 300],
    ['5 ♥6 7', '♦8 ♦6 ♥7', 'forlust', 100],
    // En triss ger fyra.
    ['5 ♥5 ♦5', 'Q ♥8 3', 'vinst', 800],
    ['5 ♥5 ♦5', 'J ♥8 3', 'okvalificerad', 700],
    ['5 ♥5 ♦5', '8 ♥8 ♦8', 'forlust', 400],
    // En färgstege ger fem.
    ['5 6 7', 'Q ♥8 3', 'vinst', 900],
    ['5 6 7', 'J ♥8 3', 'okvalificerad', 800],
    ['5 6 7', '♦5 ♦6 ♦7', 'lika', 700],
    ['5 6 7', '♦8 ♦6 ♦7', 'forlust', 500],
    // Färg och par ger ingen bonus.
    ['2 5 9', 'Q ♥8 3', 'vinst', 400],
    ['A ♥A 9', 'Q ♥8 3', 'vinst', 400],
  ];
  for (const [spelarens, dealerns, utfall, utbetalt] of facit) {
    const lage = spela(spelarens, dealerns);
    assert.deepEqual([lage.utfall, lage.utbetalt], [utfall, utbetalt], `${spelarens} mot ${dealerns}`);
    // Den som lägger sig får aldrig något tillbaka, och ingen bonus.
    assert.deepEqual([spela(spelarens, dealerns, 'lagg').utfall, spela(spelarens, dealerns, 'lagg').utbetalt], ['lagd', 0]);
  }
});

test('räcker markerna inte till en ante till går det bara att lägga sig, och efter rundan går inget', () => {
  const { lage } = startaMed(100, korten('A ♥K 9 2 3 ♥4'));
  assert.deepEqual(mojliga(lage, 100), ['spela', 'lagg']);
  assert.deepEqual(mojliga(lage, 99), ['lagg']);
  const slut = dra(lage, 'spela').lage;
  assert.deepEqual(mojliga(slut), []);
  for (const drag of ['spela', 'lagg'] as const) assert.throws(() => dra(slut, drag), /Rundan är slut/);
  assert.throws(() => dra(lage, 'kort' as Drag), /kort går inte nu/);
  for (const ante of [0, 12.5, -25]) assert.throws(() => start(ante, froslump(1)), /hela marker/);
});

test('det som visas före valet är lika vilka tre kort dealern än har, och i vilken ordning resten ligger', () => {
  const sko = fryst([...korten('A ♥K 9'), ...KORTLEKEN.filter((kort) => !korten('A ♥K 9').includes(kort))]);
  const forsta = startaMed(100, sko);
  for (let fro = 0; fro < 200; fro++) {
    const slump = froslump(fro);
    const resten = sko.slice(3).map((kort) => ({ kort, plats: slump() })).sort((a, b) => a.plats - b.plats).map(({ kort }) => kort);
    const annan = startaMed(100, [...sko.slice(0, 3), ...resten]);
    assert.deepEqual(annan.handelser, forsta.handelser);
    assert.deepEqual(synligt(annan.lage), synligt(forsta.lage));
    assert.deepEqual(mojliga(annan.lage), mojliga(forsta.lage));
  }
});

test('tusen slumpade rundor: samma frö ger samma runda, inga kort försvinner, och markerna går jämnt ut', () => {
  assert.deepEqual(start(100, froslump(3)), start(100, froslump(3)));
  let pase = nyPase();
  for (let fro = 0; fro < 1000; fro++) {
    const fore = pase.marker;
    pase = lagg(pase, 25);
    const giv = fryst(start(pase.insats, froslump(fro)));
    const drag = mojliga(giv.lage, pase.marker)[fro % 4 === 0 ? 1 : 0] ?? 'lagg';
    const svar = fryst(dra(giv.lage, drag));
    const handelser = [...giv.handelser, ...svar.handelser];
    // Precis en lek. FORDEL är räknad för det.
    provaAllaKort(giv.lage, 1);
    provaAllaKort(svar.lage, 1);
    assert.deepEqual(oppnaKort(handelser, 'spelare'), svar.lage.kort.spelare);
    assert.deepEqual(oppnaKort(handelser, 'dealer'), svar.lage.kort.dealer);
    pase = handelser.reduce(bokfor, pase);
    assert.deepEqual(pase, { marker: fore - svar.lage.insats + svar.lage.utbetalt, insats: 0 });
    if (pase.marker < 50) pase = nyPase();
  }
});

test('husets fördel, exakt: alla händer mot alla händer, och dam, sexa, fyra är precis gränsen för att spela', () => {
  // Det finns bara några hundra olika värden, så varje par av värden behöver bara avgöras en gång.
  const varden = new Map<string, { readonly nr: number; readonly rang: Rang }>();
  const vardeNr = Uint16Array.from(HANDERNA, (nummer) => {
    const ett = rang(handen(nummer));
    const nyckel = `${ett.slag} ${ett.ordning.join()}`;
    if (!varden.has(nyckel)) varden.set(nyckel, { nr: varden.size, rang: ett });
    return varden.get(nyckel)!.nr;
  });
  const dealerns = [...varden.values()].map((ett) => ett.rang);

  /** Vad det ger i snitt att spela handen, i antar, mot alla 18 424 händer som dealern kan ha. */
  const attSpela = (nummer: readonly number[]): number => {
    const tagna = new Uint8Array(52);
    for (const nr of nummer) tagna[nr] = 1;
    const antal = new Uint32Array(dealerns.length);
    HANDERNA.forEach(([a, b, c], nr) => { if (!tagna[a] && !tagna[b] && !tagna[c]) antal[vardeNr[nr]!]!++; });
    const spelarens = rang(handen(nummer));
    return dealerns.reduce((summa, dealer, nr) => summa + antal[nr]! * (utbetalning(avgor(spelarens, dealer), 1, spelarens) - 2), 0) / 18_424;
  };

  // Två händer som bara skiljer sig i vilka färger de har, men inte i hur färgerna hör ihop, är lika mycket värda.
  const sorter = new Map<string, { readonly nummer: readonly number[]; antal: number }>();
  for (const nummer of HANDERNA) {
    const iOrdning = [...nummer].sort((a, b) => (a % 13) - (b % 13) || a - b);
    const farger = iOrdning.map((nr) => Math.floor(nr / 13));
    const sort = iOrdning.map((nr, plats) => `${nr % 13}:${farger.indexOf(farger[plats]!)}`).join(' ');
    const redan = sorter.get(sort);
    if (redan) redan.antal++;
    else sorter.set(sort, { nummer, antal: 1 });
  }

  const gransen = rang(korten('Q 6 ♥4'));
  let netto = 0;
  for (const { nummer, antal } of sorter.values()) {
    const spelar = jamfor(rang(handen(nummer)), gransen) >= 0;
    const ger = attSpela(nummer);
    // Att lägga sig kostar alltid anten. Strategin ska välja det som är bäst för varje hand.
    assert.equal(ger > -1, spelar, `${JSON.stringify(handen(nummer))} ger ${ger}`);
    netto += antal * (spelar ? ger : -1);
  }
  const fordel = (-100 * netto) / HANDERNA.length;
  assert.ok(Math.abs(fordel - FORDEL) < 0.005, `uträknat blev det ${fordel.toFixed(4)} procent`);
});
