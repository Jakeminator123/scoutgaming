// Läget som servern skickar och klienten visar. Bara typer.
// Varje belopp är i enheten som bordets gränser har. I drift är den hela ören, se Enheten i LAS-MIG.md.
import type { Sprak } from './granser.ts';

export type Valor = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';
export type Farg = '♠' | '♥' | '♦' | '♣';
/** serial är kortets nummer i skon före blandningen, shoeDraw platsen det drogs på. */
export type Kort = { r: Valor; s: Farg; serial?: number; shoeDraw?: number };
export type Atgard = 'hit' | 'stand' | 'double' | 'split';
export type Fas = 'dealing' | 'insurance' | 'decisions' | 'dealer' | 'settled';
/** Insatsen på en plats, alltid hela tal: huvudinsats, Perfect Pairs och 21+3. */
export type Insats = { main: number; pp: number; tp: number };
export type Sidoresultat = { stake: number; returned: number; profit: number; label: string; draws: (number | undefined)[] };
export type Hand = {
  box: number; splitFrom: number | null;
  stake: number; pp: number; tp: number;
  cards: Kort[]; done: boolean; doubled: boolean; busted?: boolean;
  /** Försäkringens belopp, halva insatsen. 0 utan försäkring. */
  insured: number;
  /** Allt som huvudhanden och försäkringen ger tillbaka, insatsen inräknad. null tills rundan är avgjord. */
  result: number | null;
  /** Det sidoinsatserna ger tillbaka. */
  sideReturn: number; sideLabels: string[]; sideResults?: { pp?: Sidoresultat; tp?: Sidoresultat };
};
export type Skovy = {
  id: string; total: number; remaining: number; dealt: number; cutAfter: number; cutReached: boolean;
  commitment: string; shufflePending: boolean; decks: number; burn: number;
};
export type Rundvy = {
  boxes: Hand[]; hands: Hand[]; dealer: Kort[]; phase: Fas; active: number;
  /** Platsen i skon för dealerns dolda kort. Själva kortet står aldrig här. */
  holeDraw?: number;
  legalActions: Atgard[];
};
export type Spelvy = { version: number; roundId: string | null; turnSeq: number; shoe: Skovy | null; round: Rundvy | null };

// Bordet ---------------------------------------------------------------------------------------------------------

/** Handens nummer på sin plats. Det ges när handen skapas och följer den hela rundan, också när platsen delas. */
export type HandNr = 1 | 2 | 3 | 4;
export type Bordshand = Hand & { handNr: HandNr };
/** Posterna i boxes är platsernas första händer och bär alltid nummer 1. */
export type Bordsrunda = Omit<Rundvy, 'boxes' | 'hands'> & { boxes: readonly Bordshand[]; hands: readonly Bordshand[] };
/** Kärnans vy där varje hand bär sitt nummer. */
export type Bordsvy = Omit<Spelvy, 'round'> & { round: Bordsrunda | null };

/** Det en spelare får se av bordet. Belopp är hela ören, tider millisekunder och configVersion spelversionens nummer. */
export type Bordslage = {
  contract: 'blackjack-table/1'; roomId: string; version: number; configVersion: number; windowId: string;
  phase: 'bets' | 'round' | 'settled'; roundId: string | null; turnSeq: number;
  /** Sant på ett bord som ingen har öppnat. */
  unopened: boolean;
  owners: readonly (string | null)[]; seatGen: readonly number[]; bets: readonly Insats[];
  deadline: number | null; actionDeadline: number | null;
  plan: { id: string; startAt: number; endAt: number; turnAt: number } | null;
  round: Bordsrunda | null; shoe: Skovy | null;
  /** Versionen av den senaste presentationen som är sparad. Bara för återanslutningen. */
  presentationVer: number;
  serverNow: number;
  players: readonly { id: string; seats: readonly number[]; ready: boolean; leaving: boolean; online: boolean }[];
  settings: {
    configVersion: number; language: Sprak; betMs: number; actionMs: number;
    limits: { min: number; max: number; sideMax: number }; chips: readonly number[]; refill: number;
  };
  me: {
    id: string; seats: readonly number[]; memberGen: number; active: boolean; available: number; currency: string;
    pausedUntil: number | null; insuranceDue: boolean;
    /** insats är allt som drogs i rundan och ater allt som kom tillbaka. */
    lastSettlement: { roundId: string; insats: number; ater: number } | null;
  };
};
