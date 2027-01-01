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
 * En docka i steg 2. `telefon` är den lätta filens id, och null innan det finns en version. `fil` är då filen som senast lämnades in
 * till kontrollen, och null när versionen finns.
 */
export type Mottagen = {
  readonly id: string;
  readonly namn: string;
  readonly medPerson: boolean;
  readonly version: number | null;
  readonly telefon: string | null;
  readonly fil: string | null;
};

// Prova egen docka i studions steg 4 --------------------------------------------------------------------------------------

/** Vad en docka som provas i fliken duger till. `delar` är samma ja som i steg 2. */
export type Egenbesked = 'delar' | 'handprofil' | 'ror-sig' | 'star' | 'oppnas-inte';
/** Varför filen inte går att öppna. `packad` är en lätt variant: källan ska vara den tunga filen. */
export type Oppningsskal = 'trasig' | 'packad' | 'annan-adress';
/** Det som en docka kan sakna, i den ordning det står på skärmen. */
export type Dockdel = 'skelett' | 'overkropp' | 'armar' | 'hander' | 'ben' | 'hud' | 'hojd' | 'ogon-mun' | 'handstorlek';
export type Filmatt = { readonly byte: number; readonly trianglar: number; readonly leder: number; readonly rorelser: number };
export type Egenprov =
  | { readonly besked: 'oppnas-inte'; readonly skal: Oppningsskal }
  | { readonly besked: Exclude<Egenbesked, 'oppnas-inte'>; readonly saknas: readonly Dockdel[]; readonly matt: Filmatt };
