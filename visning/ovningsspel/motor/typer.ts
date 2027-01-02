// Övningsspelens gemensamma typer. Bara typer.
//
// Övningsspelen är till för startsidan: låtsasmarker, en spelare och slump i webbläsaren. De är skilda från de riktiga spelen i spel/,
// som har server, saldo och kvitton. Ingen mapp under spel/, tjanster/ eller grund/ läser härifrån, och härifrån läses ingen av dem.

/** Samma r och s som de riktiga spelens kort, så att samma bild passar. */
export type Kort = {
  readonly r: 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';
  readonly s: '♠' | '♥' | '♦' | '♣';
};

/** Ett tal från 0 upp till men aldrig 1. Skickas alltid in, så att samma tal ger samma runda i proven. */
export type Slump = () => number;

/** Svaret på varje drag: läget efteråt, och det som hände på vägen dit i ordning. Den som ritar spelar upp händelserna en i taget. */
export type Svar<Lage, Handelse> = { readonly lage: Lage; readonly handelser: readonly Handelse[] };

/** Ett kort som delas ut. `nr` räknas från 0 på den platsen. null är ett kort med baksidan upp. */
export type Kortet<Plats extends string> = { readonly slag: 'kort'; readonly till: Plats; readonly nr: number; readonly kort: Kort | null };
/** Ett kort som låg med baksidan upp vänds. */
export type Vandning<Plats extends string> = { readonly slag: 'vand'; readonly till: Plats; readonly nr: number; readonly kort: Kort };
/** Spelaren lägger fler marker mitt i rundan. `insats` är allt som ligger på bordet efteråt. */
export type Hojning = { readonly slag: 'hojning'; readonly insats: number };
/** Rundan är slut. `utbetalt` är allt som kommer tillbaka, insatsen medräknad, och 0 när allt är förlorat. */
export type Slutet<Utfall extends string> = { readonly slag: 'utfall'; readonly utfall: Utfall; readonly utbetalt: number };
