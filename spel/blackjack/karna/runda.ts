// Handens och rundans regler. Blandningen ligger i regler.ts, och rundan får sina kort ur den källa som skickas in.
//
// Åtta lekar med skärkort. Dealern stannar på alla 17, tar ett dolt kort och tittar efter blackjack.
// Blackjack 3:2, försäkring 2:1, dubbla på två valfria kort, dela till fyra händer (delade ess får ett kort var),
// dubbla efter delning, inget uppgivande och högst sju platser.
// Sidoinsatserna avgörs vid given. Perfect Pairs: samma färg och valör 25:1, samma kulör 12:1, blandat 6:1.
// 21+3: triss i färg 100:1, färgstege 40:1, triss 30:1, stege 10:1, färg 5:1.
import type { Atgard, Farg, Fas, Hand, Insats, Kort, Valor } from '../kontrakt/lage.ts';

export const RANKS: readonly Valor[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUITS: readonly Farg[] = ['♠', '♥', '♦', '♣'];

export function handValue(cards: readonly Kort[]): { total: number; soft: boolean } {
  let total = 0, aces = 0;
  for (const c of cards) {
    if (c.r === 'A') { aces++; total += 11; }
    else total += ['J', 'Q', 'K', '10'].includes(c.r) ? 10 : Number(c.r);
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  const soft = aces > 0;
  return { total, soft };
}
const isBJ = (cards: readonly Kort[]): boolean => cards.length === 2 && handValue(cards).total === 21;
// Blackjack betalar 3:2. En hand som kommer ur en delning och får 21 på två kort är en vanlig 21 och betalar 1:1.
const isNatural = (hand: Hand): boolean => hand.splitFrom === null && isBJ(hand.cards);
const MAX_HANDS_PER_BOX = 4; // tre delningar
const tenVal = (c: Kort): boolean => ['10', 'J', 'Q', 'K'].includes(c.r);
const isRed = (c: Kort): boolean => c.s === '♥' || c.s === '♦';
const rankOrd = (c: Kort): number => RANKS.indexOf(c.r) + 1; // A = 1, 2 till 10, J = 11, Q = 12, K = 13

type Traff = { name: string; pays: number };

// Perfect Pairs: spelarens två första kort.
function perfectPairsHit(c1: Kort, c2: Kort): Traff | null {
  if (c1.r !== c2.r) return null;
  if (c1.s === c2.s) return { name: 'Perfect Pair', pays: 25 };
  if (isRed(c1) === isRed(c2)) return { name: 'Colored Pair', pays: 12 };
  return { name: 'Mixed Pair', pays: 6 };
}

// 21+3: spelarens två första kort och dealerns öppna kort.
// Esset är lågt eller högt i en stege: A-2-3 och Q-K-A gäller, K-A-2 gäller inte.
function isStraight3(cards: readonly Kort[]): boolean {
  const v = cards.map(rankOrd).sort((a, b) => a - b) as [number, number, number];
  if (v[0] === v[1] || v[1] === v[2]) return false; // kräver tre olika valörer
  if (v[0] + 1 === v[1] && v[1] + 1 === v[2]) return true; // lågt ess eller inget ess
  return v[0] === 1 && v[1] === 12 && v[2] === 13; // högt ess: Q-K-A
}
function twentyOnePlusThreeHit(cards: readonly [Kort, Kort, Kort]): Traff | null {
  const suited = cards.every(c => c.s === cards[0].s);
  if (cards.every(c => c.r === cards[0].r))
    return suited ? { name: 'Suited Three of a Kind', pays: 100 } : { name: 'Three of a Kind', pays: 30 };
  const straight = isStraight3(cards);
  if (straight && suited) return { name: 'Straight Flush', pays: 40 };
  if (straight) return { name: 'Straight', pays: 10 };
  if (suited) return { name: 'Flush', pays: 5 };
  return null;
}

export type Kortkalla = { draw(): Kort };

export class Round {
  // declare: fälten är bara typer. Utan ordet skapar Node dem som egna nycklar, och då ändras det sparade läget.
  declare shoe?: Kortkalla | Kort[];
  declare boxes: Hand[];
  declare hands: Hand[];
  declare dealer: Kort[];
  declare phase: Fas;
  declare active: number;
  declare events: ({ e: string } & Record<string, unknown>)[];
  declare holeCard?: Kort;

  // boxes: insatser, till exempel [25] eller [25, 0, 100] (0 = tom plats), eller objekt { main, pp, tp }.
  // En plats är med när main > 0. pp och tp utan main räknas inte.
  //
  // boxes[i] är platsen och samtidigt platsens första hand. hands (samma som live()) är alla spelbara händer
  // i ordning: en per plats från början, och fler när en plats delas. Varje hand bär box (platsens nummer)
  // och splitFrom (null tills handen har varit med i en delning, sedan platsens nummer).
  constructor(boxes: readonly (number | Partial<Insats>)[], shoe: Kortkalla | Kort[]) {
    this.shoe = shoe;
    this.boxes = boxes.map((box, i) => {
      const o: Partial<Insats> = typeof box === 'object' && box !== null ? box : { main: box };
      return {
        box: i, splitFrom: null,
        stake: o.main || 0, pp: o.pp || 0, tp: o.tp || 0,
        cards: [], done: false, doubled: false, insured: 0, result: null,
        sideReturn: 0, sideLabels: [],
      };
    });
    this.hands = this.boxes.filter(b => b.stake > 0);
    this.dealer = [];
    this.phase = 'dealing';
    this.active = -1;
    this.events = [];
  }
  private emit(e: string, data?: Record<string, unknown>): void { this.events.push({ e, ...data }); }
  private draw(): Kort {
    const shoe = this.shoe!;
    const card = 'draw' in shoe ? shoe.draw() : shoe.pop();
    if (!card) throw new Error('Shoe exhausted');
    return card;
  }

  deal(): void {
    // Från höger till vänster: platsen längst till höger får kort först.
    const order = [...this.live()].reverse();
    for (const b of order) b.cards.push(this.draw());
    this.dealer.push(this.draw()); // öppet kort
    for (const b of order) b.cards.push(this.draw());
    this.holeCard = this.draw(); // dolt kort: draget men inte visat
    this.settleSideBets();
    this.emit('round.dealt');
    const up = this.dealer[0]!;
    if (up.r === 'A') { this.phase = 'insurance'; this.emit('insurance.offered'); return; }
    this.afterInsurance();
  }

  // Alla spelbara händer från vänster till höger. En delad hand ligger bredvid den hand den kom från.
  // Numren flyttas när en plats delas, så läs listan på nytt efter act().
  live(): Hand[] { return this.hands; }

  // Sidoinsatserna avgörs direkt vid given. "pays N:1" ger tillbaka insatsen * (N + 1), förlust ger 0.
  private settleSideBets(): void {
    const up = this.dealer[0]!;
    for (const b of this.live()) {
      const [c1, c2] = b.cards as [Kort, Kort];
      b.sideResults = {};
      if (b.pp > 0) {
        b.sideResults.pp = { stake: b.pp, returned: 0, profit: -b.pp, label: 'Perfect Pairs lost', draws: b.cards.slice(0, 2).map(c => c.shoeDraw) };
        const hit = perfectPairsHit(c1, c2);
        if (hit) {
          const returned = b.pp * (hit.pays + 1);
          b.sideResults.pp = { stake: b.pp, returned, profit: returned - b.pp, label: hit.name, draws: b.cards.slice(0, 2).map(c => c.shoeDraw) };
          b.sideReturn += returned;
          b.sideLabels.push(`${hit.name} ${hit.pays}:1`);
        }
      }
      if (b.tp > 0) {
        b.sideResults.tp = { stake: b.tp, returned: 0, profit: -b.tp, label: '21+3 lost', draws: [...b.cards.slice(0, 2), up].map(c => c.shoeDraw) };
        const hit = twentyOnePlusThreeHit([c1, c2, up]);
        if (hit) {
          const returned = b.tp * (hit.pays + 1);
          b.sideResults.tp = { stake: b.tp, returned, profit: returned - b.tp, label: hit.name, draws: [...b.cards.slice(0, 2), up].map(c => c.shoeDraw) };
          b.sideReturn += returned;
          b.sideLabels.push(`${hit.name} ${hit.pays}:1`);
        }
      }
    }
  }

  /** insuranceTaken har samma ordning som live(). */
  resolveInsurance(insuranceTaken: readonly boolean[] = []): void {
    this.live().forEach((b, i) => {
      if (insuranceTaken[i]) b.insured = b.stake / 2;
    });
    this.afterInsurance();
  }

  private afterInsurance(): void {
    const up = this.dealer[0]!;
    if (up.r === 'A' || tenVal(up)) {
      this.emit('dealer.peek');
      if (isBJ([up, this.holeCard!])) {
        this.dealer.push(this.holeCard!);
        this.emit('dealer.blackjack');
        this.settle();
        return;
      }
    }
    this.phase = 'decisions';
    this.advance();
  }

  private advance(): void {
    const hands = this.live();
    this.active = hands.findLastIndex(b => !b.done);
    if (this.active === -1) { this.dealerPlay(); return; }
    const b = hands[this.active]!;
    if (handValue(b.cards).total >= 21) { b.done = true; this.advance(); return; }
    this.emit('hand.thinking', { box: this.active });
  }

  // Samma valör, eller två kort värda tio. Bara på de två första korten, och bara när platsen har färre än fyra händer.
  // Delade ess är klara i samma stund som de får sitt kort och kommer aldrig hit.
  canSplit(b: Hand): boolean {
    if (b.cards.length !== 2) return false;
    if (this.hands.filter(h => h.box === b.box).length >= MAX_HANDS_PER_BOX) return false;
    const [c1, c2] = b.cards as [Kort, Kort];
    return c1.r === c2.r || (tenVal(c1) && tenVal(c2));
  }

  legal(): Atgard[] {
    const b = this.live()[this.active];
    if (!b) return [];
    const acts: Atgard[] = ['hit', 'stand'];
    if (b.cards.length === 2 && !b.doubled) acts.push('double');
    if (this.canSplit(b)) acts.push('split');
    return acts;
  }

  act(action: Atgard): void {
    const b = this.live()[this.active];
    if (!b || !this.legal().includes(action)) throw new Error(`illegal action ${action}`);
    if (action === 'hit') {
      b.cards.push(this.draw());
      this.emit('card.dealt', { box: this.active, card: b.cards.at(-1) });
      const tot = handValue(b.cards).total;
      if (tot >= 21) b.done = true;
      if (tot > 21) b.busted = true;
    } else if (action === 'double') {
      b.doubled = true; b.stake *= 2;
      b.cards.push(this.draw());
      this.emit('card.dealt', { box: this.active, card: b.cards.at(-1) });
      b.done = true;
      if (handValue(b.cards).total > 21) b.busted = true;
    } else if (action === 'split') {
      this.split(b);
      return;
    } else b.done = true;
    if (b.done) this.advance();
  }

  // Det andra kortet flyttar till en ny hand som kostar en lika stor insats och ligger direkt till höger om sin
  // förälder. En plats händer ligger alltså ihop och spelas fortfarande från höger till vänster. Sidoinsats och
  // försäkring hör till platsen och stannar på föräldern. De kopieras aldrig.
  private split(b: Hand): void {
    const i = this.active;
    const aces = b.cards[0]!.r === 'A';
    const moved = b.cards.pop()!;
    const nh: Hand = {
      box: b.box, splitFrom: b.box,
      stake: b.stake, pp: 0, tp: 0,
      cards: [moved], done: false, doubled: false, insured: 0, result: null,
      sideReturn: 0, sideLabels: [],
    };
    b.splitFrom = b.box;
    this.hands.splice(i + 1, 0, nh);
    this.emit('hand.split', { box: this.active, seat: b.box, stake: nh.stake });
    b.cards.push(this.draw());
    this.emit('card.dealt', { box: i, card: b.cards.at(-1) });
    nh.cards.push(this.draw());
    this.emit('card.dealt', { box: i + 1, card: nh.cards.at(-1) });
    if (aces) { b.done = true; nh.done = true; } // ett kort var, sedan inget mer
    this.advance();
  }

  private dealerPlay(): void {
    this.phase = 'dealer';
    this.dealer.push(this.holeCard!);
    this.emit('dealer.reveal');
    // Sant när dealerns kort fortfarande kan avgöra någon hand.
    const anyLive = this.live().some(b => !b.busted && handValue(b.cards).total <= 21 && !isNatural(b));
    if (anyLive) {
      // Dealern stannar på alla 17, också mjuka.
      while (handValue(this.dealer).total < 17) {
        this.dealer.push(this.draw());
        this.emit('dealer.draw', { card: this.dealer.at(-1) });
      }
    }
    this.settle();
  }

  private settle(): void {
    this.phase = 'settled';
    const d = handValue(this.dealer).total;
    const dealerBJ = isBJ(this.dealer);
    for (const b of this.live()) {
      const p = handValue(b.cards).total;
      let payout = 0; // allt som går tillbaka till spelaren, med insatsen inräknad vid vinst och lika
      if (b.insured) payout += dealerBJ ? b.insured * 3 : 0;
      // En tjock hand får aldrig tillbaka huvudinsatsen, inte heller när dealern också blir tjock.
      if (p > 21 || b.busted) {
        b.busted = true;
      } else if (isNatural(b)) {
        payout += dealerBJ ? b.stake : b.stake * 2.5;
      } else if (dealerBJ) {
        payout += 0;
      } else if (d > 21 || p > d) {
        payout += b.stake * 2;
      } else if (p === d) {
        payout += b.stake;
      }
      b.result = payout;
    }
    this.emit('round.settled');
  }
}
