// Bordsbilden genom hela rundor: vad den visar i varje fas, och att den aldrig säger mer än skärmen har visat. Den riktiga
// koordinatorn spelar i minnet, och bildhjalp.ts prövar varje bild med kontraktets egen prövare när den kommer fram.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { ID } from '@scout/prov-fixtur';
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Atgard, Bordshand, Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Bordsbild, Fas, Kort } from '@scout/tjanster-sprites/kontrakt';
import { avgjordHand, innehallet, skedet, utfallet } from '../bordsbild/bilden.ts';
import { type Bildbord, type Bildval, bildbord, BOLAGEN, DEALERN, SPRITES } from './bildhjalp.ts';
import { START } from './hjalp.ts';

const { a1: ETT, a2: TVA } = ID.spelare;
const SALDO = 100_000;
const PLATS = 3;

/** Spelaren sitter på plats 3 med 10 000 satsat, och korten ligger överst i skon. Den tredje är dealerns öppna, den fjärde den dolda. */
async function satsat(t: TestContext, korten: readonly Kort[], val?: Bildval): Promise<Bildbord> {
  const b = await bildbord(t, val);
  await b.satt(ETT, [PLATS]);
  await b.satsa(ETT, PLATS);
  b.laggSko(korten);
  return b;
}
/** En hel runda med en spelare. atgarder är det spelaren gör i sin tur. */
async function runda(t: TestContext, korten: readonly Kort[], atgarder: readonly Atgard[], val?: Bildval): Promise<Bildbord> {
  const b = await satsat(t, korten, val);
  await b.klar(ETT);
  if (korten[1]!.startsWith('A')) {
    await b.tillFasen('forsakring');
    await b.forsakra(ETT, false);
  }
  for (const atgard of atgarder) {
    await b.till(async () => (await b.lage(ETT)).plan!.endAt <= b.tid.nu() && b.senaste().tur === PLATS, 'spelarens tur');
    await b.gor(ETT, atgard);
  }
  await b.tillFasen('avgjord');
  return b;
}
const forst = (b: Bildbord, fas: Fas): Bordsbild => b.bilder.find((bild) => bild.fas === fas)!;
const korten = (bild: Bordsbild): unknown => [bild.dealerkort, bild.platser.flatMap(({ hander }) => hander.map(({ kort }) => kort))];

test('varje fas i en runda visar det som skärmen har visat, och saldot och historiken väntar på avräkningen', async (t) => {
  const b = await runda(t, ['10♠', 'A♦', '9♥', '7♣'], ['stand']);
  assert.deepEqual(b.faserna(), ['insatser', 'giv', 'forsakring', 'spelarens_tur', 'dealerns_tur', 'avgjord']);
  const fas = (namn: Fas): Bordsbild => forst(b, namn);

  const { version, skickad, synligFran, ...insatser } = b.bilder[1]!;
  assert.deepEqual([version > START, skickad, synligFran], [true, START, START]);
  const tom = { senaste: [], sittning: { hander: 0, netto: 0 } };
  assert.deepEqual(insatser, {
    bolag: ID.bolag.a, bord: ID.bord.oppet, dealer: DEALERN, runda: null, fas: 'insatser', sprak: 'en', valuta: 'SEK', slut: START + 20_000, tur: null,
    dealerkort: [],
    platser: [{ plats: PLATS, spelare: b.senaste().platser[0]!.spelare, namn: 'Provperson C', saldo: SALDO - 10_000, insats: 10_000, hander: [], historik: tom }],
  });
  // Given säger inget kort och ingen sluttid: tiden hade sagt hur många kort som är på väg.
  assert.deepEqual([korten(fas('giv')), fas('giv').slut, fas('giv').tur], [[[], []], null, null]);
  assert.deepEqual([korten(fas('forsakring')), fas('forsakring').tur], [[['A♦'], [['10♠', '9♥']]], null]);
  assert.deepEqual([korten(fas('spelarens_tur')), fas('spelarens_tur').tur], [[['A♦'], [['10♠', '9♥']]], PLATS]);
  for (const namn of ['forsakring', 'spelarens_tur'] as const) assert.equal(fas(namn).slut, fas(namn).synligFran + 15_000, 'hela betänketiden återstår när korten har visats');
  assert.deepEqual(korten(fas('dealerns_tur')), [['A♦'], [['10♠', '9♥']]]);

  const rundan = fas('giv').runda!;
  for (const bild of b.bilder.filter((en) => en.fas !== 'avgjord')) {
    assert.ok(!JSON.stringify(bild).includes('7♣'), `det dolda kortet syns i ${bild.fas}`);
    const { saldo, historik } = bild.platser[0]!;
    assert.deepEqual([saldo, historik], [bild === b.bilder[0] ? SALDO : SALDO - 10_000, tom], bild.fas);
  }
  const hand = { runda: rundan, utfall: 'vann', insats: 10_000, netto: 10_000 };
  assert.deepEqual([fas('avgjord').dealerkort, fas('avgjord').platser], [['A♦', '7♣'], [{
    ...insatser.platser[0], saldo: SALDO + 10_000, hander: [{ nr: 1, kort: ['10♠', '9♥'], utfall: 'vann' }],
    historik: { senaste: [hand], sittning: { hander: 1, netto: 10_000 } },
  }]]);

  await b.tillFasen('insatser');
  assert.deepEqual([b.senaste().runda, b.senaste().platser[0]!.hander, b.senaste().platser[0]!.historik.sittning], [null, [], { hander: 1, netto: 10_000 }]);
});

test('två rundor som bara skiljer i det dolda kortet eller skons ordning ger samma bilder tills kortet har visats', async (t) => {
  // Samma frö ger samma id:n och samma tider, så hela bilder går att jämföra, med version, saldo och historik.
  const par = async (namn: string, ena: readonly Kort[], andra: readonly Kort[], atgarder: readonly Atgard[], tillOchMed: Fas): Promise<void> => {
    const bilder: Bordsbild[][] = [];
    for (const [nr, sko] of [ena, andra].entries()) {
      await t.test(`${namn}, ${nr === 0 ? 'den ena' : 'den andra'}`, async (t2) => {
        const b = await runda(t2, sko, atgarder);
        bilder.push(b.bilder.slice(0, b.bilder.findIndex(({ fas }) => fas === tillOchMed) + 1));
      });
    }
    assert.ok(bilder[0]!.length > 3, 'bilderna som jämförs finns');
    assert.deepEqual(bilder[0], bilder[1], namn);
  };
  await par('dealern vinner eller blir tjock', ['10♠', '6♦', '9♥', '10♣', '5♠'], ['10♠', '6♦', '9♥', '9♣', '10♠'], ['stand'], 'dealerns_tur');
  await par('nästa kort i skon', ['5♠', '9♦', '5♥', '10♣', '10♠'], ['5♠', '9♦', '5♥', '10♣', '2♠', '9♥'], ['hit', 'stand'], 'spelarens_tur');
  await par('blackjack under ett ess', ['10♠', 'A♦', '9♥', 'K♣'], ['10♠', 'A♦', '9♥', '7♣'], [], 'forsakring');
});

test('medan något rör sig skickas ingen ny bild, och ett draget kort syns först när det har landat', async (t) => {
  const b = await satsat(t, ['5♠', '9♦', '5♥', '10♣', '8♠']);
  await b.klar(ETT);
  await b.tillFasen('spelarens_tur');
  const antal = b.bilder.length;
  await b.gor(ETT, 'hit');
  const { plan, round } = await b.lage(ETT);
  assert.equal(round!.hands[0]!.cards.length, 3, 'läget har kortet redan');
  while (b.tid.nu() + 250 < plan!.endAt) {
    await b.ga(250);
    assert.equal(b.bilder.length, antal, 'kortet är i rörelse');
  }
  await b.ga(500);
  assert.deepEqual([korten(b.bilder[antal]!), b.bilder[antal]!.synligFran], [[['9♦'], [['5♠', '5♥', '8♠']]], plan!.endAt]);
});

test('en delad plats har båda händerna, insatsen är summan av dem, och två spelare har var sitt saldo', async (t) => {
  const b = await bildbord(t);
  await b.satt(ETT, [PLATS]);
  await b.satt(TVA, [5]);
  await b.satsa(ETT, PLATS);
  await b.satsa(TVA, 5, 2_500);
  // Plats 5 får kort och spelar först.
  b.laggSko(['10♥', '8♠', '6♦', '9♥', '8♥', '10♣', '3♠', '2♠', '10♦']);
  await b.klar(ETT);
  await b.klar(TVA);
  await b.tillFasen('spelarens_tur');
  assert.equal(b.senaste().tur, 5);
  await b.gor(TVA, 'stand');
  await b.till(() => b.senaste().tur === PLATS, 'den andra spelarens tur');
  await b.gor(ETT, 'split');
  await b.till(() => b.senaste().platser[0]!.hander.length === 2, 'den delade platsen');
  const bild = b.senaste();
  assert.deepEqual(bild.platser.map(({ plats, saldo, insats, hander }) => [plats, saldo, insats, hander]), [
    [PLATS, SALDO - 20_000, 20_000, [{ nr: 1, kort: ['8♠', '3♠'] }, { nr: 2, kort: ['8♥', '2♠'] }]],
    [5, SALDO - 2_500, 2_500, [{ nr: 1, kort: ['10♥', '9♥'] }]],
  ]);
  assert.notEqual(bild.platser[0]!.spelare, bild.platser[1]!.spelare);
});

test('ett svar om försäkring syns inte i saldot förrän alla har svarat och det har visats', async (t) => {
  const b = await bildbord(t);
  await b.satt(ETT, [PLATS]);
  await b.satt(TVA, [5]);
  await b.satsa(ETT, PLATS);
  await b.satsa(TVA, 5);
  b.laggSko(['10♥', '10♠', 'A♦', '9♥', '9♠', '7♣']);
  await b.klar(ETT);
  await b.klar(TVA);
  await b.tillFasen('forsakring');
  const antal = b.bilder.length;
  const pengar = (): unknown => b.senaste().platser.map(({ plats, saldo, insats }) => [plats, saldo, insats]);
  assert.deepEqual(pengar(), [[PLATS, SALDO - 10_000, 10_000], [5, SALDO - 10_000, 10_000]]);

  await b.forsakra(ETT, true);
  const [egen, annans] = [await b.lage(ETT), await b.lage(TVA)];
  assert.deepEqual([egen.me.available, annans.round!.phase, annans.round!.hands.map(({ insured }) => insured)], [SALDO - 15_000, 'insurance', [0, 0]]);
  await b.ga(2_000);
  assert.deepEqual([b.bilder.length, pengar()], [antal, [[PLATS, SALDO - 10_000, 10_000], [5, SALDO - 10_000, 10_000]]]);
  // Också en bild som skickas av ett annat skäl tiger om svaret.
  const tyst = innehallet('forsakring', START, egen, [egen, annans], () => ({ spelare: 'x', namn: 'x', historik: { senaste: [], sittning: { hander: 0, netto: 0 } } }));
  assert.deepEqual(tyst.platser.map(({ saldo }) => saldo), [SALDO - 10_000, SALDO - 10_000]);

  await b.forsakra(TVA, false);
  await b.tillFasen('spelarens_tur');
  assert.deepEqual(pengar(), [[PLATS, SALDO - 15_000, 15_000], [5, SALDO - 10_000, 10_000]]);
});

test('den som har flera platser har samma uppgifter på var och en, och ett bord som alla har lämnat säger det en gång', async (t) => {
  const b = await bildbord(t);
  await b.satt(ETT, [0, 6]);
  const [ena, andra] = b.senaste().platser;
  assert.deepEqual([ena!.plats, andra!.plats], [0, 6]);
  assert.deepEqual({ ...ena, plats: 6 }, andra);
  const { me } = await b.lage(ETT);
  await b.skicka(ETT, 'leave', { memberGen: me.memberGen });
  await b.ga(1_000);
  assert.deepEqual([b.senaste().fas, b.senaste().platser], ['insatser', []]);
  const antal = b.bilder.length;
  await b.ga(5_000);
  assert.equal(b.bilder.length, antal, 'ett stilla bord skickas inte om');
});

test('över dörren går inget konto, ingen adress och inget ur läget som spelaren inte ser. Loggen bär inget av det heller', async (t) => {
  const b = await runda(t, ['10♠', '9♦', '9♥', '7♣'], ['stand'], { namn: { [ETT]: 'provperson.a@konto.example.test' } });
  const allt = [...b.kroppar, ...b.logg].join('\n');
  for (const hemligt of [ETT, 'provperson', '@', 'example', SPRITES.nyckel, SPRITES.referenshemlighet, 'serial', 'shoe', 'commitment']) {
    assert.ok(!allt.includes(hemligt), `${hemligt} gick över dörren eller skrevs i loggen`);
  }
  assert.ok(b.bilder.every(({ platser }) => platser.every(({ namn }) => namn === 'p***')));
  const referensen = b.senaste().platser[0]!.spelare;
  for (const text of [referensen, 'p***', '♠', '110000']) assert.ok(!b.logg.join('\n').includes(text), 'loggen bär något ur bilden');
});

test('samma spelare hos samma dealer i två bolag: samma referens, men ingen hand från det ena syns i det andra', async (t) => {
  const b = await runda(t, ['10♠', '9♦', '9♥', '7♣'], ['stand']);
  const andra = { bordId: ID.bord.pausat };
  assert.notEqual(BOLAGEN[ID.bord.oppet], BOLAGEN[andra.bordId]);
  await b.satt(ETT, [1], andra);
  const hos = (bolag: string): Bordsbild => b.bilder.findLast((bild) => bild.bolag === bolag)!;
  const [har, dar] = [hos(ID.bolag.a), hos(ID.bolag.b)];
  assert.deepEqual([dar.bord, dar.dealer, dar.platser[0]!.spelare], [andra.bordId, har.dealer, har.platser[0]!.spelare]);
  assert.deepEqual(har.platser[0]!.historik.sittning, { hander: 1, netto: 10_000 });
  assert.deepEqual(dar.platser[0]!.historik, { senaste: [], sittning: { hander: 0, netto: 0 } });
});

test('utan Sprites byggs ingen bild och inget läses för den', async (t) => {
  const b = await bildbord(t, { sprites: null, lasVersionensDealer: () => assert.fail('dealern läses inte') });
  await b.satt(ETT, [PLATS]);
  await b.satsa(ETT, PLATS);
  await b.klar(ETT);
  await b.ga(5_000);
  assert.deepEqual([b.kroppar, b.logg.filter((rad) => rad.includes('bordsbild'))], [[], []]);
});

test('går dealern inte att läsa, eller finns den inte, skickas ingen bild och skälet loggas en gång per bord', async (t) => {
  const fall = {
    dealern_gar_inte_att_lasa: () => Promise.reject(Object.assign(new Error('permission denied for schema studio'), { code: '42501' })),
    dealern_saknas: async () => null,
  };
  for (const [orsak, lasVersionensDealer] of Object.entries(fall)) {
    await t.test(orsak, async (t2) => {
      const b = await satsat(t2, ['10♠', '9♦', '9♥', '7♣'], { lasVersionensDealer });
      await b.klar(ETT);
      await b.ga(90_000);
      const rader = b.logg.map((rad) => JSON.parse(rad) as Record<string, unknown>).filter(({ slag }) => slag === 'bordsbild');
      assert.deepEqual([b.kroppar, rader.map((rad) => [rad['orsak'], rad['bordId'], rad['kod']])], [
        [], [[orsak, ID.bord.oppet, orsak === 'dealern_saknas' ? undefined : '42501']],
      ]);
      assert.equal((await b.lage(ETT)).phase, 'bets', 'rundan är spelad och ett nytt fönster öppet');
      assert.equal(b.kontroll.settlements().length, 1);
    });
  }
});

// Räkningen ------------------------------------------------------------------------------------------------------------

test('ett läge som inte har visats klart ger ingen fas, och ett par som inte hör ihop ingen bild alls', () => {
  const plan = { id: 'p', startAt: START, endAt: START + 2_000, turnAt: START + 2_000 };
  const presentation = (events: readonly unknown[], ver = 4): Presentation =>
    ({ kind: 'plan', ver, startAt: START, endAt: START + 2_000, events } as unknown as Presentation);
  const lage = (val: Partial<Bordslage>): Bordslage => ({ phase: 'round', plan, round: { phase: 'decisions' }, presentationVer: 4, serverNow: START, ...val }) as Bordslage;
  const giv = presentation([{ type: 'deal', to: 'dealer', faceDown: true }]);
  const senare = presentation([{ type: 'deal', to: 'box' }]);

  assert.equal(skedet(lage({}), presentation([], 3), START), null);
  assert.equal(skedet(lage({}), null, START), null);
  const nar = (en: Partial<Bordslage>, visad: Presentation, nu: number): unknown => skedet(lage(en), visad, nu)?.fas;
  assert.equal(nar({}, giv, START - 1), null, 'given har inte börjat');
  assert.equal(nar({}, giv, START + 1_999), 'giv');
  assert.equal(nar({}, senare, START + 1_999), null);
  assert.equal(nar({}, senare, START + 2_000), 'spelarens_tur');
  assert.equal(nar({ phase: 'settled' }, senare, START + 1_999), null, 'ett avgjort läge berättas inte i förväg');
  assert.equal(nar({ phase: 'settled' }, giv, START + 1_999), null, 'inte heller när rundan tog slut i given');
  assert.equal(nar({ phase: 'settled' }, senare, START + 2_000), 'avgjord');
  assert.equal(nar({ phase: 'bets' }, senare, START), 'insatser');
});

test('handens utfall räknas utan försäkringen och sidoinsatserna, och nettot med dem', () => {
  const hand = (val: Partial<Bordshand>): Bordshand =>
    ({ stake: 1_000, pp: 0, tp: 0, insured: 0, result: 0, insuranceReturn: 0, sideReturn: 0, cards: [], ...val }) as unknown as Bordshand;
  const fall: [Partial<Bordshand>, string, number, number][] = [
    [{ result: 2_000 }, 'vann', 1_000, 1_000],
    [{ result: 2_500 }, 'blackjack', 1_000, 1_500],
    [{ result: 1_000 }, 'lika', 1_000, 0],
    [{ result: 0 }, 'forlorade', 1_000, -1_000],
    [{ result: 0, busted: true }, 'forlorade', 1_000, -1_000],
    // Försäkringen gav tillbaka allt, men handen förlorade mot dealerns blackjack.
    [{ result: 1_500, insured: 500, insuranceReturn: 1_500 }, 'forlorade', 1_500, 0],
    [{ result: 2_500, insured: 500, insuranceReturn: 1_500 }, 'lika', 1_500, 1_000],
    [{ result: 0, pp: 100, tp: 200, sideReturn: 1_300 }, 'forlorade', 1_300, 0],
    [{ stake: 2_000, result: 4_000, doubled: true }, 'vann', 2_000, 2_000],
  ];
  for (const [val, utfall, insats, netto] of fall) {
    assert.equal(utfallet(hand(val)), utfall, JSON.stringify(val));
    assert.deepEqual(avgjordHand(hand(val), 'r'), { runda: 'r', utfall, insats, netto }, JSON.stringify(val));
  }
});
