// Salongens kontrakt: det som delarna säger till varandra. Bara typer.
//
// Allt mäts i meter i bordets koordinater (innehall/bord/format.ts): x åt höger i bilden, y uppåt från filten och z mot spelaren.
// Filten går från z = -1,54 (dealerns kant) till z = -0,82. Dealern står vid z = -1,69 och kameran ungefär vid z = 0.
// Ingen del känner till spelens regler: den som spelar säger vilket kort som ska ligga var.
import type { Punkt } from '@scout/innehall-bord/format';
import type { Object3D, Ray, Vector3 } from 'three';

export type { Punkt };

/** `full` är en dator: skuggor och upp till två bildpunkter per punkt. `latt` är en telefon eller en svag dator. */
export type Niva = 'full' | 'latt';

/** En del av scenen. Den som skapar delen lägger `grupp` i scenen. `slapp` lämnar tillbaka allt grafikminne den har tagit. */
export type Scendel = {
  readonly grupp: Object3D;
  slapp(): void;
};

/** En del som rör sig. `tick` körs före varje bild, med tiden i sekunder sedan den förra. */
export type Rorligdel = Scendel & { tick(dt: number): void };

/** En rörlig del som är vaken så länge något i den är på väg. Den som bara ritar när något ändras får inte somna före den. */
export type Vakendel = Rorligdel & { readonly vaken: boolean };

// Korten -------------------------------------------------------------------------------------------------------

/** Samma r och s som speltypernas kort. */
export type Kort = {
  readonly r: 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';
  readonly s: '♠' | '♥' | '♦' | '♣';
};

/** Hur ett kort ligger på filten. `vridning` är i grader som i innehall/bord: 0 pekar rakt mot spelaren, och 90 mot bildens höger. */
export type Kortlage = { readonly mitt: Punkt; readonly vridning: number; /** Tredje och fjärde handen på en plats är mindre. */ readonly skala?: number };

/** Ett kort på bordet, i luften eller i en hand. */
export type Kortet = {
  /** Kortets mitt och vridning. Den som håller i kortet skriver direkt i `objekt`. I vila ligger kortet platt i xz, framsidan mot +y. */
  readonly objekt: Object3D;
  /** Kortet som syns på framsidan. null: ingen vet än, och kortet ska då ligga med baksidan upp. */
  motiv(kort: Kort | null): void;
  /** Glider till läget och landar mjukt. `upp` är sidan som ska ligga uppåt, och kortet vänds på vägen om det behövs. */
  till(lage: Kortlage, val: { readonly sekunder: number; readonly upp: 'fram' | 'bak'; readonly lyft?: number }): Promise<void>;
  /** Vänds där det ligger, med framsidan upp. */
  vand(sekunder: number): Promise<void>;
  /** Tas bort ur scenen genast. */
  bort(): void;
};

export type Kortdel = Vakendel & {
  /** Ett nytt kort, osynligt tills någon flyttar det. Det börjar i skons mynning med baksidan upp. */
  nytt(kort: Kort | null): Kortet;
  /** Alla kort bort genast. */
  tom(): void;
  /** Alla kort glider ihop och in i slasken, och tas bort. */
  samla(sekunder: number): Promise<void>;
};

// Markerna -----------------------------------------------------------------------------------------------------

export type Markdel = Vakendel & {
  /** Lägger beloppet som en stapel på punkten. Finns stapeln redan byts beloppet. Markerna flyger från `fran`, annars faller de mjukt. */
  lagg(stapel: string, belopp: number, mitt: Punkt, val?: { readonly fran?: Punkt; readonly sekunder?: number }): Promise<void>;
  /** Hela stapeln glider till punkten. Med `bort` försvinner den där. */
  flytta(stapel: string, till: Punkt, val: { readonly sekunder: number; readonly bort?: boolean }): Promise<void>;
  tom(): void;
};

// Bordet -------------------------------------------------------------------------------------------------------

/** Det som står på filten. `tomt` är bara filten. */
export type Trycksort = 'blackjack' | 'baccarat' | 'trekort' | 'tomt';

/** En plats på trycket som kan lysa: spelarens ring eller ett satsningsfält. */
export type Tryckplats = 'plats' | 'spelare' | 'bank' | 'lika' | 'ante' | 'spela';

export type Bordsdel = Vakendel & {
  /**
   * Filtens, tryckets och träets färg. Utan `sekunder` syns de i nästa bild. Annars sveper en tunn limelinje över bordet från vänster
   * till höger och lämnar de nya färgerna bakom sig. Ett nytt svep tar över det förra.
   */
  farga(farger: { readonly filt: string; readonly tryck: string; readonly tra: string }, sekunder?: number): Promise<void>;
  /** Byter det som står på filten. Det gamla tonas ut och det nya in. `direkt` byter genast. */
  tryck(sort: Trycksort, direkt?: boolean): void;
  /** Det fältet lyser, och de andra är som vanligt. null släcker. */
  lys(plats: Tryckplats | null): void;
  /** Hur starkt limelinjen mellan filten och sargen lyser. 1 är som vanligt. */
  kantglod(styrka: number): void;
  /** Mitten av ett satsningsfält, där markerna ska ligga. */
  falt(plats: Tryckplats): Punkt;
};

// Roulettehjulet -----------------------------------------------------------------------------------------------

/** En satsning på duken. `tal` är numret för `nummer`, och dussinet eller kolumnen (1 till 3) för `dussin` och `kolumn`. */
export type Satsning =
  | { readonly slag: 'nummer' | 'dussin' | 'kolumn'; readonly tal: number }
  | { readonly slag: 'rod' | 'svart' | 'udda' | 'jamnt' | 'lag' | 'hog' };

export type Hjuldel = Vakendel & {
  /** Av: hjulet, duken och deras egen lampa ritas inte och kostar inget. Kameran ser dem bara på vissa platser. */
  synlig(pa: boolean): void;
  /** Kulan kastas och landar i numrets fack. Klart när den ligger still. En ny snurr tar över den förra. */
  snurra(nummer: number, sekunder?: number): Promise<void>;
  /** Hjulets mitt. */
  readonly mitt: Punkt;
  /** Hjulets fart i varv per sekund, när någon drar i det. Positiv är moturs sett uppifrån. Den avtar av sig själv. */
  knuffa(fart: number): void;
  /** Om strålen träffar själva hjulet. */
  traffarHjulet(strale: Ray): boolean;
  /** Fältet på duken som strålen träffar, eller null. */
  traff(strale: Ray): Satsning | null;
  /** Fältet under pekaren lyser. null släcker. */
  peka(satsning: Satsning | null): void;
  /** Var markerna för en satsning ska ligga. */
  falt(satsning: Satsning): Punkt;
  /** Numret som vann lyser på duken. null släcker. */
  vann(nummer: number | null): void;
};

// Dealern ------------------------------------------------------------------------------------------------------

/** Dealerns egna sidor. Vänster hand är närmast skon, alltså till höger i bilden. */
export type Sida = 'vanster' | 'hoger';

/**
 * Hur handen hålls. `vila`: avslappnad på filten. `nyp`: tumme och pekfinger om ett kort. `platt`: raka fingrar som för ett kort över
 * filten. `oppen`: handflatan snett upp, som bjuder in. `knuten`: löst knuten.
 */
export type Grepp = 'vila' | 'nyp' | 'platt' | 'oppen' | 'knuten';

export type Handmal = {
  /** Där fingertopparna ska vara. */
  readonly punkt: Punkt;
  readonly grepp?: Grepp;
  /** Åt vilket håll fingrarna pekar, i grader: 0 rakt mot spelaren, 90 mot bildens höger. Utan värde väljer dealern själv. */
  readonly riktning?: number;
};

/** Det som skannern och hologrammet gör med dealern. Värdena läses före varje bild, så den som vill animera dem skriver bara i dem. */
export type Sken = {
  /** Allt under den här höjden i meter är osynligt, och kanten lyser. -9 visar hela. */
  riv: number;
  /** Hur starkt kanten vid `riv` lyser, 0 till 1. */
  kant: number;
  /** 0 är dealern själv. 1 är ett hologram av limefärgade linjer. */
  holo: number;
  /** Jämnt studioljus ovanpå lamporna, 0 till 1. Bär bilden när lamporna är släckta. */
  jamn: number;
  /** Sekunder, för svepet i hologrammet. */
  tid: number;
};

export type Gest = 'nicka' | 'skaka' | 'bocka' | 'vakna';

/** Utseendet på en platshållare. Alla färger är hex, som '#e9e4da'. */
export type Dealerstil = {
  readonly id: string;
  readonly namn: string;
  /** Huvud och händer. */
  readonly hud: string;
  readonly har: string;
  readonly skjorta: string;
  readonly vast: string;
  /** Fluga, sömmar och det andra som lyser lite. */
  readonly accent: string;
};

export type Dealer = Rorligdel & {
  readonly sken: Sken;
  /** Mitten av huvudet i vila. */
  readonly huvud: Punkt;
  /** Byter utseende. Hör stilen till en annan figur byggs den först, och svaret är klart när den står där. */
  stil(val: Dealerstil): void | Promise<void>;
  /** För handen till målet. Klart när den är framme. En ny rörelse för samma hand tar över, och det förra löftet är då klart genast. */
  hand(sida: Sida, mal: Handmal, sekunder: number): Promise<void>;
  /** Båda händerna tillbaka till filten, där de vilar. */
  vila(sekunder: number): Promise<void>;
  /** Skriver läget och vridningen för ett kort som hålls i handen: kortets mitt, och platt i handens plan. */
  grepp(sida: Sida, ut: Object3D): void;
  /** Vart den ser. null är rakt fram mot spelaren. Huvudet följer mjukt med. */
  se(mot: Punkt | Vector3 | null): void;
  gest(slag: Gest): Promise<void>;
  /**
   * Punkter jämnt fördelade på ytan i vila, för punktmolnet i filmen: läge och normal, tre tal per punkt, och färgen i det linjära rummet.
   */
  punkter(antal: number): { readonly lagen: Float32Array; readonly normaler: Float32Array; readonly farger: Float32Array };
};
