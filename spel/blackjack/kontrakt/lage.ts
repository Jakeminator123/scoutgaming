// Läget som servern skickar och klienten visar. Bara typer.
// Varje belopp är i enheten som bordets gränser har. I drift är den hela ören, se Enheten i LAS-MIG.md.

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
