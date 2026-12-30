// Händelserna: ordningen dealern visar dem i, det dolda kortet, handens nummer och översättningen av utkorgens rader.
// De första proven räknar ur kärnans vyer. De sista går genom koordinatorn, som sätter handNr och skriver raden.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Utkorgsrad } from '@scout/grund-spelbord/portar';
import { newGame, publicView, step } from '../karna/regler.ts';
import type { Kommando, Spellage, Utfall } from '../karna/regler.ts';
import type { Skodrag } from '../karna/skobevis.ts';
import { reconnectPresentation } from '../kontrakt/ateranslutning.ts';
import { type Handelse, type Presentation, presentationEvents, settlementLine } from '../kontrakt/handelser.ts';
import type { Atgard, Bordshand, Bordsrunda, Bordsvy, HandNr, Insats, Kort, Spelvy, Valor } from '../kontrakt/lage.ts';
import { oversattPresentation } from '../spelbord/oversattare.ts';
import type { Bordstillstand, Utkorgsinnehall } from '../spelbord/typer.ts';
import { BORD, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';
import { skapaVisningsgrind } from './visningsgrind.ts';

type Av<T extends Handelse['type']> = Extract<Handelse, { type: T }>;
const av = <T extends Handelse['type']>(handelser: readonly Handelse[], typ: T): Av<T>[] => handelser.filter((h): h is Av<T> => h.type === typ);
const typer = (handelser: readonly Handelse[]): string[] => handelser.map((h) => h.type);
/** Korten i den ordning de visas, till exempel plats3#2 eller dolt#5. */
const ordning = (handelser: readonly Handelse[]): string[] => handelser.flatMap((h) => {
  if (h.type === 'reveal') return `vands#${h.shoeDraw}`;
  if (h.type !== 'deal') return [];
  return `${h.to === 'player' ? `plats${h.box}` : h.faceDown ? 'dolt' : 'dealern'}#${h.shoeDraw}`;
});
const TOMMA: Insats[] = Array.from({ length: 7 }, () => ({ main: 0, pp: 0, tp: 0 }));

type Steg = { handelser: readonly Handelse[]; fore: Bordsvy; efter: Bordsvy; ut: Utfall };
/** En runda direkt i kärnan, med handens nummer satta som bordet sätter dem. valorer är korten i den ordning de dras. */
function karnrunda(fro: string, platser: readonly number[], valorer: readonly Valor[] = []) {
  const random = deterministicRandom(fro);
  const funding = {
    available: 1e9, reserved: { stake: Object.fromEntries(platser.map((p) => [p, 1000])), insurance: Object.fromEntries(platser.map((p) => [p, 500])) },
  };
  let state: Spellage = newGame({ random }).state;
  const kort = valorer.map((r, nr): Kort => ({ r, s: (['♠', '♦', '♥', '♣'] as const)[nr % 4]!, serial: 900 + nr }));
  if (kort.length > 0) state.shoe!.cards.splice(-kort.length, kort.length, ...kort.reverse());
  let nummer: HandNr[] = [];
  const numrera = (vy: Spelvy): Bordsvy => {
    if (!vy.round) return { ...vy, round: null };
    const hands = vy.round.hands.map((h, nr) => ({ ...h, handNr: nummer[nr]! }));
    return { ...vy, round: { ...vy.round, hands, boxes: vy.round.boxes.map((h) => ({ ...h, handNr: 1 as const })) } };
  };
  let vy = numrera(publicView(state));

  function kor(kommando: Kommando): Steg {
    const fore = vy;
    const ut = step(state, kommando, { limits: { min: 500, max: 200_000, sideMax: 200_000 } }, { random, funding });
    if (kommando.op === 'start') nummer = ut.view.round!.hands.map(() => 1);
    if (kommando.op === 'act' && kommando.action === 'split') {
      const upptagna = fore.round!.hands.filter((h) => h.box === kommando.box).map((h) => h.handNr);
      nummer.splice(kommando.handIndex + 1, 0, ([1, 2, 3, 4] as const).find((nr) => !upptagna.includes(nr))!);
    }
    state = ut.state;
    vy = numrera(ut.view);
    const action = kommando.op === 'act' ? kommando.action : undefined;
    return { handelser: presentationEvents(fore, vy, kommando.op, { action }), fore, efter: vy, ut };
  }
  return {
    get vy(): Bordsvy {
      return vy;
    },
    kor,
    ge: () => kor({ op: 'start', bets: TOMMA.map((tom, plats) => (platser.includes(plats) ? { ...tom, main: 1000 } : tom)) }),
    gor: (action: Atgard) => {
      const { roundId, turnSeq, round } = vy;
      return kor({ op: 'act', roundId: roundId!, turnSeq, handIndex: round!.active, box: round!.hands[round!.active]!.box, action });
    },
    forsakra: (takeBoxes: readonly number[]) => kor({ op: 'insurance', roundId: vy.roundId!, takeBoxes }),
  };
}

// Ordet för hela bordet ------------------------------------------------------------------------------------------

test('ordet för rundan är aldrig falskt för de flesta händerna', () => {
  const kort = (valorer: readonly Valor[]): Kort[] => valorer.map((r, nr) => ({ r, s: '♠', shoeDraw: nr + 1 }));
  const hand = (valorer: readonly Valor[], result: number, mer: Partial<Bordshand> = {}): Bordshand => ({
    box: 3, splitFrom: null, stake: 1000, pp: 0, tp: 0, cards: kort(valorer), done: true, doubled: false, insured: 0, result, sideReturn: 0,
    sideLabels: [], handNr: 1, ...mer,
  });
  const sprack = hand(['10', '6', '9'], 0, { busted: true });
  const blackjack = hand(['A', 'K'], 2500);
  const vinst = hand(['10', '9'], 2000);
  const lika = hand(['10', '8'], 1000);
  const forlust = hand(['10', '7'], 0);
  const forsakrad = hand(['10', '7'], 1500, { insured: 500 });
  const rader: [string, Valor[], Bordshand[], ReturnType<typeof settlementLine>][] = [
    ['dealern har blackjack och spelaren får tillbaka insatsen på sin egen', ['A', 'K'], [hand(['A', 'Q'], 1000)], 'push'],
    ['dealern spricker, men en spelare sprack först', ['10', '6', '9'], [sprack, vinst], 'win'],
    ['lika bredvid en hand som sprack', ['10', '8'], [sprack, lika], 'push'],
    ['en vinst och en förlust: den som förlorade får inte höra vinst', ['10', '8'], [vinst, forlust], null],
    ['dealern har blackjack och alla förlorar', ['A', 'K'], [forlust, hand(['9', '9'], 0)], 'dealerblackjack'],
    ['dealern har blackjack, två förlorar och en får tillbaka: de flesta', ['A', 'K'], [forlust, forlust, hand(['A', 'J'], 1000)], 'lose'],
    ['dealern spricker och ingen annan', ['10', '6', '9'], [vinst, vinst], 'dealerbust'],
    ['dealern spricker går före bordets blackjack', ['10', '6', '9'], [blackjack, vinst], 'dealerbust'],
    ['bordet vinner, en hand med blackjack', ['10', '8'], [blackjack, vinst], 'blackjack'],
    ['21 efter en delning är en vinst, ingen blackjack', ['10', '8'], [hand(['A', 'K'], 2000, { splitFrom: 3 })], 'win'],
    ['en ensam vinst', ['10', '8'], [vinst], 'win'],
    ['en ensam lika', ['10', '8'], [lika], 'push'],
    ['alla lika', ['10', '8'], [lika, lika], 'push'],
    ['en ensam förlust', ['10', '8'], [forlust], 'lose'],
    ['alla sprack', ['10', '6'], [sprack, sprack], 'lose'],
    ['blandat, mer än hälften vinner och blackjack räknas som vinst', ['10', '8'], [blackjack, vinst, forlust], 'blackjack'],
    ['blandat, mer än hälften förlorar', ['10', '8'], [vinst, forlust, forlust], 'lose'],
    ['blandat på tre sätt, ingen majoritet', ['10', '8'], [vinst, lika, forlust], null],
    ['den som sprack röstar inte', ['10', '8'], [sprack, sprack, vinst], 'win'],
    ['ingen hand med insats', ['10', '8'], [hand(['10', '9'], 0, { stake: 0 })], null],
    // Nya: handens result bär försäkringen, och då såg en förlorad hand ut som en vinst.
    ['försäkringen gör ingen förlust till vinst', ['A', 'K'], [forsakrad, forsakrad, hand(['A', 'J'], 1000)], 'lose'],
    ['försäkringen gör inte lika till blackjack', ['A', 'K'], [hand(['A', 'Q'], 2500, { insured: 500 })], 'push'],
  ];
  for (const [namn, dealer, hands, ord] of rader) {
    const runda: Bordsrunda = { phase: 'settled', dealer: kort(dealer), hands, boxes: [], active: -1, legalActions: [] };
    assert.equal(settlementLine(runda), ord, namn);
  }
  assert.equal(settlementLine(null), null);
});

// Ordningen ------------------------------------------------------------------------------------------------------

test('dealerns blackjack i given: kortet vänds efter hela given, inte före den', () => {
  const { handelser, efter } = karnrunda('blackjack i given', [3], ['10', '10', '9', 'A']).ge();
  assert.equal(efter.round!.phase, 'settled');
  assert.deepEqual(typer(handelser), ['deal', 'deal', 'deal', 'deal', 'peek', 'reveal', 'settle']);
  assert.deepEqual(ordning(handelser), ['plats3#2', 'dealern#3', 'plats3#4', 'dolt#5', 'vands#5']);
  const [settle] = av(handelser, 'settle');
  assert.deepEqual(settle, {
    type: 'settle', dealerTotal: 21, dealerBlackjack: true,
    hands: [{ box: 3, handIndex: 0, handNr: 1, stake: 1000, returned: 0, outcome: 'lose' }],
  });
});

test('ett kort som avslutar rundan visas först, sedan vänds det dolda, sedan kommer dealerns extrakort', () => {
  const med = karnrunda('kort', [3], ['10', '6', '6', '10', '5', '8']);
  med.ge();
  const kort = med.gor('hit').handelser;
  assert.deepEqual(ordning(kort), ['plats3#6', 'vands#5', 'dealern#7']);
  assert.equal(kort.at(-1)!.type, 'settle');
  // Stannar spelaren finns inget nytt kort till honom: då vänds det dolda först.
  const utan = karnrunda('stanna', [3], ['10', '6', '9', '10', '5']);
  utan.ge();
  assert.deepEqual(ordning(utan.gor('stand').handelser), ['vands#5', 'dealern#6']);
});

test('21 på två kort efter en delning är en vinst, aldrig blackjack', () => {
  const runda = karnrunda('delade ess', [3], ['A', '6', 'A', '10', '10', 'K', '9']);
  runda.ge();
  const { handelser, efter } = runda.gor('split');
  assert.equal(efter.round!.phase, 'settled');
  assert.ok(efter.round!.hands.every((h) => h.cards.length === 2 && h.splitFrom === 3));
  assert.deepEqual(av(handelser, 'settle')[0]!.hands.map((h) => h.outcome), ['win', 'win']);
  assert.equal(settlementLine(efter.round), 'dealerbust');
});

type Nasta = 'start' | 'insurance' | Atgard;
const spelaSteg = (runda: ReturnType<typeof karnrunda>, nasta: Nasta): Steg =>
  nasta === 'start' ? runda.ge() : nasta === 'insurance' ? runda.forsakra([]) : runda.gor(nasta);

test('300 rundor: varje draget kort visas i serverns ordning, och det dolda vänds exakt en gång', () => {
  let steg = 0, vanda = 0;
  for (let fro = 0; fro < 300; fro++) {
    const platser = [[3], [0, 6], [1, 2, 5]][fro % 3]!;
    const runda = karnrunda(`handelser-${fro}`, platser);
    let vantar: Nasta | null = 'start';
    let iRundan = 0;
    for (let varv = 0; varv < 40 && vantar; varv++) {
      const giv: boolean = vantar === 'start';
      const { handelser, fore, efter, ut } = spelaSteg(runda, vantar);
      const kort = av(handelser, 'deal');
      const drag = ut.events.flatMap((e) => ('draws' in e.payload ? (e.payload.draws as Skodrag[]) : []));
      assert.deepEqual(kort.map((k) => k.shoeDraw), drag.map((d) => d.position), `frö ${fro}: varje kort i serverns ordning`);
      const { round } = efter;
      for (const k of kort) {
        const draget = drag.find((d) => d.position === k.shoeDraw)!.card;
        if (k.faceDown) assert.deepEqual([k.shoeDraw, k.card], [round!.holeDraw, null], 'det dolda kortet nämns aldrig');
        else assert.deepEqual(k.card, { r: draget.r, s: draget.s });
      }
      const skaVandas: boolean = round!.dealer.length > 1 && (giv || fore.round!.dealer.length === 1);
      const plats = handelser.findIndex((h) => h.type === 'reveal');
      assert.equal(av(handelser, 'reveal').length, skaVandas ? 1 : 0);
      if (skaVandas) {
        assert.equal(av(handelser, 'reveal')[0]!.shoeDraw, round!.holeDraw);
        const extra = (h: Handelse): boolean => h.type === 'deal' && h.to === 'dealer' && h.shoeDraw > round!.holeDraw!;
        assert.ok(handelser.every((h, nr) => h.type !== 'deal' || (extra(h) ? nr > plats : nr < plats)), `frö ${fro}: fel plats för vändningen`);
      }
      steg++;
      iRundan += skaVandas ? 1 : 0;
      vantar = null;
      if (round!.phase === 'insurance') vantar = 'insurance';
      else if (round!.phase === 'decisions') {
        const summa = round!.hands[round!.active]!.cards.reduce((n, k) => n + (k.r === 'A' ? 11 : ['J', 'Q', 'K'].includes(k.r) ? 10 : Number(k.r)), 0);
        const far = (a: Atgard): boolean => round!.legalActions.includes(a);
        vantar = far('split') && fro % 2 ? 'split' : far('double') && summa === 11 ? 'double' : summa < 17 ? 'hit' : 'stand';
      }
    }
    assert.equal(runda.vy.round!.phase, 'settled', `frö ${fro}: rundan blev aldrig klar`);
    assert.equal(iRundan, 1, `frö ${fro}: det dolda kortet vänds en gång per runda`);
    vanda += iRundan;
  }
  assert.ok(steg > 600 && vanda === 300, `${steg} steg, ${vanda} vända`);
});

test('dealern tar tolv kort: ett kort per händelse, en vändning och resultatet sist', () => {
  // Sex ess är mjuka 16. Sexan gör dem till hårda 12, och fem ess till ger 17.
  const dealern: Valor[] = ['A', 'A', 'A', 'A', 'A', 'A', '6', 'A', 'A', 'A', 'A', 'A'];
  const runda = karnrunda('tolv kort', [3], ['10', dealern[0]!, '9', dealern[1]!, ...dealern.slice(2)]);
  const alla = [...runda.ge().handelser, ...runda.forsakra([]).handelser, ...runda.gor('stand').handelser];
  assert.equal(runda.vy.round!.dealer.length, 12);
  const tillDealern = av(alla, 'deal').filter((k) => k.to === 'dealer');
  assert.equal(tillDealern.length, 12);
  assert.deepEqual(tillDealern.map((k) => k.card?.r ?? null), dealern.map((r, nr) => (nr === 1 ? null : r)));
  const vandningar = av(alla, 'reveal');
  assert.deepEqual(vandningar.map((v) => v.card.r), ['A']);
  assert.ok(alla.indexOf(vandningar[0]!) < alla.indexOf(tillDealern[2]!), 'vänds före det första extrakortet');
  assert.equal(av(alla, 'settle').length, 1);
  assert.deepEqual(alla.at(-1), {
    type: 'settle', dealerTotal: 17, dealerBlackjack: false,
    hands: [{ box: 3, handIndex: 0, handNr: 1, stake: 1000, returned: 2000, outcome: 'win' }],
  });
});

// Handens nummer och de nya händelserna -----------------------------------------------------------------------------

test('en delning kommer före sina kort, med båda händernas nummer och insatsen som lades till', () => {
  const runda = karnrunda('delning', [3], ['8', '6', '8', '10', '2', '3']);
  runda.ge();
  const { handelser } = runda.gor('split');
  assert.deepEqual(typer(handelser), ['split', 'deal', 'deal', 'turn']);
  assert.deepEqual(handelser[0], { type: 'split', box: 3, handNr: 1, nyttHandNr: 2, insats: 1000 });
  assert.deepEqual(av(handelser, 'deal').map((k) => [k.handNr, k.handIndex, k.card!.r]), [[1, 0, '2'], [2, 1, '3']]);
  const [tur] = av(handelser, 'turn');
  assert.deepEqual([tur!.handNr, tur!.handIndex], [2, 1]);
});

test('en dubbling kommer före sitt kort, med insatsen som lades till', () => {
  const runda = karnrunda('dubbling', [3], ['5', '6', '6', '10', '10', '10']);
  runda.ge();
  const { handelser } = runda.gor('double');
  assert.deepEqual(typer(handelser), ['double', 'deal', 'reveal', 'deal', 'settle']);
  assert.deepEqual(handelser[0], { type: 'double', box: 3, handNr: 1, insats: 1000 });
  const [hand] = av(handelser, 'settle')[0]!.hands;
  assert.deepEqual([hand!.stake, hand!.returned, hand!.outcome], [2000, 4000, 'win']);
});

test('försäkring utan blackjack: erbjuden efter given, sedan svar, titt, förlorad försäkring och tur', () => {
  const runda = karnrunda('förlorad försäkring', [1, 5], ['10', '9', 'A', '8', '7', '6']);
  const giv = runda.ge().handelser;
  assert.deepEqual(typer(giv), ['deal', 'deal', 'deal', 'deal', 'deal', 'deal', 'insurance']);
  assert.deepEqual(giv.at(-1), { type: 'insurance', steg: 'erbjuden', box: null, tagen: null, insats: null, ater: null });
  assert.deepEqual(runda.forsakra([5]).handelser.slice(0, -1), [
    { type: 'insurance', steg: 'svar', box: 1, tagen: false, insats: null, ater: null },
    { type: 'insurance', steg: 'svar', box: 5, tagen: true, insats: 500, ater: null },
    { type: 'peek', dealerBlackjack: false },
    { type: 'insurance', steg: 'avgjord', box: 5, tagen: true, insats: 500, ater: 0 },
  ]);
  assert.deepEqual(av(runda.gor('stand').handelser, 'insurance'), [], 'försäkringen nämns inte igen');
});

test('försäkring med blackjack: titten, kortet, sedan försäkringen och resultatet', () => {
  const runda = karnrunda('vunnen försäkring', [1, 5], ['10', '9', 'A', '8', '7', 'K']);
  runda.ge();
  const { handelser, efter } = runda.forsakra([5]);
  assert.deepEqual(typer(handelser), ['insurance', 'insurance', 'peek', 'reveal', 'insurance', 'settle']);
  assert.deepEqual(handelser[2], { type: 'peek', dealerBlackjack: true });
  const avgjord = av(handelser, 'insurance').at(-1)!;
  assert.deepEqual(avgjord, { type: 'insurance', steg: 'avgjord', box: 5, tagen: true, insats: 500, ater: 1500 });
  assert.equal(avgjord.ater, efter.round!.hands.find((h) => h.box === 5)!.result, 'samma belopp som kärnan betalar');
});

test('titten kommer vid tio och ess, aldrig annars, och säger aldrig vilket kort', () => {
  const titt = (upp: Valor, dolt: Valor) => {
    const runda = karnrunda(`titt ${upp} ${dolt}`, [3], ['9', upp, '8', dolt]);
    const giv = runda.ge().handelser;
    if (upp !== 'A') return giv;
    assert.deepEqual(av(giv, 'peek'), [], 'före svaret på försäkringen får ingen veta något');
    return runda.forsakra([]).handelser;
  };
  for (const [upp, dolt, dealerBlackjack] of [
    ['10', 'A', true], ['K', 'A', true], ['A', 'Q', true], ['10', '7', false], ['J', '10', false], ['A', '6', false],
  ] as const) {
    const handelser = titt(upp, dolt);
    assert.deepEqual(av(handelser, 'peek'), [{ type: 'peek', dealerBlackjack }], `${upp} ${dolt}`);
    const plats = typer(handelser).indexOf('peek');
    assert.ok(typer(handelser).lastIndexOf('deal') < plats, 'titten kommer efter given');
    assert.equal(handelser[plats + 1]!.type, dealerBlackjack ? 'reveal' : 'turn');
  }
  for (const upp of ['9', '2'] as const) assert.deepEqual(av(titt(upp, 'A'), 'peek'), []);
});

// Genom koordinatorn ---------------------------------------------------------------------------------------------

const innehallet = (rad: Utkorgsrad): Utkorgsinnehall => rad.payload as Utkorgsinnehall;
const senaste = (bord: Provbord): Utkorgsrad => bord.kontroll.outbox().at(-1)!;
async function startadRunda(valorer: readonly Valor[], plats = 3, val: Parameters<typeof nyttBord>[0] = {}): Promise<Provbord> {
  const bord = nyttBord(val);
  await bord.anslut(SPELARE.ett, [plats]);
  await bord.satsa(SPELARE.ett, plats, 1000);
  bord.laggSko(valorer);
  await bord.klar(SPELARE.ett);
  return bord;
}
/** En mottagare som minns presentationerna den tog emot. */
function mottagare() {
  const grind = skapaVisningsgrind();
  const rader: Utkorgsrad[] = [];
  const sedda: (Presentation | null)[] = [];
  const ta = async (rad: Utkorgsrad): Promise<'applied' | 'stale'> => {
    const svar = grind.ta(rad);
    if (svar === 'ny') {
      rader.push(rad);
      sedda.push(oversattPresentation(rad));
    }
    return svar === 'gammal' ? 'stale' : 'applied';
  };
  return { rader, sedda, ta };
}

test('handens nummer är detsamma genom två delningar, också när platsen i listan flyttas', async () => {
  // Den första delningen ger 8 8 och 8 2. Den andra handen stannar, och den första delas igen: listan blir 1, 3, 2.
  const bord = await startadRunda(['8', '6', '8', '10', '8', '2', '3', '4', '10']);
  for (const val of ['split', 'stand', 'split', 'stand', 'stand'] as const) await bord.gor(SPELARE.ett, val);
  const handelser = bord.kontroll.outbox().flatMap((rad) => oversattPresentation(rad)!.events);
  assert.deepEqual(av(handelser, 'split').map((s) => [s.box, s.handNr, s.nyttHandNr, s.insats]), [[3, 1, 2, 1000], [3, 1, 3, 1000]]);
  assert.deepEqual(av(handelser, 'deal').filter((k) => k.to === 'player').map((k) => [k.handNr, k.card!.r]),
    [[1, '8'], [1, '8'], [1, '8'], [2, '2'], [1, '3'], [3, '4']]);
  assert.deepEqual(av(handelser, 'turn').map((t) => t.handNr), [1, 2, 1, 3, 1]);
  assert.deepEqual(av(handelser, 'settle')[0]!.hands.map((h) => [h.handIndex, h.handNr]), [[0, 1], [1, 3], [2, 2]]);
  const { round } = await bord.lage();
  assert.deepEqual(round!.hands.map((h) => [h.handNr, h.cards.map((k) => k.r).join(' ')]), [[1, '8 3'], [3, '8 4'], [2, '8 2']]);
  assert.ok(round!.boxes.every((h) => h.handNr === 1));
});

test('utkorgens rader bär bara öppna vyer, och avräkningen och nästa fönster har var sin rad', async () => {
  const bord = await startadRunda(['10', '6', '9', '10', '5']);
  const giv = senaste(bord), { presentation } = innehallet(giv);
  assert.equal(presentation.before!.round, null);
  assert.equal(presentation.after!.round!.dealer.length, 1, 'det dolda kortet står inte i vyn');
  // Det dolda kortet är det fjärde som lades, med nummer 903.
  const text = JSON.stringify(giv);
  for (const ord of ['"serial":903', 'nonce', 'samples', 'holeCard', 'proof', '"cards":[{"r":"10","s":"♣"']) assert.ok(!text.includes(ord), ord);
  assert.deepEqual(typer(oversattPresentation(giv)!.events), ['deal', 'deal', 'deal', 'deal', 'turn']);
  const { plan, actionDeadline } = await bord.lage();
  assert.equal(actionDeadline, plan!.endAt + 15_000, 'betänketiden är versionens');

  await bord.gor(SPELARE.ett, 'stand');
  const spelad = await bord.lage();
  bord.tidigast(spelad.plan!.endAt);
  await bord.tomKlockan();
  const avraknad = await bord.lage();
  assert.equal(avraknad.phase, 'settled');
  assert.deepEqual(avraknad.plan, spelad.plan, 'avräkningens rad ändrar ingen plan');
  const collect = senaste(bord);
  assert.deepEqual([innehallet(collect).presentation.kind, collect.talkId], ['collect', `${spelad.roundId}:collect`]);
  assert.equal(innehallet(collect).presentation.after!.round, null);
  assert.deepEqual(oversattPresentation(collect)!.events, []);

  await bord.nasta(SPELARE.ett);
  const fonster = senaste(bord), { windowId } = await bord.lage();
  assert.deepEqual([innehallet(fonster).presentation.kind, fonster.talkId], ['window', `${windowId}:window`]);
  assert.deepEqual(oversattPresentation(fonster)!.events, [{ type: 'idle' }]);
  const versioner = bord.kontroll.outbox().map((rad) => rad.ver);
  assert.deepEqual(versioner, versioner.map((_, nr) => nr + 1));
});

test('utan mottagare ligger raderna kvar, och en rad som sänds om visas inte två gånger', async () => {
  const bord = await startadRunda(['10', '6', '9', '10', '5']);
  const vantar = await bord.lager.outbox.pending();
  assert.ok(vantar.length > 0);
  const { rader, sedda, ta } = mottagare();
  assert.deepEqual(await bord.koordinator.deliverOutbox(ta), { delivered: vantar.length, superseded: 0, failed: 0 });
  assert.deepEqual(await bord.lager.outbox.pending(), []);
  assert.equal(await ta(rader.at(-1)!), 'applied');
  assert.equal(sedda.length, vantar.length);
  // En rad utan bordets presentation ger inget att visa. Ett okänt slag är ett fel och får inte se mottaget ut.
  const rad = rader.at(-1)!;
  for (const payload of [null, {}, { events: [] }, { presentation: { contract: 'annat/1' } }]) assert.equal(oversattPresentation({ ...rad, payload }), null);
  const okand = { ...innehallet(rad), presentation: { ...innehallet(rad).presentation, kind: 'annat' } };
  assert.throws(() => oversattPresentation({ ...rad, payload: okand }), /Okänt slag/);
});

test('samma rad ger alltid samma presentation, med radens bord, version och tider', async () => {
  const bord = await startadRunda(['10', '6', '9', '10', '5']);
  const rad = senaste(bord), fore = structuredClone(rad);
  const en = oversattPresentation(rad)!;
  assert.deepEqual(oversattPresentation(structuredClone(rad)), en);
  assert.deepEqual(rad, fore, 'översättningen ändrar inte raden');
  const { plan, windowId, configVersion, presentationVer } = await bord.lage();
  assert.deepEqual({ ...en, events: [] }, {
    roomId: BORD, ver: presentationVer, kind: 'plan', windowId, configVersion, startAt: plan!.startAt, endAt: plan!.endAt, events: [],
  });
  await bord.gor(SPELARE.ett, 'stand');
  assert.notDeepEqual(oversattPresentation(senaste(bord)), en);
});

test('en återanslutning visar aldrig en äldre presentation över ett nyare läge', async () => {
  const bord = nyttBord();
  const { sedda, ta } = mottagare();
  const nu = (): Presentation | null => sedda.at(-1) ?? null;
  await bord.anslut(SPELARE.ett, [3]);
  assert.deepEqual(reconnectPresentation(await bord.lage(), nu()), { apply: false, reason: 'none' });
  await bord.satsa(SPELARE.ett, 3, 1000);
  bord.laggSko(['10', '6', '9', '10', '5']);
  await bord.klar(SPELARE.ett);
  await bord.koordinator.deliverOutbox(ta);
  const tidigt = await bord.lage();
  const svar = reconnectPresentation(tidigt, nu());
  assert.ok(svar.apply);
  assert.deepEqual([svar.presentation.ver, svar.presentation.endAt], [tidigt.presentationVer, tidigt.plan!.endAt]);
  assert.deepEqual(reconnectPresentation(tidigt, nu(), { appliedVer: tidigt.presentationVer }), { apply: false, reason: 'already_applied' });
  // Ett nyare steg är sparat, men mottagaren har inte fått raden.
  await bord.gor(SPELARE.ett, 'stand');
  const senare = await bord.lage();
  assert.ok(senare.presentationVer > tidigt.presentationVer);
  assert.deepEqual(reconnectPresentation(senare, nu()), { apply: false, reason: 'stale_presentation' });
  await bord.koordinator.deliverOutbox(ta);
  assert.deepEqual(reconnectPresentation(tidigt, nu()), { apply: false, reason: 'stale_snapshot' });
  assert.equal(reconnectPresentation(senare, nu()).apply, true);
  assert.throws(() => reconnectPresentation({ ...senare, roomId: 'ett annat' }, nu()), /annat bord/);
  assert.equal(reconnectPresentation({ ...senare, presentationVer: undefined as never }, nu()).apply, false);
});

// Det som inte får synas i förväg ------------------------------------------------------------------------------------

/** Spelar en runda med en enkel plan, och kallar efterSteg efter varje kommando och varje klockhändelse. */
async function spelaRunda(bord: Provbord, spelare: readonly string[], efterSteg: (svar: unknown) => Promise<void>): Promise<void> {
  for (const [nr, vem] of spelare.entries()) await efterSteg(await bord.satsa(vem, nr * 3, 1000));
  for (const vem of spelare) await efterSteg(await bord.klar(vem));
  for (let varv = 0; varv < 60; varv++) {
    const lage = await bord.lage();
    if (lage.phase === 'settled') {
      await efterSteg(await bord.nasta(spelare[0]!));
      return;
    }
    const { phase, active, hands, legalActions } = lage.round!;
    if (phase === 'insurance') {
      for (const [nr, vem] of spelare.entries()) if ((await bord.lage(vem)).me.insuranceDue) await efterSteg(await bord.forsakra(vem, nr === 0));
    } else if (phase === 'decisions') {
      const kort = hands[active]!.cards;
      const drag = legalActions.includes('split') ? 'split' : kort.length === 2 && kort.every((k) => Number(k.r) < 7) ? 'double' : kort.length < 3 ? 'hit' : 'stand';
      await efterSteg(await bord.gor(lage.owners[hands[active]!.box]!, drag));
    } else {
      bord.tidigast(lage.plan!.endAt);
      await efterSteg(await bord.tomKlockan());
    }
  }
  throw new Error('Rundan blev aldrig klar.');
}

/** Alla objekt inne i värdet. */
function* objekten(varde: unknown): Generator<Record<string, unknown>> {
  if (typeof varde !== 'object' || varde === null) return;
  if (!Array.isArray(varde)) yield varde as Record<string, unknown>;
  for (const del of Object.values(varde)) yield* objekten(del);
}

test('300 rundor: det dolda kortet och skons kommande kort finns varken i utkorgen, läget eller svaret', async () => {
  let provade = 0, rader = 0, medDolt = 0;
  // Trettio bord med tio rundor var, så att varje bord byter runda och skon sjunker.
  for (let nr = 0; nr < 30; nr++) {
    const bord = nyttBord({ random: deterministicRandom(`hemligt-${nr}`) });
    const spelare = nr % 2 ? [SPELARE.ett] : [SPELARE.ett, SPELARE.tva];
    for (const [plats, vem] of spelare.entries()) await bord.anslut(vem, [plats * 3]);
    const granska = async (svar: unknown): Promise<void> => {
      const { game } = (await bord.lager.read.room(BORD))!.tillstand as Bordstillstand;
      const dolt = game.round && !game.paid && game.round.phase !== 'settled' ? game.round.holeCard : undefined;
      const hemliga = new Set([...game.shoe!.cards, ...(dolt ? [dolt] : [])].map((k) => k.serial));
      const hemligtDrag = dolt?.shoeDraw;
      // Bara de nya raderna: varje rad kvitteras när den är läst.
      const nya = await bord.lager.outbox.pending();
      for (const rad of nya) await bord.lager.outbox.ack(rad, 'delivered');
      rader += nya.length;
      const synligt = [...nya, ...nya.map(oversattPresentation), svar, ...(await Promise.all(spelare.map((vem) => bord.lage(vem))))];
      for (const post of synligt) for (const del of objekten(post)) {
        for (const falt of ['holeCard', 'nonce', 'samples', 'proof', 'rng']) assert.ok(!(falt in del), `bord ${nr}: ${falt}`);
        if ('serial' in del) assert.ok(!hemliga.has(del.serial as number), `bord ${nr}: kort ${String(del.serial)} syns i förväg`);
        // Ett kort utan nummer: presentationens händelse eller en dragning ur kärnan.
        const drag = del.shoeDraw ?? del.position;
        if (drag !== undefined && drag === hemligtDrag) {
          assert.ok(del.card === null || del.card === 'hidden until settlement', `bord ${nr}: det dolda kortet syns`);
        }
        if (typeof drag === 'number') assert.ok(drag <= game.shoe!.dealt, `bord ${nr}: ett kort som inte är draget`);
      }
      provade += synligt.length;
      if (dolt) medDolt++;
    };
    for (let runda = 0; runda < 10; runda++) await spelaRunda(bord, spelare, granska);
  }
  assert.ok(provade > 5000 && rader > 1000 && medDolt > 500, `${provade} prövade, ${rader} rader, ${medDolt} med ett dolt kort`);
});

test('inget resultat finns i en händelse förrän rundans sista kort är draget, och då är det resultatet som betalas', async () => {
  const bord = nyttBord({ random: deterministicRandom('resultatet') });
  const spelare = [SPELARE.ett, SPELARE.tva];
  for (const [plats, vem] of spelare.entries()) await bord.anslut(vem, [plats * 3]);
  const vantade = new Map<string, number>();
  let lasta = 0, avgjorda = 0;
  for (let runda = 0; runda < 20; runda++) {
    await spelaRunda(bord, spelare, async () => {
      const { round, owners, roundId } = await bord.lage();
      for (const rad of bord.kontroll.outbox().slice(lasta)) {
        lasta++;
        const [settle, ...fler] = av(oversattPresentation(rad)!.events, 'settle');
        if (round && round.phase !== 'settled') assert.equal(settle, undefined, 'rundan är inte avgjord');
        if (!settle) continue;
        assert.deepEqual(fler, []);
        assert.equal(round!.phase, 'settled');
        avgjorda++;
        assert.deepEqual(settle.hands.map((h) => h.returned), round!.hands.map((h) => h.result));
        for (const vem of spelare) {
          const egna = round!.hands.filter((h) => owners[h.box] === vem);
          vantade.set(`${roundId} ${vem}`, egna.reduce((n, h) => n + h.result! + h.sideReturn, 0));
        }
      }
    });
  }
  const betalda = bord.kontroll.settlements().map((a) => [`${a.rundaId} ${a.spelarId}`, a.ater] as const);
  assert.equal(avgjorda, 20);
  assert.deepEqual(Object.fromEntries(betalda), Object.fromEntries(vantade));
});

test('ingen utbetalning och inget resultat för spelaren innan round.settle är sparad', async () => {
  const bord = await startadRunda(['10', '6', '9', '10', '5']);
  await bord.gor(SPELARE.ett, 'stand');
  const obetalt = async (): Promise<void> => {
    const lage = await bord.lage();
    assert.equal(lage.phase, 'round');
    assert.equal(lage.me.lastSettlement, null);
    assert.equal(lage.me.available, 99_000);
    assert.equal(bord.kontroll.balance(SPELARE.ett), 99_000);
    assert.deepEqual(bord.kontroll.ledger().map((rad) => rad.slag), ['stake']);
    assert.deepEqual(bord.kontroll.settlements(), []);
    assert.equal(bord.kontroll.rundor()[0]!.avgjord, null);
  };
  await obetalt();
  const { plan, roundId } = await bord.lage();
  bord.tidigast(plan!.endAt - 1);
  assert.deepEqual(await bord.tomKlockan(), []);
  await obetalt();
  // Ett fel i avräkningen: inget sparas, och inget visas.
  bord.tidigast(plan!.endAt);
  const rader = bord.kontroll.outbox().length;
  bord.kontroll.failOnce('outbox.put');
  await assert.rejects(bord.tomKlockan(), /Provets fel/);
  await obetalt();
  assert.equal(bord.kontroll.outbox().length, rader);

  await bord.tomKlockan();
  const klar = await bord.lage();
  assert.deepEqual([klar.phase, klar.me.available], ['settled', 99_000], 'dealern fick 21 mot 19');
  assert.deepEqual(klar.me.lastSettlement && [klar.me.lastSettlement.roundId, klar.me.lastSettlement.insats, klar.me.lastSettlement.ater], [roundId, 1000, 0]);
  assert.equal(bord.kontroll.settlements().length, 1);
});
