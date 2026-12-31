// Vad som går att trycka på, och vilket kommando ett tryck blir. Ren kod: läget, klockan och den valda rutan in.
// konsolen och avsiktFor delar regel: det som inte går att trycka på i bilden blir aldrig ett kommando.
import type { Atgard, Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Val } from './bordsvy.ts';
import type { Avsikt } from './kommandon.ts';
import { forsakringsbelopp, insatsruta, ledigRuta, mojligaKnappar } from './regler.ts';

export type Drag = Atgard;
/** Perfekta par och 21+3. */
export type Sidofalt = 'pp' | 'tp';
export type Tryck = Readonly<
  | { slag: 'ruta'; ruta: number } | { slag: 'mark'; mark: number } | { slag: 'drag'; drag: Drag }
  | { slag: 'sido'; falt: Sidofalt; mark: number } | { slag: 'alla'; mark: number } | { slag: 'forsakra'; ja: boolean }
  | { slag: 'angra' | 'upprepa' | 'redo' | 'nasta' | 'lamna' | 'rensa' | 'dubblaInsatsen' | 'pafyllning' | 'paus' }
>;
/** En mark som inte är valbar syns men gör inget. mark är hela ören. */
export type Markval = Readonly<{ mark: number; valbar: boolean }>;
/** Det som syns och går att trycka på nu. En tom lista eller null betyder att valet inte finns. */
export type Konsolbild = Readonly<{
  rutor: readonly number[]; marker: readonly Markval[]; drag: readonly Drag[];
  angra: boolean; upprepa: boolean; redo: boolean; nasta: boolean; lamna: boolean;
  /** Sidoinsatsens marker på insatsrutan, och marken som läggs på alla mina rutor. */
  sido: Readonly<Record<Sidofalt, readonly Markval[]>>; alla: readonly Markval[];
  /** Rutan som nästa mark och sidoinsats hamnar på. */
  insatsruta: number | null;
  rensa: boolean; dubblaInsatsen: boolean;
  /** Frågan om försäkring. belopp är för alla mina händer. ja är falskt när bara Nej går. */
  forsakra: Readonly<{ belopp: number | null; ja: boolean }> | null;
  /** Beloppet som påfyllningen ger. */
  pafyllning: number | null; paus: boolean;
}>;

/**
 * Anslutningen och ett tryck på väg räknas inte här: den som ritar och uppstart.ts lägger till dem. Servern prövar allt en
 * gång till, så en knapp här är aldrig ett löfte.
 */
export function konsolen(lage: Bordslage, nu: number, val: Val): Konsolbild {
  const { phase, windowId, round, owners, bets, me, settings, players } = lage;
  const { limits, chips } = settings;
  const knappar = mojligaKnappar(lage, nu);
  const sitter = me.seats.length > 0;
  const pausad = me.pausedUntil !== null && me.pausedUntil > nu;
  const iTur = phase === 'round' && round?.phase === 'decisions' ? round.hands[round.active] : undefined;
  const lamnar = players.some(({ id, leaving }) => id === me.id && leaving);
  // Utan plats tar trycket rutan, också mitt i en runda. Den som sitter väljer var nästa mark hamnar, så länge det går att satsa.
  const rutor = owners.flatMap((agare, ruta) => {
    const gar = sitter ? phase === 'bets' && knappar.satsa && (agare === me.id || ledigRuta(lage, ruta)) : !pausad && !lamnar && ledigRuta(lage, ruta);
    return gar ? ruta : [];
  });
  // En mark läggs bara åt den som har valt en ruta. Den som blev av med sin sista får trycka på en ny först.
  const ruta = sitter && knappar.satsa ? insatsruta(lage, val.ruta) : null;
  const ligger = ruta === null ? { main: 0, pp: 0, tp: 0 } : bets[ruta]!;
  const markerna = (gar: (mark: number) => boolean): readonly Markval[] => chips.map((mark) => ({ mark, valbar: gar(mark) }));
  /** En mark på rutorna, var och en inom bordets gränser. Saldot ska räcka till alla. */
  const huvudinsats = (platser: readonly number[]): readonly Markval[] => markerna((mark) => mark >= limits.min
    && platser.every((plats) => bets[plats]!.main + mark <= limits.max) && mark * platser.length <= me.available);
  /** Servern tar ingen sidoinsats utan en huvudinsats på samma ruta. En ruta med huvudinsats är alltid min. */
  const sidoinsats = (falt: Sidofalt): readonly Markval[] => (ligger.main === 0 || limits.sideMax === 0 ? []
    : markerna((mark) => ligger[falt] + mark <= limits.sideMax && mark <= me.available));
  const belopp = knappar.forsakraNej ? forsakringsbelopp(lage) : null;
  return {
    rutor,
    marker: ruta === null ? [] : huvudinsats([ruta]),
    drag: knappar.drag,
    // Servern avgör om något finns att ångra, också när den säger nej. Reserv mot en äldre spelserver, där fältet saknas: en
    // insats som ligger, eller Rensa när det var mitt senaste i fönstret.
    angra: knappar.angra && (me.kanAngra ?? (knappar.rensa || val.rensat === windowId)),
    upprepa: knappar.upprepa,
    redo: knappar.redo,
    nasta: knappar.nasta && sitter,
    // Handen i tur spelas klart eller stannar först. Det gäller också medan dess kort delas ut, så att Lämna aldrig dyker upp
    // där Ta kort nyss var.
    lamna: knappar.lamna && sitter && (iTur === undefined || owners[iTur.box] !== me.id),
    sido: { pp: sidoinsats('pp'), tp: sidoinsats('tp') },
    alla: knappar.allaRutor ? huvudinsats(me.seats) : [],
    insatsruta: ruta,
    rensa: knappar.rensa,
    dubblaInsatsen: knappar.dubbla,
    // Utan ett belopp att visa går det inte att säga ja. Räcker inte saldot säger servern nej, och raden varför.
    forsakra: knappar.forsakraNej ? { belopp, ja: knappar.forsakraJa && belopp !== null } : null,
    pafyllning: knappar.pafyllning ? settings.refill : null,
    paus: knappar.paus,
  };
}

const valbar = (marker: readonly Markval[], vald: number): boolean => marker.some(({ mark, valbar: gar }) => gar && mark === vald);

/**
 * Kommandot för trycket, eller null när det inte går att trycka på. Också null när trycket bara väljer en egen eller ledig
 * ruta. Varje fält kommer ur läget som visas, så servern ser om det har hunnit ändras.
 */
export function avsiktFor(tryck: Tryck, lage: Bordslage, nu: number, val: Val): Avsikt | null {
  const { windowId, roundId, turnSeq, round, seatGen, me } = lage;
  const konsol = konsolen(lage, nu, val);
  switch (tryck.slag) {
    case 'ruta': {
      const { ruta } = tryck;
      return me.seats.length === 0 && konsol.rutor.includes(ruta) ? { op: 'join', memberGen: me.memberGen, seats: [ruta], seatGens: { [ruta]: seatGen[ruta]! } } : null;
    }
    case 'mark': {
      const { marker, insatsruta: seat } = konsol;
      return valbar(marker, tryck.mark) && seat !== null ? { op: 'bet', windowId, seat, field: 'main', chip: tryck.mark } : null;
    }
    case 'sido': {
      const { sido, insatsruta: seat } = konsol;
      return valbar(sido[tryck.falt], tryck.mark) && seat !== null ? { op: 'bet', windowId, seat, field: tryck.falt, chip: tryck.mark } : null;
    }
    case 'alla': return valbar(konsol.alla, tryck.mark) ? { op: 'allSeats', windowId, chip: tryck.mark } : null;
    case 'drag': {
      const hand = round?.hands[round.active];
      if (!konsol.drag.includes(tryck.drag) || roundId === null || !round || !hand) return null;
      return { op: 'act', roundId, turnSeq, box: hand.box, handIndex: round.active, action: tryck.drag };
    }
    case 'angra': return konsol.angra ? { op: 'undo', windowId } : null;
    case 'upprepa': return konsol.upprepa ? { op: 'repeat', windowId } : null;
    case 'redo': return konsol.redo ? { op: 'ready', windowId } : null;
    case 'nasta': return konsol.nasta && roundId !== null ? { op: 'next', roundId } : null;
    case 'lamna': return konsol.lamna ? { op: 'leave', memberGen: me.memberGen } : null;
    case 'rensa': return konsol.rensa ? { op: 'clear', windowId } : null;
    case 'dubblaInsatsen': return konsol.dubblaInsatsen ? { op: 'doubleBets', windowId } : null;
    case 'forsakra': return konsol.forsakra && roundId !== null && (konsol.forsakra.ja || !tryck.ja) ? { op: 'insurance', roundId, phase: 'insurance', take: tryck.ja } : null;
    case 'pafyllning': return konsol.pafyllning !== null ? { op: 'refill' } : null;
    case 'paus': return konsol.paus ? { op: 'pause' } : null;
  }
}
