// Blackjack: given, dragen, dealerns regler, utbetalningen, och att det dolda kortet aldrig syns i förväg.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Drag, dra, type Handelse, type Lage, LEKAR, mojliga, start, summa, synligt } from '../blackjack/index.ts';
import { avgor } from '../blackjack/regler.ts';
import { startaMed } from '../blackjack/runda.ts';
import { bokfor, froslump, KORTLEKEN, lagg, nyPase, oppnaKort, START, type Svar } from '../motor/index.ts';
import { berattelse, fryst, korten, provaAllaKort } from './hjalp.ts';

/** Spelar dragen i tur och ordning ur en sko med just de här korten. Händelserna är hela rundans. */
function spela(sko: string, ...dragen: readonly Drag[]): { lage: Lage; berattat: readonly string[] } {
  let svar = fryst(startaMed(100, korten(sko)));
  const handelser: Handelse[] = [...svar.handelser];
  for (const drag of dragen) {
    svar = fryst(dra(svar.lage, drag));
    handelser.push(...svar.handelser);
  }
  return { lage: svar.lage, berattat: berattelse(handelser) };
}

test('ett ess är 11 så länge det går, och bara ett ess i taget', () => {
  const facit: readonly [string, number, boolean][] = [
    ['A', 11, true], ['A A', 12, true], ['A 6', 17, true], ['A 6 10', 17, false], ['A A 9', 21, true], ['A A 10', 12, false], ['A K', 21, true],
    ['J Q', 20, false], ['10 9 5', 24, false], ['5 5 A', 21, true], ['A A A A 7', 21, true], ['2 3 4', 9, false],
  ];
  for (const [kort, vantad, mjuk] of facit) assert.deepEqual(summa(korten(kort)), { summa: vantad, mjuk }, kort);
  assert.deepEqual(summa([]), { summa: 0, mjuk: false });
});

test('given: två kort var, dealerns andra med baksidan upp, och sedan väntar rundan på spelaren', () => {
  const { lage, berattat } = spela('10 6 7 9 2');
  assert.deepEqual(berattat, ['spelare 0: 10', 'dealer 0: 6', 'spelare 1: 7', 'dealer 1: dolt']);
  assert.equal(lage.fas, 'spelare');
  assert.deepEqual(synligt(lage), {
    fas: 'spelare', insats: 100, dolda: 1, utfall: null, utbetalt: 0,
    spelare: { kort: korten('10 7'), summa: 17, mjuk: false },
    dealer: { kort: korten('6'), summa: 6, mjuk: false },
  });
});

test('blackjack: 3 till 2 direkt, lika om dealern också har det, och förlust om bara dealern har det', () => {
  assert.deepEqual(spela('A 9 K 7').berattat.slice(4), ['dealer 1 vänds: 7', 'blackjack ger 250']);
  assert.deepEqual(spela('A A K K').berattat.slice(4), ['dealer 1 vänds: K', 'lika ger 100']);
  // Dealern tittar direkt, vilket av korten som än ligger öppet.
  assert.deepEqual(spela('10 A 9 K').berattat.slice(4), ['dealer 1 vänds: K', 'forlust ger 0']);
  assert.deepEqual(spela('10 K 9 A').berattat.slice(4), ['dealer 1 vänds: A', 'forlust ger 0']);
});

test('blackjack betalas i hela marker, avrundat neråt', () => {
  const ger = (insats: number): number => startaMed(insats, korten('A 9 K 7')).lage.utbetalt;
  assert.deepEqual([1, 25, 75, 100, 500, 625].map(ger), [2, 62, 187, 250, 1250, 1562]);
});

test('ett kort till: går handen över 21 är den tjock, och dealern vänder men tar inget', () => {
  const { lage, berattat } = spela('10 6 6 9 K 5', 'kort');
  assert.deepEqual(berattat.slice(4), ['spelare 2: K', 'dealer 1 vänds: 9', 'tjock ger 0']);
  assert.equal(synligt(lage).spelare.summa, 26);
  assert.equal(synligt(lage).dealer.summa, 15);
  // Gränsen går precis vid 22.
  assert.deepEqual(spela('10 6 6 9 6 5', 'kort').berattat.slice(4), ['spelare 2: 6', 'dealer 1 vänds: 9', 'tjock ger 0']);
});

test('ett kort till: under 21 får spelaren välja igen, och på 21 går turen till dealern', () => {
  const { lage, berattat } = spela('2 6 3 10 4', 'kort');
  assert.deepEqual(berattat.slice(4), ['spelare 2: 4']);
  assert.deepEqual(mojliga(lage), ['kort', 'stanna']);
  // Också på 20.
  assert.deepEqual(mojliga(spela('5 6 6 10 9', 'kort').lage), ['kort', 'stanna']);
  assert.deepEqual(spela('5 6 6 10 K K', 'kort').berattat.slice(4), ['spelare 2: K', 'dealer 1 vänds: 10', 'dealer 2: K', 'vinst ger 200']);
});

test('dealern tar till minst 17 och stannar på alla 17, också när ett ess räknas som 11', () => {
  const dealerns = (sko: string): readonly string[] => spela(sko, 'stanna').berattat.slice(4);
  assert.deepEqual(dealerns('10 10 8 6 A 9'), ['dealer 1 vänds: 6', 'dealer 2: A', 'vinst ger 200']);
  assert.deepEqual(dealerns('10 6 8 A 9'), ['dealer 1 vänds: A', 'vinst ger 200']);
  assert.deepEqual(dealerns('10 2 8 2 2 2 2 2 5 K'), [
    'dealer 1 vänds: 2', 'dealer 2: 2', 'dealer 3: 2', 'dealer 4: 2', 'dealer 5: 2', 'dealer 6: 5', 'vinst ger 200',
  ]);
  assert.deepEqual(dealerns('10 10 8 6 5'), ['dealer 1 vänds: 6', 'dealer 2: 5', 'forlust ger 0']);
  assert.deepEqual(dealerns('10 10 8 6 K'), ['dealer 1 vänds: 6', 'dealer 2: K', 'vinst ger 200']);
  assert.deepEqual(dealerns('10 10 8 8'), ['dealer 1 vänds: 8', 'lika ger 100']);
});

test('blackjack slår alla andra 21, åt båda hållen', () => {
  // I en runda tittar dealern direkt, så den andra raden kan aldrig komma där. Regeln ska gälla ändå.
  assert.equal(avgor(korten('A K'), korten('7 7 ♥7')), 'blackjack');
  assert.equal(avgor(korten('7 7 ♥7'), korten('A K')), 'forlust');
  assert.equal(avgor(korten('A K'), korten('♥A ♥K')), 'lika');
  assert.equal(avgor(korten('7 7 ♥7'), korten('5 6 K')), 'lika');
  assert.equal(spela('7 5 7 6 7 K', 'kort').lage.utfall, 'lika');
});

test('dubbla: insatsen höjs först, sedan precis ett kort, och sedan är det dealerns tur', () => {
  assert.deepEqual(spela('5 6 6 10 9 K', 'dubbla').berattat.slice(4), [
    'insats 200', 'spelare 2: 9', 'dealer 1 vänds: 10', 'dealer 2: K', 'vinst ger 400',
  ]);
  // Också när handen hade behövt ett till.
  assert.deepEqual(spela('5 10 6 8 2', 'dubbla').berattat.slice(4), ['insats 200', 'spelare 2: 2', 'dealer 1 vänds: 8', 'forlust ger 0']);
  assert.deepEqual(spela('5 10 6 8 7', 'dubbla').berattat.slice(4), ['insats 200', 'spelare 2: 7', 'dealer 1 vänds: 8', 'lika ger 200']);
  assert.deepEqual(spela('10 10 6 6 K', 'dubbla').berattat.slice(4), ['insats 200', 'spelare 2: K', 'dealer 1 vänds: 6', 'tjock ger 0']);
});

test('dubbla går bara på de två första korten, och bara när markerna räcker', () => {
  const { lage } = startaMed(100, korten('2 6 3 10 4 5 6 7'));
  assert.deepEqual(mojliga(lage), ['kort', 'stanna', 'dubbla']);
  assert.deepEqual(mojliga(lage, 100), ['kort', 'stanna', 'dubbla']);
  assert.deepEqual(mojliga(lage, 99), ['kort', 'stanna']);
  assert.throws(() => spela('2 6 3 10 4 5 6 7', 'kort', 'dubbla'), /dubbla går inte nu/);
});

test('när rundan är slut går inget drag, och en insats är alltid hela marker', () => {
  const { lage } = spela('10 10 8 8', 'stanna');
  assert.deepEqual(mojliga(lage), []);
  for (const drag of ['kort', 'stanna', 'dubbla'] as const) assert.throws(() => dra(lage, drag), /Rundan är slut/);
  assert.throws(() => dra(startaMed(100, korten('2 6 3 10')).lage, 'dela' as Drag), /dela går inte nu/);
  for (const insats of [0, -100, 12.5, NaN]) assert.throws(() => start(insats, froslump(1)), /hela marker/);
});

test('det som visas är lika vilket kort som än ligger dolt, och vilka som än ligger kvar i skon', () => {
  const giv = (dolt: string, resten: string): Svar<Lage, Handelse> => startaMed(100, korten(`5 9 6 ${dolt} ${resten}`));
  const svar = giv('2', '4 3 8');
  const efter = dra(svar.lage, 'kort');
  for (const { r, s } of KORTLEKEN) {
    const annan = giv(s + r, '4 K A');
    assert.deepEqual(annan.handelser, svar.handelser);
    assert.deepEqual(synligt(annan.lage), synligt(svar.lage));
    assert.deepEqual(mojliga(annan.lage), mojliga(svar.lage));
    const annanEfter = dra(annan.lage, 'kort');
    assert.deepEqual(annanEfter.handelser, efter.handelser);
    assert.deepEqual(synligt(annanEfter.lage), synligt(efter.lage));
  }
});

/** En hel runda där frön avgör både korten och dragen. Ger varje svar på vägen. */
function slumpadRunda(fro: number, insats = 100, marker = Infinity): readonly Svar<Lage, Handelse>[] {
  const val = froslump(fro + 1_000_000);
  const svaren = [fryst(start(insats, froslump(fro)))];
  for (let nu = svaren[0]!; nu.lage.fas === 'spelare'; nu = svaren.at(-1)!) {
    const dragen = mojliga(nu.lage, marker);
    svaren.push(fryst(dra(nu.lage, dragen[Math.floor(val() * dragen.length)]!)));
  }
  return svaren;
}

test('samma frö och samma drag ger samma runda, och ett läge går att spela om', () => {
  assert.deepEqual(slumpadRunda(5), slumpadRunda(5));
  assert.notDeepEqual(slumpadRunda(5), slumpadRunda(6));
  const { lage } = fryst(start(100, froslump(4)));
  assert.deepEqual(dra(lage, 'kort'), dra(lage, 'kort'));
});

test('tusen slumpade rundor: korten tar aldrig slut eller dubbleras, och händelserna säger samma sak som läget', () => {
  for (let fro = 0; fro < 1000; fro++) {
    const svaren = slumpadRunda(fro);
    for (const { lage } of svaren) provaAllaKort(lage, LEKAR);
    const handelser = svaren.flatMap((svar) => svar.handelser);
    const { lage } = svaren.at(-1)!;
    assert.deepEqual(oppnaKort(handelser, 'spelare'), lage.kort.spelare);
    assert.deepEqual(oppnaKort(handelser, 'dealer'), lage.kort.dealer);
    assert.deepEqual(handelser.at(-1), { slag: 'utfall', utfall: lage.utfall, utbetalt: lage.utbetalt });
    assert.equal(handelser.filter(({ slag }) => slag === 'utfall').length, 1);
    assert.equal(handelser.filter(({ slag }) => slag === 'vand').length, 1);
    assert.equal(lage.dolda.length, 0);
  }
});

test('markerna går jämnt ut: påsen ändras med precis det som rundan gav minus det som satsades', () => {
  let pase = nyPase();
  let netto = 0;
  for (let fro = 0; fro < 1000; fro++) {
    pase = lagg(pase, 25);
    for (const { lage, handelser } of slumpadRunda(fro, 25, pase.marker)) {
      pase = handelser.reduce(bokfor, pase);
      if (lage.fas === 'slut') netto += lage.utbetalt - lage.insats;
    }
    assert.equal(pase.insats, 0);
    assert.equal(pase.marker, START + netto);
    if (pase.marker < 50) break;
  }
});
