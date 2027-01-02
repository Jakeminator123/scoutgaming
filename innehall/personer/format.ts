// Personen bakom en dealer: samtyckets två ändamål, personens lägen, kortet i listan och svaren om raderingen. Ren kod, också för
// skärmen.

/** Vad personen säger ja till. leverantor gäller bara så länge bygga-och-visa gäller. */
export const SAMTYCKEN = ['bygga-och-visa', 'leverantor'] as const;
export type Samtycke = (typeof SAMTYCKEN)[number];

/** Databasens ord. Läget går bara framåt: aktiv, raderas, raderad. */
export const PERSONLAGEN = ['active', 'erasing', 'erased'] as const;
export type Personlage = (typeof PERSONLAGEN)[number];

/**
 * Läget på personens kort i studion. Orden hör till skärmen. klar betyder att kravPerson ger ett bevis för att bygga, och
 * bevis-saknas att ja:et är lämnat men saknar sin fil.
 */
export const KORTLAGEN = ['samtycke-saknas', 'bevis-saknas', 'klar', 'raderas', 'raderad'] as const;
export type Kortlage = (typeof KORTLAGEN)[number];

/**
 * Läget för personens andra ja, att skicka till en leverantör. galler betyder att kravPerson ger ett bevis för leverantor.
 * raknas-inte är ett ja som är lämnat men gäller ett utkast av texten, saknar sin fil eller saknar ett första ja som gäller.
 * inte-lamnat är också ett återkallat ja, och varje ja hos den som raderas eller är raderad.
 */
export const LEVERANTORSLAGEN = ['inte-lamnat', 'raknas-inte', 'galler'] as const;
export type Leverantorslage = (typeof LEVERANTORSLAGEN)[number];

/** En person i listan. En raderad har inget namn: databasen har bytt det mot samma ord för alla. */
export type Personkort = { readonly id: string; readonly namn: string | null; readonly lage: Kortlage; readonly leverantor: Leverantorslage };

/** Det som rutan visar före en radering. */
export type Raderingsfoljd = {
  readonly lage: Personlage;
  /** Filerna som inte är borta än, också de publika. */
  readonly filer: number;
  readonly dealrar: number;
  /** Jobben som är köade eller pågår, utom raderingen själv. */
  readonly jobb: number;
  /** En summa av det som raderas. Den skickas med trycket, så att en ändrad plan nekas. Den bär inget namn. */
  readonly kvitto: string;
};

/**
 * Spelen på personens scener, hos alla bolag, också de som bara har visat en annan dealer där: spelet kan ha fått scenens namn.
 * Raderingen byter namn och adress på varje sådant spel. Bara för Scouts utvecklare: svaret bär andra bolags spelnamn, och de kan
 * bära personens namn.
 */
export type Raderingsspel = {
  /** Spelen som visar personen nu. De pausas. */
  readonly pausas: number;
  /** Scouts eget först, sedan bolagen i namnordning. Bara bolag med ett sådant spel. */
  readonly bolag: readonly {
    readonly id: string;
    readonly namn: string;
    readonly eget: boolean;
    /** I namnordning. visas är falskt när spelet visar en annan dealer eller är borttaget. */
    readonly spel: readonly { readonly id: string; readonly namn: string; readonly visas: boolean }[];
  }[];
};

/** Vad som är kvar av en radering. Är klar sant är alla tal noll och namnen tömda. */
export type Raderingslage = {
  readonly klar: boolean;
  readonly filer: number;
  /** Tillstånd att ladda upp som kan ge en fil till. */
  readonly tillstand: number;
  /** Köp som leverantören inte har raderat. */
  readonly kop: number;
  readonly jobb: number;
  /** Mappar på en arbetares disk som inte är tömda. */
  readonly mappar: number;
};
