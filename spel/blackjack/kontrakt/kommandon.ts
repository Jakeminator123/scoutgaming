// Kommandona som en spelare skickar till bordet. Bara typer: prövningen av det som kommer in skrivs i steg 7.
import type { Atgard } from './lage.ts';

/** commandId är ett uuid. Samma id med samma innehåll ger samma svar och händer aldrig två gånger. chip är hela ören. */
export type Bordskommando = { readonly roomId: string; readonly commandId: string } & (
  | { op: 'join'; memberGen: number; seats: readonly number[]; seatGens: Readonly<Record<string, number>> }
  | { op: 'leave'; memberGen: number }
  | { op: 'bet'; windowId: string; seat: number; field: 'main' | 'pp' | 'tp'; chip: number }
  | { op: 'allSeats'; windowId: string; chip: number }
  | { op: 'undo' | 'clear' | 'doubleBets' | 'repeat' | 'ready'; windowId: string }
  | { op: 'act'; roundId: string; turnSeq: number; box: number; handIndex: number; action: Atgard }
  | { op: 'insurance'; roundId: string; phase: 'insurance'; take: boolean }
  | { op: 'next'; roundId: string }
  | { op: 'pause' | 'refill' | 'wait' }
);
