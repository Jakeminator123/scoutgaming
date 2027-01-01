// Dealerns format, och svaret när en färdig docka tas emot. Ren kod, så att det går att läsa i webbläsaren.

/** En docka ritas i 3D och en film spelas upp. Slaget väljs en gång och ändras aldrig. */
export type Dealerslag = 'docka' | 'film';

export type Dealer = {
  readonly namn: string;
  readonly slag: Dealerslag;
  /** Alltid null tills samtycket går att pröva. */
  readonly person: null;
  /** Alla dealrar är Scouts. Därför har databasen ingen kolumn för ägaren. */
  readonly agare: 'scout';
};

/** En filmdealer i en lista att välja ur. */
export type Filmdealer = { readonly id: string; readonly namn: string };

// Ta emot en docka --------------------------------------------------------------------------------------------------------

/** Händernas storlek. Namnen och måtten står i riggens handprofiler.json. */
export const HANDPROFILER = ['man', 'prov70', 'kvinna'] as const;
export type Handprofil = (typeof HANDPROFILER)[number];

/** Det som kontrollen kan säga om filen. Meningarna står på skärmen, aldrig här. */
export type Dockbrist = 'olaslig' | 'ror-sig-inte' | 'ogon-mun' | 'handstorlek' | 'for-tung';

/**
 * Svaret från kontrollen. En nekad fil blir aldrig en version. Nekas den först av jobbet ligger den kvar i det privata lagret, och
 * följer med till personen när dealern får en. En mottagen kan ha brister: med `ogon-mun` går dockan att titta på men inte att
 * godkänna, och med `handstorlek` måste storleken väljas först. `narmast` är den profil som ligger närmast händerna.
 */
export type Dockprov =
  | { readonly lage: 'nekad'; readonly brist: 'olaslig' | 'ror-sig-inte' | 'for-tung' }
  | {
      readonly lage: 'mottagen';
      readonly brister: readonly ('ogon-mun' | 'handstorlek')[];
      readonly profil: Handprofil | null;
      readonly narmast: Handprofil;
      readonly kallhojdMm: number;
    };

/**
 * Steget i jobbets sista framsteg. Talen bredvid är `ogonMun` och `namnBort` (1 när det gäller), `version` när en version finns, och
 * `narmast`, som är platsen i HANDPROFILER.
 */
export type Docksvar = 'klar' | 'handstorlek' | 'olaslig' | 'ror-sig-inte' | 'for-tung';

/**
 * En docka i steg 2, med sin senaste version. `lage` är svaret på den, och `telefon` den lätta filens id. De är null innan det finns en
 * version. `fil` är då filen som senast lämnades in till kontrollen, och null när versionen finns.
 */
export type Mottagen = {
  readonly id: string;
  readonly namn: string;
  readonly medPerson: boolean;
  readonly version: number | null;
  readonly lage: Granskning['lage'] | null;
  readonly telefon: string | null;
  readonly fil: string | null;
};

// Dealrarna i biblioteket -------------------------------------------------------------------------------------------------

/** En scen som har dealern. `versioner` är de låsta med just den dealern, och tom när bara utkastet har den. */
export type Dealerscen = { readonly id: string; readonly namn: string; readonly undanlagd: boolean; readonly versioner: readonly number[] };

export type Dealerpost = {
  readonly id: string;
  readonly namn: string;
  readonly slag: Dealerslag;
  readonly lage: 'utkast' | 'klar' | 'ur-listan';
  readonly medPerson: boolean;
  readonly skapad: Date;
  /** Scenens senaste stillbild, annars tagningens. Aldrig en fil som är begärd bort. */
  readonly bild: { readonly id: string; readonly store: 'blob' | 'public'; readonly path: string } | null;
  readonly scener: readonly Dealerscen[];
};

/** `filer` är antalet som begärdes bort nu. `anvands` bär scenerna som har dealern i en låst version, också en undanlagd. */
export type Dealerradering =
  | { readonly utfall: 'raderad'; readonly filer: number }
  | { readonly utfall: 'redan' }
  | { readonly utfall: 'anvands'; readonly scener: readonly Dealerscen[] };

/**
 * En raderad dealer utan person vars filer inte är borta än. `totalt` är filerna som är begärda bort, och `kvar` de som finns. En fil som
 * en annan dealer också har räknas först när den är begärd bort.
 */
export type Dealerrest = { readonly id: string; readonly slag: Dealerslag; readonly totalt: number; readonly kvar: number };

// Granska och godkänn ----------------------------------------------------------------------------------------------------

/** Det som en människa tittar på i rörelseprovet. En bock per del. */
export const DOCKDELAR = ['ansikte', 'ogon', 'hander'] as const;
export type Dockdel = (typeof DOCKDELAR)[number];

/** En rörelse i provet: en handling och vägen, med ankarnas namn. null när handlingen inte har det målet. */
export type Provrorelse = {
  readonly handling: string; readonly plats: number | null; readonly hand: number | null; readonly kort: number | null;
  readonly fran: string; readonly till: string;
};

const provrorelse = (handling: string, fran: string, till: string, mal: { plats: number; hand: number; kort: number } | null = null): Provrorelse =>
  ({ handling, plats: mal?.plats ?? null, hand: mal?.hand ?? null, kort: mal?.kort ?? null, fran, till });

/** Rörelseprovet i spelordning: vila, ge ett kort och gå hem. Varje rörelse börjar där den förra slutar, och den sista slutar i vilan. */
export const RORELSEPROVET: readonly Provrorelse[] = [
  provrorelse('vila', 'A1', 'A1.2'),
  provrorelse('vila', 'A1.2', 'A1'),
  provrorelse('till-skon', 'A1', 'A2.3'),
  provrorelse('ge-kort', 'A2.3', 'A2.3', { plats: 4, hand: 1, kort: 1 }),
  provrorelse('fran-skon', 'A2.3', 'A1'),
];

/** Den senaste versionen av en docka, och vad den som granskar har svarat om just den. */
export type Granskning = {
  readonly version: number;
  readonly lage: 'vantar' | 'godkand' | 'underkand';
  /** Kontots id, aldrig ett namn. null tills någon har svarat. */
  readonly granskad: { readonly av: string; readonly nar: Date } | null;
  /** RORELSEPROVET med den bakade filen till var och en, i spelordning. null: provet går inte att spela. */
  readonly rorelser: readonly (Provrorelse & { readonly fil: string })[] | null;
  readonly bockar: readonly { readonly del: Dockdel; readonly av: string; readonly nar: Date }[];
};

// Prova egen docka i studions steg 4 --------------------------------------------------------------------------------------

/** Vad en docka som provas i fliken duger till. `delar` är samma ja som i steg 2. */
export type Egenbesked = 'delar' | 'handprofil' | 'ror-sig' | 'star' | 'oppnas-inte';
/** Varför filen inte går att öppna. `packad` är en lätt variant: källan ska vara den tunga filen. */
export type Oppningsskal = 'trasig' | 'packad' | 'annan-adress';
/** Det som en docka kan sakna, i den ordning det står på skärmen. */
export type Egenbrist = 'skelett' | 'overkropp' | 'armar' | 'hander' | 'ben' | 'hud' | 'hojd' | 'ogon-mun' | 'handstorlek';
export type Filmatt = { readonly byte: number; readonly trianglar: number; readonly leder: number; readonly rorelser: number };
export type Egenprov =
  | { readonly besked: 'oppnas-inte'; readonly skal: Oppningsskal }
  | { readonly besked: Exclude<Egenbesked, 'oppnas-inte'>; readonly saknas: readonly Egenbrist[]; readonly matt: Filmatt };
