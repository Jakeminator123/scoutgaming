// Bordets format: måtten, kortens lägen, bordets utseende och tillbehören. Bara typer, inga tal (de står i matt.ts).
//
// Allt mäts i meter och grader. x går mot bildens höger (dealerns vänster), y upp från filten och z mot spelarna. Filten
// ligger på y = 0 och kameran står rakt över x = 0, z = 0. Plats 1 är närmast skon, plats 7 längst från den.
//
// Måtten hör till bordet och kameran. Inget här säger något om en docka eller en person.

export type Punkt = readonly [x: number, y: number, z: number];

export type Plats = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type HandNr = 1 | 2 | 3 | 4;

/** Kortplatsens namn. Handen skrivs alltid ut, också hand 1: `P2H1C1`. Dealerns kort heter `DC1`, `DC2` och så vidare. */
export type KortId = `P${Plats}H${HandNr}C${number}` | `DC${number}`;

/**
 * Hur ett kort ligger. `vridning` är långsidans riktning i grader, räknat från z mot x: 0 pekar rakt mot spelarna och 90 mot
 * bildens höger. `skala` är 1 för ett kort i full storlek.
 */
export type Kortlage = { readonly mitt: Punkt; readonly vridning: number; readonly skala: number };

/**
 * Kameran som måtten är tagna med. `brannvidd` och `mitt` räknas i bildens egna punkter, med noll i mitten av punkten uppe
 * till vänster. `lutning` är hur mycket kameran tittar nedåt och `hojd` hur högt över filten den står.
 */
export type Kamera = {
  readonly brannvidd: number;
  readonly lutning: number;
  readonly roll: number;
  readonly hojd: number;
  readonly mitt: { readonly x: number; readonly y: number };
  readonly bild: { readonly bredd: number; readonly hojd: number };
};

/** Fyra hörn i ordning runt en form på filten. */
export type Fyrhorning = readonly [Punkt, Punkt, Punkt, Punkt];

/** Bordets alla mått. En ny mätning eller en ny form på bordet blir en ny post med en ny version, inte ett nytt format. */
export type Bordsmatt = {
  readonly version: string;
  /** Bordets form. Ett `Bord` med samma form passar till måtten. */
  readonly form: string;
  readonly kamera: Kamera;
  readonly kort: { readonly bredd: number; readonly hojd: number; readonly tjocklek: number; readonly horn: number };
  readonly marker: { readonly radie: number; readonly hojd: number };
  /** En halvcirkel med rak kant mot dealern. `bakkant` och `framkant` är z för den raka kanten och bågens yttersta punkt. */
  readonly filt: {
    readonly mitt: Punkt;
    readonly radie: number;
    readonly bakkant: number;
    readonly framkant: number;
    readonly djup: number;
    readonly bredd: number;
  };
  /** Den stoppade kanten runt filten: hur långt ut den når, och hur mycket den går över och under filten. */
  readonly sarg: { readonly bredd: number; readonly over: number; readonly under: number };
  /** Hyllan bakom den raka kanten, till vänster i bild: x för kanten mot bordets mitt, och hur långt bakåt den når. */
  readonly hylla: { readonly kant: number; readonly djup: number };
  readonly sko: {
    /** Tre av fotens hörn: fram mot dealern, fram mot spelarna och bak mot spelarna. */
    readonly fot: { readonly motDealern: Punkt; readonly motSpelarna: Punkt; readonly bak: Punkt };
    readonly langd: number;
    readonly bredd: number;
    readonly hojdBak: number;
    readonly hojdFram: number;
    /** Framsidans lutning från filten. Korten i skon lutar likadant. */
    readonly framlutning: number;
    /** Hur högt över filten nästa korts nederkant står. */
    readonly mynningshojd: number;
    /** Hur mycket kortens bädd stiger bakåt, och hur lång kortleken på den är. */
    readonly baddlutning: number;
    readonly leklangd: number;
    /** Framsidans hörn: foten mot dealern, foten mot spelarna, toppen mot spelarna, toppen mot dealern. */
    readonly framsida: Fyrhorning;
  };
  /** Den klara plattan framför skon, som korten glider ut över. */
  readonly glidplatta: { readonly horn: Fyrhorning; readonly mitt: Punkt };
  /** Lådan för använda kort. Fotens tre hörn: fram till vänster i bild, fram till höger och bak till höger. */
  readonly slask: {
    readonly fot: readonly [Punkt, Punkt, Punkt];
    readonly bredd: number;
    readonly djup: number;
    readonly hojd: number;
    readonly vagg: number;
    readonly korthog: number;
  };
  readonly skarkort: { readonly mitt: Punkt; readonly bredd: number; readonly djup: number };
  /** Insatsringarna, plats 1 först. Inget kort får ligga närmare en rings mitt än `friRadie`. */
  readonly ringar: { readonly friRadie: number; readonly mitt: readonly Punkt[] };
  /** Försäkringslinjen är en båge runt filtens mitt. `platser` är var varje plats lägger sin försäkring, plats 1 först. */
  readonly forsakring: { readonly radie: number; readonly platser: readonly Punkt[] };
  /** Hur långt under filten golvet ligger, och hur osäkert det är. */
  readonly golv: { readonly underFilten: number; readonly osakerhet: number };
};

/** Bordets utseende. `form` pekar på måttens form. */
export type Bord = {
  readonly id: string;
  readonly namn: string;
  readonly form: string;
  readonly filt: string;
  readonly tryck: string;
  readonly tra: string;
};

export type Tillbehor = {
  readonly id: string;
  readonly namn: string;
  readonly slag: 'sko' | 'slask' | 'stol';
  readonly form: string;
};

/**
 * Materialens namn i bordets 3D-fil. Filen är en GLB i bordets egna meter, som allt här: filten på y = 0, med en rak kant mot
 * dealern och måtten ur `Bordsmatt`. Bara `filt` krävs. Filten har ingen egen färgbild, eftersom färgen kommer ur `Bord.filt`.
 * `Bord.tra` tonar bilden av träet. Kort, marker, sko och slask ligger aldrig i filen.
 */
export type Bordsmaterial = 'filt' | 'lader' | 'tra' | 'massing';
