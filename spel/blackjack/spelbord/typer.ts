// Bordets sparade tillstånd och innehållet i en utkorgsrad. Koordinatorn skriver dem, översättaren läser raden.
import type { OppenHandelse, Spellage as Karnlage } from '../karna/regler.ts';
import type { Sprak } from '../kontrakt/granser.ts';
import type { Atgard, Bordshand, Bordsvy, Fas, HandNr, Insats, Kort } from '../kontrakt/lage.ts';

/**
 * Det som sparas i play.tables.state. version, presentationVer och spelversionen står bara i kolumnerna.
 * Hemligt: game bär skons ordning. Skickas aldrig till en klient.
 */
export type Bordstillstand = {
  contract: 'blackjack-table/1'; roomId: string; windowId: string; windowAt: { windowId: string; at: number } | null;
  phase: 'bets' | 'round' | 'settled'; roundPhase: Fas | 'collected' | null; roundId: string | null;
  owners: (string | null)[]; seatGen: number[]; bets: Insats[]; ready: string[]; history: Record<string, Insats[][]>;
  deadline: number | null; actionDeadline: number | null; settledAt: number | null;
  plan: { id: string; startAt: number; endAt: number; turnAt: number } | null;
  insurance: Record<string, boolean>; leaving: string[]; boxesAfterRound: Record<string, number[]>; unplayed: Record<string, number[]>;
  lastBets: Record<string, Record<string, Insats>>; waiting: Record<string, number>;
  lastAct: Record<string, { windowId: string; at: number }>;
  /** Rundan som senast bokfördes för spelaren: det som bokfördes, hans händer och dealerns alla kort. En rad som skrevs före dealer saknar den. */
  lastSettlement: Record<string, { roundId: string; insats: number; ater: number; hander: readonly Bordshand[]; dealer?: readonly Kort[] }>;
  /** Samma ordning som kärnans hands. */
  handNr: HandNr[];
  game: Karnlage;
};

/** Det koordinatorn arbetar med inne i en enhet. configVersion är radens spelversion. */
export type Bord = Bordstillstand & { version: number; configVersion: number; presentationVer: number };

/** payload i play.presentation_outbox. Bort i steg 8. */
export type Utkorgsinnehall = {
  roundId: string | null; planId: string | null; language: Sprak; startAt: number; endAt: number;
  events: readonly OppenHandelse[];
  presentation: {
    contract: 'blackjack-presentation/1'; kind: 'plan' | 'collect' | 'window'; op: string | null; action: Atgard | null;
    windowId: string; configVersion: number; before: Bordsvy | null; after: Bordsvy | null;
  };
};
