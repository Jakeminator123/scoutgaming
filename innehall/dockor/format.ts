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
