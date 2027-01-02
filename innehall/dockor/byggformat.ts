// Dockbyggets format: vad dockan byggs av, stegen och filerna. Ren kod utan importer, så att webbläsaren får läsa den.

/** yta är en färdig yta utan leder, underlag är personens bilder och film. I databasen: surface och inputs. */
export type Byggkalla = 'yta' | 'underlag';

/** Stegen i den ordning de körs. Varje steg ger en fil. */
export const BYGGSTEG = ['kropp', 'mun', 'tal', 'slut'] as const;
export type Byggsteg = (typeof BYGGSTEG)[number];
/** `docka` är den tvättade dockan och de lätta filerna, och `prov` rörelseprovet. De hör till versionen som bygget blir. */
export type Byggfilslag = 'yta' | 'vy' | 'matning' | Byggsteg | 'docka' | 'prov';

type Filkrav = { readonly filslag: 'dockor' | 'personer' | 'rorelser'; readonly filtyper: readonly string[]; readonly vy: boolean; readonly valbar: boolean };
const TREDE: Filkrav = { filslag: 'dockor', filtyper: ['model/gltf-binary'], vy: false, valbar: false };

/**
 * Det enda stället som räknar upp slagen: databasen prövar bara formen. `filslag` är slaget i filregistret, `vy` säger om raden
 * ska ha en vinkel, och `valbar` om en människa väljer bland flera. En vy och en mätning är alltid en persons. En `docka` och ett `prov`
 * står här för raderingens skull: blir det ingen version är raden i bygget det enda som säger vems filen är.
 */
export const BYGGFILER: Readonly<Record<Byggfilslag, Filkrav>> = {
  yta: { ...TREDE, valbar: true },
  vy: { filslag: 'personer', filtyper: ['image/png', 'image/jpeg', 'image/webp'], vy: true, valbar: true },
  matning: { filslag: 'personer', filtyper: ['application/json'], vy: false, valbar: false },
  kropp: TREDE,
  mun: TREDE,
  tal: TREDE,
  slut: TREDE,
  docka: TREDE,
  prov: { filslag: 'rorelser', filtyper: ['application/gzip'], vy: false, valbar: false },
};

export type Byggfil = {
  readonly id: string;
  readonly slag: Byggfilslag;
  /** Vinkeln. Null för allt utom en vy. */
  readonly vy: string | null;
  readonly filId: string;
  /** Null för en uppladdad fil. */
  readonly jobbId: string | null;
  readonly skapad: Date;
  readonly vald: boolean;
};

export type Bygge = {
  readonly id: string;
  readonly dealerId: string;
  /** Dealerns person när bygget startade. Null om den saknades, också när dealern har fått sin person senare. */
  readonly personId: string | null;
  readonly kalla: Byggkalla;
  readonly riggId: string;
  readonly handprofil: string;
  readonly skapad: Date;
  readonly stangt: Date | null;
  /** Den nyaste först. */
  readonly filer: readonly Byggfil[];
};

/** Samma form som i databasen. Vilka vinklar som finns prövas inte här. */
const VINKEL = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** Varje brist är en mening, och en tom lista betyder godkänt. */
export function provaByggfil({ slag, vy }: { readonly slag: unknown; readonly vy: unknown }): readonly string[] {
  if (typeof slag !== 'string' || !Object.hasOwn(BYGGFILER, slag)) return ['Filen: slaget finns inte.'];
  if (!BYGGFILER[slag as Byggfilslag].vy) return vy === null ? [] : ['Filen: bara en vy har en vinkel.'];
  if (vy === null || vy === undefined) return ['Filen: vinkeln saknas.'];
  return typeof vy === 'string' && VINKEL.test(vy) ? [] : ['Filen: vinkeln ska vara 1 till 40 små bokstäver a till z, siffror och bindestreck.'];
}

/** Den valda för yta och vy, annars den senaste. Null när ingen finns, och när ingen är vald fast slaget är valbart. */
export function gallandeFil(filer: readonly Byggfil[], slag: Byggfilslag, vy: string | null = null): Byggfil | null {
  const mojliga = filer.filter((fil) => fil.slag === slag && fil.vy === vy && (fil.vald || !BYGGFILER[slag].valbar));
  return mojliga.reduce<Byggfil | null>((senast, fil) => (senast === null || fil.skapad > senast.skapad ? fil : senast), null);
}
