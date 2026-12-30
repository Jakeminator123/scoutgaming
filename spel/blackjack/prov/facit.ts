// Körningarna med fasta frön: raderna ur den gamla koden, styrningen och regelkärnans körning.
// Raderna i facit.json är kopierade ordagrant ur facit och rättas aldrig för att ett prov ska bli grönt.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { newGame, step } from '../karna/regler.ts';
import type { Kommando, Tackning } from '../karna/regler.ts';
import type { Farg, Insats, Kort, Rundvy, Valor } from '../kontrakt/lage.ts';
import { FACITGRANSER } from './beteende.ts';

type Utfall = {
  regler: {
    rundor: number; steg: number; saldo: number; skor: number;
    delningar: number; dubblingar: number; forsakringar: number; spar: string; slutsko: string;
  };
  slumprundor: { gront: true; rader: string[]; kommandon: number; satsat: number; tillbaka: number; spar: string };
  delning: { gront: true; rader: string[]; resultat: string };
};
type Fro = { regler: string; slumprundor: number; delning: number };
export type Facitrad<S extends keyof Utfall> = { prov: string; fro: Fro[S]; utfall: Utfall[S] };

const SORTER = {
  regler: { prov: 'regelkärnan core.mjs (.cache/facit/fron.mjs)', antal: 20 },
  slumprundor: { prov: 'test/blackjack/fuzz-blackjack.mjs', antal: 21 },
  delning: { prov: 'test/blackjack/split-rules.mjs', antal: 21 },
};

/** Alla rader av en sort. Antalet är låst, så att ingen rad kan försvinna ur facit.json utan att ett prov faller. */
export function facitrader<S extends keyof Utfall>(sort: S): Facitrad<S>[] {
  const alla = JSON.parse(readFileSync(new URL('./facit.json', import.meta.url), 'utf8')) as Facitrad<S>[];
  const rader = alla.filter((rad) => rad.prov === SORTER[sort].prov);
  assert.equal(new Set(rader.map((rad) => rad.fro)).size, SORTER[sort].antal, `facit.json ska ha ${SORTER[sort].antal} frön för ${sort}`);
  assert.equal(rader.length, SORTER[sort].antal);
  return rader;
}

/** Fröet som slumprundor.test.ts kör med full granskning mot samma facit. facitdel hoppar därför över det. */
export const GRANSKAT_FRO = 20260822;

/** Mappens provfiler för en sort: facit-<sort>-<nummer>.test.ts. */
export function facitfiler(sort: keyof Utfall): string[] {
  return readdirSync(new URL('.', import.meta.url)).filter((fil) => fil.startsWith(`facit-${sort}-`) && fil.endsWith('.test.ts')).sort();
}

/**
 * Raderna delas jämnt på sortens provfiler, som node --test kör samtidigt. En fil tar sin del med import.meta.url.
 * Läggs en fil till eller tas en bort delas alla frön om. Inget nummer står i filerna, så inget frö kan falla mellan dem.
 */
export function facitdel<S extends keyof Utfall>(sort: S, fil: string, filer: readonly string[] = facitfiler(sort)): Facitrad<S>[] {
  const nummer = filer.indexOf(basename(fileURLToPath(fil)));
  assert.ok(nummer >= 0, `${fil} är ingen av filerna för ${sort}: ${filer.join(', ')}`);
  return facitrader(sort).filter((rad) => rad.fro !== GRANSKAT_FRO).filter((_, plats) => plats % filer.length === nummer);
}

export type Styrning = { andel(): number; heltal(n: number): number };

/** Provens egna val: sfc32 med fasta konstanter och 16 kastade ord. Varje anrop drar exakt ett ord. */
export function styrning(fro: number): Styrning {
  let a = fro ^ 0xa5a5a5a5;
  let b = fro ^ 0x0f0f0f0f;
  let c = fro ^ 0x5a5a5a5a;
  let d = fro ^ 0x33333333;
  const ord = (): number => {
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 16; i++) ord();
  const andel = (): number => ord() / 4294967296;
  return { andel, heltal: (n) => Math.floor(andel() * n) };
}

export const korttext = (kort: Kort): string => kort.r + kort.s;
/** '10♠' blir { r: '10', s: '♠' }. */
export const kort = (text: string): Kort => ({ r: text.slice(0, -1) as Valor, s: text.slice(-1) as Farg });

const RUNDOR = 300;
const INSATSER = [5, 10, 25, 50, 100] as const;
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Handens summa, räknad skilt från handsumma i kontraktet så att ett fel där syns. */
export function handsumma(hand: readonly Kort[]): { total: number; soft: boolean } {
  let summa = 0;
  let ess = 0;
  for (const { r } of hand) {
    if (r === 'A') ess++;
    summa += r === 'A' ? 1 : ['J', 'Q', 'K'].includes(r) ? 10 : Number(r);
  }
  const soft = ess > 0 && summa <= 11;
  return { total: soft ? summa + 10 : summa, soft };
}

/** 300 rundor direkt mot kärnan. Kort och id kommer ur fröet, valen ur en egen ström av samma frö. */
export function karna(fro: string): Utfall['regler'] {
  let nummer = 0;
  const tal = (n: number): number => parseInt(sha(`val:${fro}:${nummer++}`).slice(0, 8), 16) % n;
  const insats = (): number => INSATSER[tal(5)] ?? assert.fail('insatsen finns inte');
  const random = deterministicRandom(fro);
  const spar = createHash('sha256');
  let { state, view } = newGame({ random });
  let saldo = 0;
  let steg = 0;
  let skor = 1;
  let delningar = 0;
  let dubblingar = 0;
  let forsakringar = 0;

  const sand = (command: Kommando, reserved: Tackning['reserved'] = { stake: {}, insurance: {} }): void => {
    const ut = step(state, command, FACITGRANSER, { random, funding: { available: 1e9, reserved } });
    ({ state, view } = ut);
    steg++;
    let delta = 0;
    for (const e of ut.effects) delta += e.direction === 'debit' ? -e.amount : e.amount;
    saldo += delta;
    if (view.shuffled) skor++;
    const r = view.round;
    // Raden är avtryckets form i facit. Ändras den stämmer inget frö.
    spar.update(JSON.stringify([
      command.op,
      command.op === 'act' ? command.action : command.op === 'insurance' ? command.takeBoxes : null,
      ut.effects.map((e) => [e.kind, e.direction, 'source' in e ? e.source : null, e.box, 'hand' in e ? e.hand : null, e.amount]),
      delta, view.shoe?.dealt, view.shuffled === true,
      r && [r.phase, r.active, r.legalActions, r.dealer.map(korttext),
        r.hands.map((h) => [h.box, h.stake, h.cards.map(korttext), h.result, h.sideReturn])],
    ]) + '\n');
  };
  const runda = (): Rundvy => view.round ?? assert.fail('ingen öppen runda');
  const rundid = (): string => state.roundId ?? assert.fail('ingen öppen runda');

  for (let n = 0; n < RUNDOR; n++) {
    const bets: Insats[] = Array.from({ length: 7 }, () => ({ main: 0, pp: 0, tp: 0 }));
    const antal = 1 + tal(3);
    while (bets.filter((b) => b.main).length < antal) {
      const b = bets[tal(7)];
      if (!b || b.main) continue;
      b.main = insats();
      b.pp = tal(4) ? 0 : insats();
      b.tp = tal(4) ? 0 : insats();
    }
    sand({ op: 'start', bets }, {
      stake: Object.fromEntries(bets.flatMap((b, box) => (b.main ? [[box, b.main + b.pp + b.tp]] : []))),
      insurance: {},
    });
    while (runda().phase !== 'settled') {
      const { phase, hands, active, legalActions: lov } = runda();
      if (phase === 'insurance') {
        const takeBoxes = hands.filter(() => tal(2)).map((h) => h.box);
        forsakringar += takeBoxes.length;
        sand({ op: 'insurance', takeBoxes, roundId: rundid() }, {
          stake: {},
          insurance: Object.fromEntries(hands.filter((h) => takeBoxes.includes(h.box)).map((h) => [h.box, h.stake / 2])),
        });
        continue;
      }
      const hand = hands[active] ?? assert.fail('ingen aktiv hand');
      const v = handsumma(hand.cards).total;
      const action = lov.includes('split') ? 'split'
        : lov.includes('double') && v >= 9 && v <= 11 ? 'double'
        : v < 17 ? 'hit' : 'stand';
      if (action === 'split') delningar++;
      if (action === 'double') dubblingar++;
      sand({ op: 'act', action, roundId: rundid(), turnSeq: state.turnSeq, handIndex: active, box: hand.box });
    }
    sand({ op: 'collect', roundId: rundid() });
  }
  const kvar = state.shoe ?? assert.fail('skon saknas');
  return {
    rundor: RUNDOR, steg, saldo, skor, delningar, dubblingar, forsakringar,
    spar: spar.digest('hex'), slutsko: sha(kvar.cards.map(korttext).join(' ')),
  };
}
