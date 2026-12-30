// Delade händer direkt mot Round: rundor med lagd sko och ett svep av slumpade rundor.
import { createRng } from '@scout/grund-slump/generator';
import { RANKS, Round, SUITS } from '../karna/runda.ts';
import { roundCardReserve } from '../karna/sko.ts';
import { handsumma } from '../kontrakt/hand.ts';
import type { Hand, Insats, Kort } from '../kontrakt/lage.ts';
import { kort, korttext, styrning } from './facit.ts';

/**
 * En runda vars sko ger exakt `ordning` och sedan femmor. Given tar ett kort till varje plats från höger
 * till vänster, dealerns öppna kort, ett kort till per plats och sist dealerns dolda kort.
 */
export function lagdRunda(insatser: readonly (number | Partial<Insats>)[], ordning: string): Round {
  const fyllning = Array.from({ length: 80 }, () => kort('5♣'));
  return new Round(insatser, [...fyllning, ...ordning.split(' ').map(kort).reverse()]);
}

const TIOTAL = ['10', 'J', 'Q', 'K'];
const arTio = (k: Kort | undefined): boolean => k !== undefined && TIOTAL.includes(k.r);
const INSATSER = [1, 2, 5, 10, 25, 100] as const;

/** Slumpade rundor med fria val. `rader` har facits sju rader, `brott` de första fem regelbrotten. */
export function korDelningar(fro: number, rundor: number): { rader: string[]; brott: string[] } {
  const styr = styrning(fro);
  const insats = (): number => INSATSER[styr.heltal(INSATSER.length)] ?? 0;
  const generator = createRng({ mode: 'seeded', seed: `split-rules:${fro}`, allowDeterministic: true });
  const lek: Kort[] = [];
  for (let d = 0; d < 8; d++) for (const s of SUITS) for (const r of RANKS) lek.push({ r, s });

  let sko: Kort[] = [];
  const skoFor = (platser: number): Kort[] => {
    if (sko.length < roundCardReserve(platser)) sko = generator.shuffle(lek).map((k) => ({ ...k }));
    return sko;
  };
  const slumpadeInsatser = (): (number | Insats)[] => {
    const antal = 1 + styr.heltal(4);
    const ut: (number | Insats)[] = [];
    for (let i = 0; i < antal; i++) {
      const main = styr.andel() < 0.15 ? 0 : insats();
      ut.push(styr.andel() < 0.3 ? main : { main, pp: styr.andel() < 0.5 ? 0 : insats(), tp: styr.andel() < 0.5 ? 0 : insats() });
    }
    if (ut.every((x) => (typeof x === 'number' ? x : x.main) === 0)) ut[0] = insats();
    return ut;
  };

  const antal = {
    rundor: 0, hander: 0, delningar: 0, omdelningar: 0, essdelningar: 0, tak: 0,
    dubblingar: 0, delade21: 0, flestPaPlats: 0, dealerBJ: 0,
  };
  const brott: string[] = [];

  for (let n = 0; n < rundor; n++) {
    const fel = (text: string, mer: object = {}): void => {
      if (brott.length < 5) brott.push(`runda ${n}: ${text} ${JSON.stringify(mer)}`);
    };
    const insatser = slumpadeInsatser();
    const r = new Round(insatser, skoFor(insatser.length));
    const pa = (plats: number): Hand[] => r.live().filter((h) => h.box === plats);
    r.deal();

    let dragetInsats = r.live().reduce((summa, h) => summa + h.stake, 0);
    let dragetForsakring = 0;
    if (r.phase === 'insurance') {
      const val = r.live().map(() => styr.andel() < 0.5);
      dragetForsakring = r.live().reduce((summa, h, i) => summa + (val[i] ? h.stake / 2 : 0), 0);
      r.resolveInsurance(val);
    }

    const essplatser = new Set<number>();
    let varv = 0;
    while (r.phase === 'decisions' && varv++ < 100) {
      const lov = r.legal();
      const i = r.active;
      const h = r.live()[i];
      const val = lov[styr.heltal(lov.length)];
      if (!h || !val) {
        fel('inget lagligt drag under spelarens tur');
        break;
      }
      const [k1, k2] = h.cards;
      const par = h.cards.length === 2 && (k1?.r === k2?.r || (arTio(k1) && arTio(k2)));
      if (!par && lov.includes('split')) fel('delning erbjuds utan par', { kort: h.cards.map(korttext) });
      if (par && !lov.includes('split')) {
        const hander = pa(h.box).length;
        if (hander === 4) antal.tak++;
        else fel(`delning nekas på ett par med ${hander} händer på platsen`, { kort: h.cards.map(korttext) });
      }
      if (lov.includes('double') && h.cards.length !== 2) fel('dubbling erbjuds på fler än två kort', { kort: h.cards.map(korttext) });

      const delarEss = val === 'split' && k1?.r === 'A';
      if (val === 'split') {
        dragetInsats += h.stake;
        antal.delningar++;
        if (h.splitFrom !== null) antal.omdelningar++;
      }
      if (val === 'double') {
        dragetInsats += h.stake;
        antal.dubblingar++;
      }
      r.act(val);
      if (val !== 'split') continue;

      const p = r.live()[i];
      const q = r.live()[i + 1];
      if (p !== h || !q || q.box !== h.box || q.splitFrom !== h.box || p.splitFrom !== h.box) {
        fel('den nya handen ligger inte intill sin förälder');
        continue;
      }
      if (q.stake !== p.stake) fel('den nya handen har en annan insats', { p: p.stake, q: q.stake });
      if (delarEss) {
        antal.essdelningar++;
        essplatser.add(h.box);
        if (!(p.done && q.done && p.cards.length === 2 && q.cards.length === 2)) {
          fel('delade ess stannade inte på ett kort var', { p: p.cards.map(korttext), q: q.cards.map(korttext) });
        }
      }
    }
    if (r.phase !== 'settled') {
      fel(`rundan fastnade i ${r.phase}`);
      continue;
    }

    const d = handsumma(r.dealer).total;
    const dealerBJ = r.dealer.length === 2 && d === 21;
    if (dealerBJ) antal.dealerBJ++;
    let insattTotalt = 0;
    let forsakratTotalt = 0;
    let kanFaBetalt = false;
    const perPlats = new Map<number, number[]>();
    r.live().forEach((h, i) => {
      antal.hander++;
      insattTotalt += h.stake;
      forsakratTotalt += h.insured;
      perPlats.set(h.box, [...(perPlats.get(h.box) ?? []), i]);
      const plats = r.boxes[h.box];
      if (!plats || !(plats.stake > 0)) fel('en hand pekar på en tom plats', { plats: h.box });
      if (h !== plats) {
        if (h.pp || h.tp || h.sideReturn || h.sideLabels.length || h.insured) fel('en delad hand bär platsens sidopengar', h);
        if (h.splitFrom === null) fel('en delad hand saknar splitFrom');
      }
      const p = handsumma(h.cards).total;
      const naturlig = h.splitFrom === null && h.cards.length === 2 && p === 21;
      if (p <= 21 && !naturlig) kanFaBetalt = true;
      let vantat = h.insured && dealerBJ ? h.insured * 3 : 0;
      if (naturlig) vantat += dealerBJ ? h.stake : h.stake * 2.5;
      else if (dealerBJ || p > 21) vantat += 0;
      else if (d > 21 || p > d) vantat += h.stake * 2;
      else if (p === d) vantat += h.stake;
      if (h.result !== vantat) fel(`utbetalning ${h.result}, väntat ${vantat}`, { kort: h.cards.map(korttext), p, d, insats: h.stake });
      if (h.splitFrom !== null && h.cards.length === 2 && p === 21) {
        antal.delade21++;
        if (h.result === h.stake * 2.5) fel('21 efter delning gav 3:2', { kort: h.cards.map(korttext) });
      }
    });
    if (insattTotalt !== dragetInsats) fel(`insatt ${insattTotalt}, draget ${dragetInsats}`);
    if (forsakratTotalt !== dragetForsakring) fel(`försäkrat ${forsakratTotalt}, draget ${dragetForsakring}`);

    for (const [plats, index] of perPlats) {
      if (index.length > 4) fel(`plats ${plats} slutade med ${index.length} händer`);
      antal.flestPaPlats = Math.max(antal.flestPaPlats, index.length);
      if ((index.at(-1) ?? 0) - (index[0] ?? 0) !== index.length - 1) fel(`händerna på plats ${plats} ligger inte intill varandra`, { index });
      const odelade = index.filter((i) => r.live()[i]?.splitFrom === null).length;
      if (odelade !== (index.length === 1 ? 1 : 0)) fel(`splitFrom stämmer inte på plats ${plats}`, { odelade, hander: index.length });
    }
    for (const plats of essplatser) if (pa(plats).length !== 2) fel(`ess delades om: plats ${plats} har ${pa(plats).length} händer`);

    if (kanFaBetalt && !dealerBJ) {
      if (d < 17) fel(`dealern stannade på ${d} med en hand kvar att betala`);
      for (let k = 2; k < r.dealer.length; k++) {
        if (handsumma(r.dealer.slice(0, k)).total >= 17) fel('dealern drog på 17 eller mer');
      }
    }
    antal.rundor++;
  }

  // Ordagrant som i den gamla utskriften: facit jämför texten.
  const rader = [
    `rounds:            ${antal.rundor}`,
    `hands settled:     ${antal.hander}  (max ${antal.flestPaPlats} on one box)`,
    `splits:            ${antal.delningar}  (resplits ${antal.omdelningar}, ace splits ${antal.essdelningar})`,
    `4-hand cap hit:    ${antal.tak} times (pair held, split correctly withheld)`,
    `doubles:           ${antal.dubblingar}   dealer blackjacks: ${antal.dealerBJ}`,
    `post-split 21s:    ${antal.delade21} (each checked NOT to pay 3:2)`,
    `sweep violations:  ${brott.length ? `${brott.length}+` : 0}`,
  ];
  return { rader, brott };
}
