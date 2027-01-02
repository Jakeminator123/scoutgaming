// Motorn: korten, blandningen, slumpen och påsen med låtsasmarker.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  angra, arTom, betala, blandad, bokfor, froslump, fyllPa, ge, geDolt, gorUpp, heltal, hoj, type Korthandelse, KORTLEKEN, lagg, nyPase, nyRunda,
  oppnaKort, type Pase, START, VALORER, vandDolda, webbslump,
} from '../motor/index.ts';
import { berattelse, fryst, korten } from './hjalp.ts';

const namnen = (kort: typeof KORTLEKEN): string[] => kort.map(({ r, s }) => s + r);

test('kortleken är 52 olika kort: fyra färger med tretton valörer', () => {
  assert.equal(new Set(namnen(KORTLEKEN)).size, 52);
  assert.equal(new Set(KORTLEKEN.map(({ s }) => s)).size, 4);
  assert.equal(new Set(KORTLEKEN.map(({ r }) => r)).size, 13);
});

test('en sko har varje kort en gång per lek, och bara ordningen beror på slumpen', () => {
  const fore = namnen(KORTLEKEN);
  const sko = blandad(6, froslump(1));
  assert.deepEqual(namnen(sko).sort(), Array.from({ length: 6 }, () => fore).flat().sort());
  assert.deepEqual(blandad(6, froslump(1)), sko);
  assert.notDeepEqual(blandad(6, froslump(2)), sko);
  assert.deepEqual(namnen(KORTLEKEN), fore, 'själva kortleken ska ligga kvar i ordning');
});

test('blandningen är rättvis: varje kort hamnar lika ofta på varje plats', () => {
  const slump = froslump(7);
  const blandningar = 20_000;
  const nummer = new Map(KORTLEKEN.map((kort, nr) => [kort, nr]));
  const antal = new Uint32Array(52 * 52);
  for (let gang = 0; gang < blandningar; gang++) {
    blandad(1, slump).forEach((kort, plats) => antal[plats * 52 + nummer.get(kort)!]!++);
  }
  // Chitvå med 51 gånger 51 frihetsgrader. Fem standardavvikelser åt varje håll.
  const vantat = blandningar / 52;
  const avvikelse = antal.reduce((summa, ett) => summa + (ett - vantat) ** 2 / vantat, 0);
  assert.ok(Math.abs(avvikelse - 51 ** 2) < 5 * Math.sqrt(2 * 51 ** 2), `chitvå blev ${avvikelse.toFixed(0)}`);
});

test('webbslumpen kommer ur webbläsarens säkra slump, har 53 bitar och når aldrig 1', (t) => {
  const bitar = Array.from({ length: 200 }, webbslump()).map((tal) => tal * 2 ** 53);
  assert.ok(bitar.every((tal) => Number.isInteger(tal) && tal >= 0 && tal < 2 ** 53));
  assert.ok(bitar.some((tal) => tal % 2 === 1), 'den sista biten ska också slumpas');
  assert.equal(new Set(bitar).size, 200);

  const kallan = t.mock.method(globalThis.crypto, 'getRandomValues', (ord: Uint32Array) => ord.fill(0xffffffff));
  assert.equal(webbslump()(), 1 - 2 ** -53);
  assert.equal(heltal(webbslump(), 37), 36);
  kallan.mock.mockImplementation((ord: Uint32Array) => ord.fill(0));
  assert.equal(webbslump()(), 0);
  // Talets två halvor kommer ur var sitt ord. Ur samma ord hade bara 32 av bitarna varit slumpade.
  for (const [ord, tal] of [[[2 ** 5, 0], 2 ** -27], [[0, 2 ** 6], 2 ** -53]] as const) {
    kallan.mock.mockImplementation((platser: Uint32Array) => {
      platser.set(ord);
      return platser;
    });
    assert.equal(webbslump()(), tal);
  }
});

test('fröslumpen: samma frö ger samma tal, och talen är jämnt fördelade från 0 till 1', () => {
  const talen = (fro: number): number[] => Array.from({ length: 37_000 }, froslump(fro));
  assert.deepEqual(talen(3), talen(3));
  assert.notDeepEqual(talen(3), talen(4));
  // Talen som mulberry32 ska ge, uträknade för sig. Ändras de blir en visning med frö en annan än i går.
  assert.deepEqual(talen(1).slice(0, 3).map((tal) => tal * 2 ** 32), [2693262067, 11749833, 2265367787]);
  assert.ok(talen(3).every((tal) => tal >= 0 && tal < 1));
  const slump = froslump(5);
  const antal = Array.from({ length: 37 }, () => 0);
  for (let gang = 0; gang < 37_000; gang++) antal[heltal(slump, 37)]!++;
  // Tusen på varje, med fem standardavvikelser åt varje håll.
  assert.ok(antal.every((ett) => Math.abs(ett - 1000) < 5 * Math.sqrt(1000)), antal.join());
});

test('en slump utanför 0 till 1 ger ett fel, aldrig ett tomt kort', () => {
  const enListaSomTarSlut = [0.2, 0.7];
  for (const slump of [() => 1, () => -0.1, () => NaN, () => enListaSomTarSlut.shift()!]) {
    assert.throws(() => blandad(1, slump), /från 0 upp till men aldrig 1/);
  }
  // Ytterkanterna går bra: 0, och det sista talet före 1.
  assert.deepEqual([heltal(() => 0, 312), heltal(() => 1 - 2 ** -53, 312)], [0, 311]);
});

test('påsen: att lägga och ångra flyttar marker mellan spelaren och bordet, och skapar inga', () => {
  let pase = fryst(nyPase());
  assert.deepEqual(pase, { marker: START, insats: 0 });
  for (const varde of VALORER) {
    pase = fryst(lagg(pase, varde));
    assert.equal(pase.marker + pase.insats, START);
  }
  assert.deepEqual(pase, { marker: 4375, insats: 625 });
  assert.deepEqual(angra(pase), nyPase());
  const orord = nyPase();
  assert.equal(angra(orord), orord);
});

test('påsen: räcker inte markerna kommer samma påse tillbaka', () => {
  const pase: Pase = fryst({ marker: 99, insats: 400 });
  assert.equal(lagg(pase, 100), pase);
  assert.deepEqual(lagg(pase, 99), { marker: 0, insats: 499 });
});

test('påsen: när rundan är slut är insatsen förbrukad och utbetalningen inne', () => {
  const pase = lagg(nyPase(), 100);
  assert.deepEqual(betala(pase, 0), { marker: 4900, insats: 0 });
  assert.deepEqual(betala(pase, 100), { marker: 5000, insats: 0 });
  assert.deepEqual(betala(pase, 250), { marker: 5150, insats: 0 });
});

test('påsen följer händelserna: höjningen och utfallet ändrar den, korten gör det inte', () => {
  const pase = fryst(lagg(nyPase(), 100));
  const [kort] = korten('A');
  assert.equal(bokfor(pase, { slag: 'kort', till: 'spelare', nr: 0, kort: kort! }), pase);
  assert.equal(bokfor(pase, { slag: 'vand', till: 'dealer', nr: 1, kort: kort! }), pase);
  const hojd = bokfor(pase, { slag: 'hojning', insats: 200 });
  assert.deepEqual(hojd, { marker: 4800, insats: 200 });
  // Har sidan redan flyttat markerna blir det inte en gång till.
  assert.equal(bokfor(hojd, { slag: 'hojning', insats: 200 }), hojd);
  assert.deepEqual(bokfor(hojd, { slag: 'utfall', utfall: 'vinst', utbetalt: 400 }), { marker: 5200, insats: 0 });
  assert.throws(() => bokfor({ marker: 99, insats: 100 }, { slag: 'hojning', insats: 200 }), /kostar 100 marker/);
});

test('påsen: en höjning får kosta precis allt som är kvar', () => {
  assert.deepEqual(bokfor({ marker: 100, insats: 100 }, { slag: 'hojning', insats: 200 }), { marker: 0, insats: 200 });
});

test('påsen: samma runda betalas bara en gång, och den som har tagit tillbaka insatsen får ingen vinst', () => {
  const lagd = fryst(lagg(nyPase(), 100));
  const rundan: readonly Korthandelse[] = [{ slag: 'hojning', insats: 200 }, { slag: 'utfall', utfall: 'vinst', utbetalt: 400 }];
  const efter = fryst(rundan.reduce(bokfor, lagd));
  assert.deepEqual(efter, { marker: 5200, insats: 0 });
  // Ett dubbeltryck, eller en sida som spelar upp rundan en gång till.
  assert.equal(rundan.reduce(bokfor, efter), efter);
  assert.equal(betala(efter, 400), efter);
  // Rundan avbröts, och resten av händelserna kom efteråt.
  const tillbaka = fryst(angra(lagd));
  assert.equal(rundan.reduce(bokfor, tillbaka), tillbaka);
});

test('påsen tar bara hela marker', () => {
  for (const belopp of [0, -25, 12.5, NaN, Infinity]) assert.throws(() => lagg(nyPase(), belopp), /hela marker/);
  for (const belopp of [-1, 37.5, NaN]) assert.throws(() => betala(nyPase(), belopp), /hela marker/);
});

test('påsen fylls på först när inget ligger på bordet och inte ens den minsta markern går att lägga', () => {
  const tom: Pase = { marker: 24, insats: 0 };
  assert.ok(arTom(tom));
  assert.deepEqual(fyllPa(tom), nyPase());
  for (const pase of [{ marker: 25, insats: 0 }, { marker: 0, insats: 25 }, nyPase()]) {
    assert.ok(!arTom(pase));
    assert.equal(fyllPa(pase), pase);
  }
});

test('korten numreras per plats, också de dolda, och oppnaKort ser bara det som har visats', () => {
  let runda = nyRunda<'spelare' | 'dealer', never>({ spelare: [], dealer: [] }, 25, korten('2 3 4 5 6'));
  runda = geDolt(runda, 'dealer');
  runda = ge(runda, 'spelare');
  runda = ge(runda, 'dealer');
  runda = geDolt(runda, 'dealer');
  runda = vandDolda(runda);
  runda = ge(runda, 'dealer');
  const { handelser } = runda;
  assert.deepEqual(berattelse(handelser), [
    'dealer 0: dolt', 'spelare 0: 3', 'dealer 1: 4', 'dealer 2: dolt', 'dealer 0 vänds: 2', 'dealer 2 vänds: 5', 'dealer 3: 6',
  ]);

  const syns = (antal: number, plats: 'spelare' | 'dealer'): string => oppnaKort(handelser.slice(0, antal), plats).map(({ r }) => r).join(' ');
  assert.deepEqual(handelser.map((_, nr) => syns(nr + 1, 'dealer')), ['', '', '4', '4', '2 4', '2 4 5', '2 4 5 6']);
  assert.equal(syns(1, 'spelare'), '');
  assert.equal(syns(7, 'spelare'), '3');
  // @ts-expect-error En felstavad plats stoppas av tsc. Annars hade den bara gett en tom hand.
  assert.deepEqual(oppnaKort(handelser, 'spelaren'), []);
  const utanKort: readonly Korthandelse[] = [{ slag: 'hojning', insats: 50 }];
  assert.deepEqual(oppnaKort(utanKort, 'spelare'), []);
});

test('tar korten slut i skon blir det ett fel, aldrig ett tomt kort', () => {
  const runda = nyRunda<'spelare', never>({ spelare: [] }, 25, []);
  assert.throws(() => ge(runda, 'spelare'), /Skon är slut/);
});

test('stegen tar bara hela marker, och en höjning är alltid mer än det som redan ligger', () => {
  const runda = nyRunda<'spelare', 'vinst'>({ spelare: [] }, 100, []);
  for (const insats of [100, 50, 0, -100, 150.5, NaN]) assert.throws(() => hoj(runda, insats), /hela marker/, `höj till ${insats}`);
  for (const utbetalt of [-1, 62.5, NaN]) assert.throws(() => gorUpp(runda, 'vinst', utbetalt), /hela marker/, `betala ut ${utbetalt}`);
  assert.deepEqual(berattelse(gorUpp(hoj(runda, 101), 'vinst', 0).handelser), ['insats 101', 'vinst ger 0']);
});
