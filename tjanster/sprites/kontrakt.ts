// Frågan som spelservern ställer till Sprites, och svaret den får. Ren kod utan Node, så att spelservern kan läsa samma fil.
//
// Frågan säger bara det som alla vid bordet redan ser. Den bär aldrig skon, det dolda kortet, saldot, ett namn eller ett
// konto: spelaren är en plats. Ett fält som inte står här nekas, så ingenting sådant kan följa med av misstag.
// Svaret är ett förslag. Det avgör aldrig kort, utfall eller pengar, och ett svar som saknas betyder att dealern är tyst.

/** Samma ord som i spel/blackjack/kontrakt/onskan.ts, som äger dem. Provet i prov/kontrakt.test.ts faller när de skiljer sig. */
export const STAMNINGAR = ['lugn', 'glad', 'lekfull', 'allvarlig'] as const;
export type Stamning = (typeof STAMNINGAR)[number];

/** Det som hände vid bordet. Vid chatt har spelaren skrivit något, och resten är sådant som alla redan har sett. */
export const HANDELSER = ['chatt', 'satt_sig', 'vann', 'forlorade', 'lika'] as const;
export type Handelse = (typeof HANDELSER)[number];

/** Längsta text från spelaren och från dealern, i tecken, och största kropp i ett anrop, i byte. */
export const LANGSTA_FRAGA = 500;
export const LANGSTA_SVAR = 300;
export const STORSTA_KROPP = 4096;

export type Fraga = {
  /** Spelserverns namn på bordet. Det håller isär minnet mellan bord och behöver inte vara bordets riktiga id. */
  readonly bord: string;
  /** Dealern som ska svara. Samma namn som dealerns mapp med klipp på disken. */
  readonly dealer: string;
  /** Spelarens plats vid bordet, 0 till 6. */
  readonly plats: number;
  readonly handelse: Handelse;
  /** Det spelaren skrev. Finns vid chatt och aldrig annars. */
  readonly text?: string;
};

export type Svar = {
  /** Det dealern säger. */
  readonly text: string;
  /** Stämningen dealern önskar. Spelservern får lämna den vidare som en önskan, aldrig som ett krav. */
  readonly stamning?: Stamning;
  /** Vägar till färdiga filer hos Sprites, se lasFilvag. Den som lämnar dem vidare sätter maskinens publika adress framför. */
  readonly ljud?: string;
  readonly mun?: string;
  readonly klipp?: string;
};

export type Provat<T> = { readonly ok: true; readonly varde: T } | { readonly ok: false; readonly fel: string };

// Filerna --------------------------------------------------------------------------------------------------------

/** Mapparna som webbläsaren får hämta färdiga filer ur, och filtyperna i var och en. Minnet och chatten lämnas aldrig ut. */
export const FILTYPER = {
  klipp: { '.mp4': 'video/mp4', '.webm': 'video/webm' },
  tal: { '.mp3': 'audio/mpeg' },
  mun: { '.json': 'application/json; charset=utf-8', '.mp4': 'video/mp4', '.webm': 'video/webm' },
} as const satisfies Readonly<Record<string, Readonly<Record<string, string>>>>;
export type Filmapp = keyof typeof FILTYPER;

const NAMN = '[a-z0-9][a-z0-9_-]{0,63}';
const FILVAG = new RegExp(`^/filer/(${Object.keys(FILTYPER).join('|')})/((?:${NAMN}/){0,2}${NAMN}(\\.[a-z0-9]{2,4}))$`);

/**
 * Läser vägen till en färdig fil: /filer/<mapp>/<högst två undermappar>/<fil>. Namnen har bara små bokstäver, siffror, streck
 * och understreck, så varken punkter, procenttecken eller bakstreck kommer igenom. Null för allt annat och för en okänd filtyp.
 */
export function lasFilvag(vag: string): { mapp: Filmapp; delar: string[]; typ: string } | null {
  const [, mapp, resten, filslut] = FILVAG.exec(vag) ?? [];
  const typ = (FILTYPER[mapp as Filmapp] as Readonly<Record<string, string>> | undefined)?.[filslut ?? ''];
  return mapp && resten && typ ? { mapp: mapp as Filmapp, delar: resten.split('/'), typ } : null;
}

// Prövarna -------------------------------------------------------------------------------------------------------

const nej = (fel: string): { ok: false; fel: string } => ({ ok: false, fel });

/** Posten med precis de fält som får finnas, eller felet. */
function post(varde: unknown, falt: readonly string[]): Record<string, unknown> | string {
  if (typeof varde !== 'object' || varde === null || Array.isArray(varde)) return 'Inte ett objekt.';
  const okant = Object.keys(varde).find((namn) => !falt.includes(namn));
  return okant === undefined ? (varde as Record<string, unknown>) : `Okänt fält: ${okant.slice(0, 40)}.`;
}

/** En rad text utan styrtecken, högst så lång som taket säger. */
const arText = (varde: unknown, langst: number): varde is string =>
  typeof varde === 'string' && varde.trim().length > 0 && varde.length <= langst && !/\p{Cc}/u.test(varde);

/** Prövar frågan från spelservern. Det som kommer tillbaka har bara kontraktets fält. */
export function provaFraga(varde: unknown): Provat<Fraga> {
  const fraga = post(varde, ['bord', 'dealer', 'plats', 'handelse', 'text']);
  if (typeof fraga === 'string') return nej(fraga);
  const { bord, dealer, plats, handelse, text } = fraga;
  if (typeof bord !== 'string' || !/^[a-z0-9-]{1,64}$/.test(bord)) return nej('bord ska vara 1 till 64 små bokstäver, siffror och streck.');
  if (typeof dealer !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(dealer)) return nej('dealer ska vara 1 till 40 små bokstäver, siffror och streck.');
  if (typeof plats !== 'number' || !Number.isInteger(plats) || plats < 0 || plats > 6) return nej('plats ska vara ett heltal från 0 till 6.');
  if (!HANDELSER.includes(handelse as Handelse)) return nej(`handelse ska vara en av: ${HANDELSER.join(', ')}.`);
  if (handelse !== 'chatt') return text === undefined ? { ok: true, varde: { bord, dealer, plats, handelse: handelse as Handelse } } : nej('text finns bara vid chatt.');
  if (!arText(text, LANGSTA_FRAGA)) return nej(`text ska vara en rad med 1 till ${LANGSTA_FRAGA} tecken.`);
  return { ok: true, varde: { bord, dealer, plats, handelse, text } };
}

/** Prövar svaret från Sprites. Spelservern prövar det den får, och Sprites det den skickar. */
export function provaSvar(varde: unknown): Provat<Svar> {
  const svar = post(varde, ['text', 'stamning', 'ljud', 'mun', 'klipp']);
  if (typeof svar === 'string') return nej(svar);
  const { text, stamning } = svar;
  if (!arText(text, LANGSTA_SVAR)) return nej(`text ska vara en rad med 1 till ${LANGSTA_SVAR} tecken.`);
  if (stamning !== undefined && !STAMNINGAR.includes(stamning as Stamning)) return nej(`stamning ska vara en av: ${STAMNINGAR.join(', ')}.`);
  const filer: { ljud?: string; mun?: string; klipp?: string } = {};
  for (const [falt, mapp] of [['ljud', 'tal'], ['mun', 'mun'], ['klipp', 'klipp']] as const) {
    const vag = svar[falt];
    if (vag === undefined) continue;
    if (typeof vag !== 'string' || lasFilvag(vag)?.mapp !== mapp) return nej(`${falt} ska vara vägen till en färdig fil under /filer/${mapp}/.`);
    filer[falt] = vag;
  }
  return { ok: true, varde: { text, ...(stamning === undefined ? {} : { stamning: stamning as Stamning }), ...filer } };
}
