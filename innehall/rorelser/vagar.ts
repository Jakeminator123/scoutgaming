// Vilka vägar som ger något när en dealer saknar ett klipp på kartan. Regeln står bara här, så att skärmen, rutten och jobbet
// aldrig svarar olika.
//
// Ren räkning på enkla värden: inga frågor, inga filer och inga skärmtexter. Skärmen gör koderna till ord. Räkna fram prövas av
// servern i rakna-fram.ts, och dess svar kommer in som `framrakning`.

/** `gor-klar` bakar en rörelse som finns. De andra tre ger en ny. */
export type Vag = 'gor-klar' | 'rakna-fram' | 'ladda-upp-rorelse' | 'ladda-upp-film';

export type Skal =
  /** Dockan går inte att göra rörelser för, till exempel för att den tunga filen saknas. */
  | 'gar-inte-att-gora'
  /** Hand 3 och 4: dealern står kvar, och visningen gör resten. */
  | 'star-kvar'
  /** Ingen rörelse har samma handling, plats och ankare. */
  | 'ingen-kalla'
  | 'nar-inte'
  /** Källans spår gick inte att läsa, så ingen vet om den når. */
  | 'sparen-saknas'
  /** Bakningen kan bara visa ett kort i taget. */
  | 'saker-pa-bordet'
  | 'kommer-senare';

/** En rörelses id och version i databasen. */
export type Kalla = { readonly id: string; readonly version: number };
export type Framrakning = { readonly lage: 'gar'; readonly ur: Kalla } | { readonly lage: 'gar-inte'; readonly skal: Skal };

export type Hal = {
  readonly slag: 'docka' | 'film';
  readonly hand: number | null;
  /** Dockans läge, som lasRorelselage ger det. */
  readonly kanGoras: boolean;
  /** Rörelsen på kortet, om det finns en. */
  readonly rorelse: (Kalla & { readonly bakad: boolean }) | null;
  /** Serverns svar. Null när det inte fanns någon källa att pröva. */
  readonly framrakning: Framrakning | null;
};
export type Vagsvar = {
  /** `ur` är rörelsen som vägen utgår från. Null för en uppladdning. */
  readonly vagar: readonly { readonly vag: Vag; readonly ur: Kalla | null }[];
  readonly stangda: readonly { readonly vag: Vag; readonly skal: Skal }[];
};

const DOCKANS: readonly Vag[] = ['gor-klar', 'rakna-fram', 'ladda-upp-rorelse'];

/** Delade händer i hand 3 och 4 får ingen egen rörelse. */
export const starKvar = (hand: number | null): boolean => hand !== null && hand > 2;

/** En väg står antingen som öppen eller som stängd, aldrig båda. En som inte gäller alls står ingenstans. */
export function vagarna({ slag, hand, kanGoras, rorelse, framrakning }: Hal): Vagsvar {
  const stang = (skal: Skal): Vagsvar => ({ vagar: [], stangda: DOCKANS.map((vag) => ({ vag, skal })) });
  if (slag === 'film') return { vagar: [{ vag: 'ladda-upp-film', ur: null }], stangda: [] };
  // En bakad rörelse är inget hål, också på en docka som inte går att göra fler för.
  if (rorelse?.bakad) return { vagar: [], stangda: [] };
  if (!kanGoras) return stang('gar-inte-att-gora');
  if (starKvar(hand)) return stang('star-kvar');
  if (rorelse) return { vagar: [{ vag: 'gor-klar', ur: { id: rorelse.id, version: rorelse.version } }], stangda: [] };

  const uppladdning = { vag: 'ladda-upp-rorelse', skal: 'kommer-senare' } as const;
  if (framrakning?.lage === 'gar') {
    const { id, version } = framrakning.ur;
    return { vagar: [{ vag: 'rakna-fram', ur: { id, version } }], stangda: [uppladdning] };
  }
  return { vagar: [], stangda: [{ vag: 'rakna-fram', skal: framrakning?.skal ?? 'ingen-kalla' }, uppladdning] };
}
