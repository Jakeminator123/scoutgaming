// Vad som går att trycka på, och vilket kommando ett tryck blir. Ren kod: läget, klockan och den valda rutan in.
// konsolen och avsiktFor delar regel: det som inte går att trycka på i bilden blir aldrig ett kommando.
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Val } from './bordsvy.ts';
import type { Avsikt } from './kommandon.ts';
import { insatsruta, ledigRuta, mojligaKnappar } from './regler.ts';

/** De drag som har en knapp. Dela och dubbla kommer i nästa leverans, och visas inte till dess. */
export type Drag = 'hit' | 'stand';
export type Tryck = Readonly<
  | { slag: 'ruta'; ruta: number } | { slag: 'mark'; mark: number } | { slag: 'drag'; drag: Drag }
  | { slag: 'angra' | 'upprepa' | 'redo' | 'nasta' | 'lamna' }
>;
/** Det som syns och går att trycka på nu. En mark som inte är valbar syns men gör inget. mark är hela ören. */
export type Konsolbild = Readonly<{
  rutor: readonly number[]; marker: readonly Readonly<{ mark: number; valbar: boolean }>[]; drag: readonly Drag[];
  angra: boolean; upprepa: boolean; redo: boolean; nasta: boolean; lamna: boolean;
}>;

/**
 * Anslutningen och ett tryck på väg räknas inte här: den som ritar och uppstart.ts lägger till dem. Servern prövar allt en
 * gång till, så en knapp här är aldrig ett löfte.
 */
export function konsolen(lage: Bordslage, nu: number, val: Val): Konsolbild {
  const { phase, round, owners, bets, me, settings: { limits, chips }, players } = lage;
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
  const ligger = ruta === null ? 0 : bets[ruta]!.main;
  return {
    rutor,
    marker: ruta === null ? [] : chips.map((mark) => ({ mark, valbar: mark >= limits.min && ligger + mark <= limits.max && mark <= me.available })),
    drag: knappar.drag.filter((drag) => drag === 'hit' || drag === 'stand'),
    // Bordet minns fönstrets insatser också efter Rensa, men utan en insats finns det inget att se tillbaka på.
    angra: knappar.angra && knappar.rensa,
    upprepa: knappar.upprepa,
    redo: knappar.redo,
    nasta: knappar.nasta && sitter,
    // Handen i tur spelas klart eller stannar först. Det gäller också medan dess kort delas ut, så att Lämna aldrig dyker upp
    // där Ta kort nyss var.
    lamna: knappar.lamna && sitter && (iTur === undefined || owners[iTur.box] !== me.id),
  };
}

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
      const seat = insatsruta(lage, val.ruta);
      const valbar = konsol.marker.some(({ mark, valbar: gar }) => gar && mark === tryck.mark);
      return valbar && seat !== null ? { op: 'bet', windowId, seat, field: 'main', chip: tryck.mark } : null;
    }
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
  }
}
