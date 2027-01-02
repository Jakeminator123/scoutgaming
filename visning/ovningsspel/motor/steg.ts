// Stegen som varje kortspel är byggt av: ge ett kort, ge ett dolt kort, vänd de dolda, höj insatsen och gör upp.
//
// Ett steg tar rundan som den är och ger en ny, med en händelse till. Därför berättar händelserna alltid hela rundan i rätt
// ordning, och ett gammalt läge går att spela vidare från hur många gånger som helst.
//
// P är platserna i spelet, till exempel 'spelare' och 'dealer'. U är sätten som rundan kan sluta på.
import { type Korthandelse, nastaKort } from './kort.ts';
import { provaBelopp } from './marker.ts';
import type { Kort, Svar, Vandning } from './typer.ts';

export type Spellage<P extends string, U extends string> = {
  /** `spelare`: rundan väntar på ett drag. `slut`: allt är avgjort. */
  readonly fas: 'spelare' | 'slut';
  /** Allt som spelaren har på bordet. */
  readonly insats: number;
  /** Korten med framsidan upp på varje plats. */
  readonly kort: Readonly<Record<P, readonly Kort[]>>;
  /** Korten med baksidan upp. Vart och ett ligger här som händelsen som vänder det, och är hemligt tills den har hänt. */
  readonly dolda: readonly Vandning<P>[];
  /** Resten av skon, också den hemlig. Det första kortet delas ut först. */
  readonly sko: readonly Kort[];
  /** null tills rundan är slut. */
  readonly utfall: U | null;
  /** Allt som kom tillbaka när rundan tog slut, insatsen medräknad. */
  readonly utbetalt: number;
};

export type Runda<P extends string, U extends string> = Svar<Spellage<P, U>, Korthandelse<P, U>>;

/** Ett bord utan kort, med insatsen lagd. `kort` är en tom rad för varje plats. */
export function nyRunda<P extends string, U extends string>(
  kort: Readonly<Record<P, readonly Kort[]>>, insats: number, sko: readonly Kort[],
): Runda<P, U> {
  provaBelopp(insats);
  return { lage: { fas: 'spelare', insats, kort, dolda: [], sko, utfall: null, utbetalt: 0 }, handelser: [] };
}

/** Numret på platsens nästa kort. De dolda korten tar också plats. */
function nastaNr<P extends string>({ kort, dolda }: Spellage<P, string>, plats: P): number {
  return kort[plats].length + dolda.filter(({ till }) => till === plats).length;
}

/** Nästa kort ur skon, med framsidan upp. */
export function ge<P extends string, U extends string>({ lage, handelser }: Runda<P, U>, till: P): Runda<P, U> {
  const { kort, resten } = nastaKort(lage.sko);
  return {
    lage: { ...lage, sko: resten, kort: { ...lage.kort, [till]: [...lage.kort[till], kort] } },
    handelser: [...handelser, { slag: 'kort', till, nr: nastaNr(lage, till), kort }],
  };
}

/** Nästa kort ur skon, med baksidan upp. Händelsen säger att ett kort ligger där, men inte vilket. */
export function geDolt<P extends string, U extends string>({ lage, handelser }: Runda<P, U>, till: P): Runda<P, U> {
  const { kort, resten } = nastaKort(lage.sko);
  const nr = nastaNr(lage, till);
  return {
    lage: { ...lage, sko: resten, dolda: [...lage.dolda, { slag: 'vand', till, nr, kort }] },
    handelser: [...handelser, { slag: 'kort', till, nr, kort: null }],
  };
}

/** Alla dolda kort vänds, i den ordning de lades. */
export function vandDolda<P extends string, U extends string>({ lage, handelser }: Runda<P, U>): Runda<P, U> {
  let { kort } = lage;
  for (const dolt of lage.dolda) kort = { ...kort, [dolt.till]: [...kort[dolt.till], dolt.kort] };
  return { lage: { ...lage, kort, dolda: [] }, handelser: [...handelser, ...lage.dolda] };
}

/** Spelaren lägger fler marker, så att `insats` ligger på bordet. Kastar om det inte är mer än förut. */
export function hoj<P extends string, U extends string>({ lage, handelser }: Runda<P, U>, insats: number): Runda<P, U> {
  provaBelopp(insats, lage.insats + 1);
  return { lage: { ...lage, insats }, handelser: [...handelser, { slag: 'hojning', insats }] };
}

/** Rundan är slut. Alltid det sista steget. `utbetalt` ska vara hela marker, så avrunda innan. */
export function gorUpp<P extends string, U extends string>({ lage, handelser }: Runda<P, U>, utfall: U, utbetalt: number): Runda<P, U> {
  provaBelopp(utbetalt, 0);
  return { lage: { ...lage, fas: 'slut', utfall, utbetalt }, handelser: [...handelser, { slag: 'utfall', utfall, utbetalt }] };
}

/** Kastar om draget inte är ett av dem som går just nu. */
export function provaDrag<Drag extends string>(drag: Drag, mojliga: readonly Drag[]): void {
  if (mojliga.length === 0) throw new Error(`Rundan är slut, så draget ${drag} går inte. Börja en ny.`);
  if (!mojliga.includes(drag)) throw new Error(`Draget ${drag} går inte nu. Det här går: ${mojliga.join(', ')}.`);
}
