// Formerna som spelservern och Sprites talar med. Ren kod utan Node, så att spelservern kan läsa samma fil.
//
// Sprites läser bara: ingen form här kan ändra något i spelet, be om ett kort, en insats eller ett utfall, eller få
// spelservern att vänta. Ett svar är ett förslag, och ett svar som saknas eller kommer sent betyder att dealern är tyst.
//
// Bordsbilden visar vilka som spelar, med visningsnamn, saldo och insats, korten som har visats på skärmen och en kort
// historik. Aldrig det dolda kortet, skon, ett kort som inte har visats, ett konto, en e-postadress, ett riktigt namn, en
// adress eller något om en betalning. Ett fält som inte står här nekas, så ingenting sådant kan följa med av misstag.
//
// Överst står frågan och svaret på vägen /fraga, den enda som servern har än. Den frågan bär varken namn eller saldo:
// spelaren är en plats. Bordsbilden, samtalet, tystnaden, avslaget och glömskan står nederst.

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

/** Posten med precis de fält som får finnas, eller felet. `vag` är postens plats i formen, tom för hela formen. */
function post(varde: unknown, falt: readonly string[], vag = ''): Record<string, unknown> | string {
  if (typeof varde !== 'object' || varde === null || Array.isArray(varde)) return vag ? `${vag} ska vara ett objekt.` : 'Inte ett objekt.';
  const okant = Object.keys(varde).find((namn) => !falt.includes(namn));
  return okant === undefined ? (varde as Record<string, unknown>) : `Okänt fält: ${vag && `${vag}.`}${okant.slice(0, 40)}.`;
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

// Bordsbilden ----------------------------------------------------------------------------------------------------
//
// Formerna härifrån och ned tar servern inte emot än. Varje id är ett uuid, så att varken ett namn eller en adress ryms i det.
// Varje belopp är ett heltal i valutans minsta enhet.

/** Samma språk som Sprak i spel/blackjack/kontrakt/granser.ts. Dealern svarar på bordets språk. */
export const SPRAK = ['sv', 'en'] as const;
export type Sprak = (typeof SPRAK)[number];

/** Det bordet gör, så som spelarna ser det på skärmen. Först i dealerns tur får dealern ha mer än ett kort. */
export const FASER = ['insatser', 'giv', 'forsakring', 'spelarens_tur', 'dealerns_tur', 'avgjord'] as const;
export type Fas = (typeof FASER)[number];

/** Spelserverns besked om en hand. Sprites räknar aldrig fram det. */
export const UTFALL = ['vann', 'forlorade', 'lika', 'blackjack'] as const;
export type Utfall = (typeof UTFALL)[number];

export const VALORER = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
export const FARGER = ['♠', '♥', '♦', '♣'] as const;
/** Ett öppet kort, till exempel 10♥. Det har ingen plats för kortets nummer i skon. */
export type Kort = `${(typeof VALORER)[number]}${(typeof FARGER)[number]}`;

/** Flest kort på en hand, med åtta lekar. */
const FLEST_KORT = 21;

/** Längsta visningsnamn, i tecken. En emoji räknas som ett, precis som i grund/konton. */
export const LANGSTA_NAMN = 40;
/** Flest avgjorda händer i en spelares historik. Den är en kort minnesbild, aldrig en logg. */
export const FLEST_I_HISTORIKEN = 10;
/** Största bordsbild med historiken, i byte. Varje bild som prövaren godtar ryms, och lasJson nekar en större kropp. Allt annat får vara STORSTA_KROPP. */
export const STORSTA_BILD = 32_768;

/** Bordet som en bild eller en fråga gäller. Ett bord hör till ett bolag och har en dealer åt gången. */
export type Bordet = { readonly bolag: string; readonly bord: string; readonly dealer: string };

export type Hand = {
  /** 1 till 4. En delad plats har flera händer. */
  readonly nr: number;
  /** Korten som har visats, minst ett. En hand utan visade kort är inte med. */
  readonly kort: readonly Kort[];
  /** Finns på varje hand när rundan är avgjord, och aldrig annars. */
  readonly utfall?: Utfall;
};

/** En hand som är avgjord. insats är allt som satsades på den, och netto det som kom tillbaka minus insatsen. */
export type AvgjordHand = { readonly runda: string; readonly utfall: Utfall; readonly insats: number; readonly netto: number };

/**
 * Det spelservern minns om spelaren hos den här dealern i det här bolaget. En hand hos ett annat bolag är aldrig med, för en
 * dealer kan sitta hos flera och Scouts spelare får spela hos alla. Spelservern räknar fram den, och Sprites läser den bara.
 * När spelservern skickar en glömska börjar den om historiken, sittningen också: ingen senare bild bär en äldre hand.
 */
export type Historik = {
  /** De senaste avgjorda händerna, nyast först. Den pågående rundan är med först när den är avgjord. */
  readonly senaste: readonly AvgjordHand[];
  /**
   * Antalet av samma händer sedan spelaren satte sig, och deras netto. De nyaste står i senaste. En hand räknas in först när
   * rundan är avgjord och har visats, precis som i saldot: annars avslöjar summan det dolda kortet.
   */
  readonly sittning: { readonly hander: number; readonly netto: number };
};

export type Plats = {
  /** 0 till 6. */
  readonly plats: number;
  /**
   * Spelarens referens: 64 tecken som spelservern räknar ur kontots id med en egen hemlighet. Den är densamma vid alla bord,
   * hos alla dealers och i alla bolag, annars går spelaren inte att glömma. Minnet knyts till den, aldrig till namnet. Den som
   * har flera platser har samma referens, namn, saldo och historik på var och en.
   */
  readonly spelare: string;
  /** Namnet som bordet visar, det som spelaren själv har valt. En e-postadress maskeras av spelservern, se liknarEpost. */
  readonly namn: string;
  /** Saldot som spelaren ser det just nu. Ett utfall räknas in först när det har visats, annars avslöjar saldot det. */
  readonly saldo: number;
  /** Det som ligger på platsen i rundan, så som bordet visar det. 0 innan spelaren har satsat. */
  readonly insats: number;
  readonly hander: readonly Hand[];
  readonly historik: Historik;
};

/** Bordet så som det syns. Spelservern skickar den utan att vänta på svaret, som är Klart eller Avslag. */
export type Bordsbild = Bordet & {
  /** Ökar för varje bild av bordet, också när spelservern har startat om. */
  readonly version: number;
  /** Null medan insatserna är öppna. */
  readonly runda: string | null;
  readonly fas: Fas;
  readonly sprak: Sprak;
  /** Tre stora bokstäver, till exempel SEK. */
  readonly valuta: string;
  /** Tiderna är Unix-ms på spelserverns klocka. */
  readonly skickad: number;
  /** Då allt i bilden hade visats på skärmen, det sista kortet också. Aldrig efter skickad: ett kort som inte har visats skickas inte. */
  readonly synligFran: number;
  /** Då fasen tar slut. Null när den inte har någon nedräkning. */
  readonly slut: number | null;
  /** Platsen som väljer. Bara i spelarens tur. */
  readonly tur: number | null;
  /** Dealerns öppna kort. Ligger ett kort med baksidan upp är det inte med, och inte nämnt. */
  readonly dealerkort: readonly Kort[];
  /** Platserna som har en spelare. */
  readonly platser: readonly Plats[];
};

/** Avbryter en prövning med meningen som anroparen får. Den lämnar aldrig filen, se provare. */
class Formfel extends Error {}

/** En prövare av en läsning som kastar Formfel. Läsningen bygger ett nytt värde, så bara kontraktets fält följer med. */
const provare = <T>(las: (varde: unknown) => T) => (varde: unknown): Provat<T> => {
  try {
    return { ok: true, varde: las(varde) };
  } catch (fel) {
    if (fel instanceof Formfel) return nej(fel.message);
    throw fel;
  }
};

function krav(ok: boolean, fel: string): asserts ok {
  if (!ok) throw new Formfel(fel);
}
function falten(varde: unknown, falt: readonly string[], vag?: string): Record<string, unknown> {
  const delen = post(varde, falt, vag);
  if (typeof delen === 'string') throw new Formfel(delen);
  return delen;
}
function ettId(varde: unknown, vag: string): string {
  krav(typeof varde === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(varde), `${vag} ska vara ett uuid med små bokstäver.`);
  return varde;
}
function referens(varde: unknown, vag: string): string {
  krav(typeof varde === 'string' && /^[0-9a-f]{64}$/.test(varde), `${vag} ska vara spelarens referens: 64 tecken, 0 till 9 och a till f.`);
  return varde;
}
function heltal(varde: unknown, vag: string, minst = 0, hogst = Number.MAX_SAFE_INTEGER): number {
  const spann = (minst === Number.MIN_SAFE_INTEGER ? '' : ` från ${minst}`) + (hogst === Number.MAX_SAFE_INTEGER ? '' : ` till ${hogst}`);
  krav(typeof varde === 'number' && Number.isSafeInteger(varde) && varde >= minst && varde <= hogst, `${vag} ska vara ett heltal${spann}.`);
  return varde;
}
function ettAv<T extends string>(varde: unknown, lista: readonly T[], vag: string): T {
  krav(lista.includes(varde as T), `${vag} ska vara en av: ${lista.join(', ')}.`);
  return varde as T;
}
function listan<T>(varde: unknown, las: (del: unknown, vag: string) => T, vag: string, hogst: number): T[] {
  krav(Array.isArray(varde) && varde.length <= hogst, `${vag} ska vara en lista med högst ${hogst}.`);
  return Array.from(varde as unknown[], (del, nr) => las(del, `${vag}[${nr}]`));
}
/** En rad som går att visa: inga styrtecken, radbrytare, halva tecken eller tecken som vänder textens riktning. */
function rad(varde: unknown, vag: string, langst: number): string {
  krav(
    arText(varde, langst) && !/[\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(varde),
    `${vag} ska vara en rad med 1 till ${langst} tecken, utan styrtecken.`,
  );
  return varde;
}
const unika = (varden: readonly number[]): boolean => new Set(varden).size === varden.length;

/** Tecknen som visningsnamn() i grund/konton/visningsnamn.ts nekar. Den äger regeln, och ett prov faller när de skiljer sig. */
const FORBJUDET_I_NAMN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/u;

/** Sant när namnet har ett @ följt av en domän. Spelservern maskerar då namnet innan bilden skickas, domänen också. */
export const liknarEpost = (namn: string): boolean => /@\s*[^\s@]+[.。][^\s@]/u.test(namn.normalize('NFKC'));

function visningsnamnet(varde: unknown, vag: string): string {
  krav(
    typeof varde === 'string' && varde.trim() !== '' && [...varde].length <= LANGSTA_NAMN && !FORBJUDET_I_NAMN.test(varde),
    `${vag} ska vara en rad med 1 till ${LANGSTA_NAMN} tecken, utan styrtecken.`,
  );
  krav(!liknarEpost(varde), `${vag} är en e-postadress och ska maskeras först.`);
  return varde;
}

const KORTETS_FORM = new RegExp(`^(?:${VALORER.join('|')})[${FARGER.join('')}]$`, 'u');
function kortet(varde: unknown, vag: string): Kort {
  krav(typeof varde === 'string' && KORTETS_FORM.test(varde), `${vag} ska vara ett öppet kort, till exempel 10♥.`);
  return varde as Kort;
}

function handen(varde: unknown, vag: string, avgjord: boolean): Hand {
  const { nr, kort, utfall } = falten(varde, ['nr', 'kort', 'utfall'], vag);
  const korten = listan(kort, kortet, `${vag}.kort`, FLEST_KORT);
  krav(korten.length > 0, `${vag}.kort är tom: en hand utan visade kort är inte med.`);
  krav(avgjord || utfall === undefined, `${vag}.utfall finns bara när rundan är avgjord.`);
  return { nr: heltal(nr, `${vag}.nr`, 1, 4), kort: korten, ...(avgjord ? { utfall: ettAv(utfall, UTFALL, `${vag}.utfall`) } : {}) };
}

function avgjordHand(varde: unknown, vag: string): AvgjordHand {
  const hand = falten(varde, ['runda', 'utfall', 'insats', 'netto'], vag);
  const insats = heltal(hand.insats, `${vag}.insats`);
  const netto = heltal(hand.netto, `${vag}.netto`, Number.MIN_SAFE_INTEGER);
  krav(netto + insats >= 0, `${vag}.netto får inte vara en större förlust än insatsen.`);
  return { runda: ettId(hand.runda, `${vag}.runda`), utfall: ettAv(hand.utfall, UTFALL, `${vag}.utfall`), insats, netto };
}

function historiken(varde: unknown, vag: string): Historik {
  const { senaste, sittning } = falten(varde, ['senaste', 'sittning'], vag);
  const summan = falten(sittning, ['hander', 'netto'], `${vag}.sittning`);
  const rader = listan(senaste, avgjordHand, `${vag}.senaste`, FLEST_I_HISTORIKEN);
  const hander = heltal(summan.hander, `${vag}.sittning.hander`);
  const netto = heltal(summan.netto, `${vag}.sittning.netto`, Number.MIN_SAFE_INTEGER);
  // Ryms sittningen i senaste går summan att räkna efter, och då syns en hand som räknades in för tidigt.
  krav(hander <= rader.length || rader.length === FLEST_I_HISTORIKEN, `${vag}.sittning har en hand som saknas i senaste.`);
  krav(
    hander > rader.length || netto === rader.slice(0, hander).reduce((summa, hand) => summa + hand.netto, 0),
    `${vag}.sittning.netto är inte summan av sittningens händer i senaste.`,
  );
  return { senaste: rader, sittning: { hander, netto } };
}

function platsen(varde: unknown, vag: string, avgjord: boolean): Plats {
  const { plats, spelare, namn, saldo, insats, hander, historik } = falten(varde, ['plats', 'spelare', 'namn', 'saldo', 'insats', 'hander', 'historik'], vag);
  const handerna = listan(hander, (hand, handensVag) => handen(hand, handensVag, avgjord), `${vag}.hander`, 4);
  krav(unika(handerna.map(({ nr }) => nr)), `${vag}.hander har samma nr två gånger.`);
  return {
    plats: heltal(plats, `${vag}.plats`, 0, 6), spelare: referens(spelare, `${vag}.spelare`), namn: visningsnamnet(namn, `${vag}.namn`),
    saldo: heltal(saldo, `${vag}.saldo`), insats: heltal(insats, `${vag}.insats`), hander: handerna, historik: historiken(historik, `${vag}.historik`),
  };
}

/** Sant när varje spelare har samma namn, saldo och historik på alla sina platser. */
function sammaUppgifter(platser: readonly Plats[]): boolean {
  const sedda = new Map<string, string>();
  return platser.every(({ spelare, namn, saldo, historik }) => {
    const uppgifter = JSON.stringify([namn, saldo, historik]);
    const forra = sedda.get(spelare) ?? uppgifter;
    sedda.set(spelare, forra);
    return forra === uppgifter;
  });
}

const bordet = ({ bolag, bord, dealer }: Record<string, unknown>): Bordet =>
  ({ bolag: ettId(bolag, 'bolag'), bord: ettId(bord, 'bord'), dealer: ettId(dealer, 'dealer') });

/** Prövar bordsbilden. Den som skickar prövar den också, så att inget mer än kontraktets fält lämnar spelservern. */
export const provaBordsbild = provare((varde): Bordsbild => {
  const bild = falten(varde, [
    'bolag', 'bord', 'dealer', 'version', 'runda', 'fas', 'sprak', 'valuta', 'skickad', 'synligFran', 'slut', 'tur', 'dealerkort', 'platser',
  ]);
  const fas = ettAv(bild.fas, FASER, 'fas');
  const insatser = fas === 'insatser';
  const avgjord = fas === 'avgjord';
  const runda = bild.runda === null ? null : ettId(bild.runda, 'runda');
  const valuta = bild.valuta;
  const skickad = heltal(bild.skickad, 'skickad', 1);
  const synligFran = heltal(bild.synligFran, 'synligFran', 1);
  const slut = bild.slut === null ? null : heltal(bild.slut, 'slut', 1);
  const tur = bild.tur === null ? null : heltal(bild.tur, 'tur', 0, 6);
  const dealerkort = listan(bild.dealerkort, kortet, 'dealerkort', FLEST_KORT);
  const platser = listan(bild.platser, (plats, vag) => platsen(plats, vag, avgjord), 'platser', 7);

  krav(typeof valuta === 'string' && /^[A-Z]{3}$/.test(valuta), 'valuta ska vara tre stora bokstäver, till exempel SEK.');
  krav(synligFran <= skickad, 'synligFran får inte vara efter skickad: ett kort som inte har visats skickas aldrig.');
  krav(slut === null || slut >= synligFran, 'slut får inte vara före synligFran.');
  krav(insatser === (runda === null), 'runda är null medan insatserna är öppna, och aldrig annars.');
  krav(!insatser || (dealerkort.length === 0 && platser.every(({ hander }) => hander.length === 0)), 'Inga kort finns medan insatserna är öppna.');
  krav(fas === 'dealerns_tur' || avgjord || dealerkort.length <= 1, 'dealerkort har högst ett kort före dealerns tur.');
  krav(
    avgjord || !platser.some(({ historik }) => historik.senaste.some((hand) => hand.runda === runda)),
    'historik har den pågående rundan innan den är avgjord: utfallet avslöjar det dolda kortet.',
  );
  krav(unika(platser.map(({ plats }) => plats)), 'platser har samma plats två gånger.');
  krav(sammaUppgifter(platser), 'platser har olika namn, saldo eller historik för samma spelare.');
  krav(tur === null || fas === 'spelarens_tur', 'tur finns bara i spelarens tur.');
  krav(tur === null || platser.some(({ plats, hander }) => plats === tur && hander.length > 0), 'tur ska vara en plats med en hand.');
  return {
    ...bordet(bild), version: heltal(bild.version, 'version'), runda, fas, sprak: ettAv(bild.sprak, SPRAK, 'sprak'), valuta,
    skickad, synligFran, slut, tur, dealerkort, platser,
  };
});

// Samtalet -------------------------------------------------------------------------------------------------------

/** Längsta talfönster, i ms. Ett senare svar handlar om något som bordet redan har lämnat. */
export const LANGSTA_TALFONSTER_MS = 30_000;
/**
 * Så länge sparar Sprites svaret under frågans id, i ms från det att frågan kom fram, också över en omstart, och aldrig längre.
 * Det är långt över fönstret och resan, så att en fråga som har fastnat på vägen inte köps en gång till.
 *
 * Det sparade svaret är inte ett minne: det lämnas bara ut till samma fråga, och dealern läser det aldrig när den svarar på en
 * annan. Orden kan nämna spelarens saldo, så GlomHosDealer och GlomSpelaren raderar det genast. Bara id:t står då kvar tiden ut,
 * för det säger inget om spelaren, och frågan får tystnaden fel.
 */
export const SVARET_SPARAS_MS = 600_000;

/** Det en spelare skriver till dealern. En spelare som inte sitter vid bordet i bilden får inget svar. */
export type Samtalsfraga = Bordet & {
  /**
   * Frågans id: ett nytt uuid för varje fråga, gjort av spelservern och aldrig av webbläsaren. Bryts anropet får spelservern
   * skicka precis samma fråga igen med samma id, så länge talfönstret är öppet. Sprites ger då samma svar, också när det första
   * svaret fortfarande skrivs, och köper eller antecknar ingenting en gång till. Kommer id:t med en annan fråga blir det
   * tystnaden fel, aldrig det första svaret: det kan vara en annan spelares.
   */
  readonly id: string;
  /** Referensen i bordsbilden. */
  readonly spelare: string;
  /** Versionen av bilden som var på skärmen när spelaren skrev. Språket står i den bilden, i sprak, och inte här. */
  readonly version: number;
  /** Den utlagda versionen av spelet som bordet körde då, samma tal som spelversion i grund/spelbord. */
  readonly spelversion: number;
  /**
   * Talfönstret: så många ms efter frågan får svaret senast börja sägas. Det är en tid från frågan och inte ett klockslag, för
   * då behöver de två klockorna inte gå lika. Spelservern räknar från det att den ställde frågan första gången, och Sprites från
   * det att den kom fram. Sprites ser därför fönstret stänga lite senare, och spelserverns räkning avgör, se svaretGaller. När
   * fönstret har stängt slutar Sprites arbeta med frågan.
   */
  readonly talaInomMs: number;
  /** Spelarens egna ord. De kan vara personliga, så de loggas aldrig. */
  readonly text: string;
};

/**
 * Dealerns svar. Det går bara till den som frågade, och säger aldrig något om en annan spelares saldo eller historik. Är
 * dealern tyst kommer i stället Tystnad. Modellens namn, tider och förbrukning hör till tjänstens logg och nekas här.
 *
 * Svaret levereras i delar. Texten är den första och skickas så fort den finns, utan att vänta på resten. Sedan kommer ljudet och
 * sist munnen, och de hör till texten genom svarets id. Varje senare del får utebli. Kommer den när svaret inte längre gäller
 * hoppas den över, och det som redan har kommit står kvar. Ljudets och munnens former finns inte än: de hör till stegen röst och mun.
 */
export type Samtalssvar = {
  /** Svarets eget id: ett nytt uuid som Sprites gör för varje fråga den svarar på. Samma fråga igen ger samma id. Det säger inget om spelaren. */
  readonly id: string;
  /** Id:t på frågan som svaret hör till. Spelservern kastar ett svar på en annan fråga, så att ingen får en annan spelares svar. */
  readonly fraga: string;
  readonly text: string;
  /** En önskan, aldrig ett krav. */
  readonly stamning: Stamning;
  /**
   * Så många ms efter frågan gäller svaret, räknat som talaInomMs. Sprites sätter det kortare än fönstret när orden handlar om
   * något som snart är över. Det gäller varje del av svaret, och det kan aldrig göra fönstret längre.
   */
  readonly gallerMs: number;
  /** Bilden som svaret bygger på: frågans eller en nyare. */
  readonly version: number;
  /**
   * Rundan som frågan ställdes i, ur bilden som frågans version pekar på. Null när insatserna var öppna. Den är en upplysning, så
   * att spelservern och chatten visar svaret på rätt ställe, och den kastar aldrig ett svar: en fråga i insatsfönstret får sitt
   * svar också när given har börjat. Det är talfönstret och den utlagda versionen som avgör, se svaretGaller.
   */
  readonly runda: string | null;
};

export const provaSamtalsfraga = provare((varde): Samtalsfraga => {
  const fraga = falten(varde, ['id', 'bolag', 'bord', 'dealer', 'spelare', 'version', 'spelversion', 'talaInomMs', 'text']);
  return {
    id: ettId(fraga.id, 'id'), ...bordet(fraga), spelare: referens(fraga.spelare, 'spelare'), version: heltal(fraga.version, 'version'),
    spelversion: heltal(fraga.spelversion, 'spelversion', 1), talaInomMs: heltal(fraga.talaInomMs, 'talaInomMs', 1, LANGSTA_TALFONSTER_MS),
    text: rad(fraga.text, 'text', LANGSTA_FRAGA),
  };
});

export const provaSamtalssvar = provare((varde): Samtalssvar => {
  const { id, fraga, text, stamning, gallerMs, version, runda } = falten(varde, ['id', 'fraga', 'text', 'stamning', 'gallerMs', 'version', 'runda']);
  return {
    id: ettId(id, 'id'), fraga: ettId(fraga, 'fraga'), text: rad(text, 'text', LANGSTA_SVAR), stamning: ettAv(stamning, STAMNINGAR, 'stamning'),
    gallerMs: heltal(gallerMs, 'gallerMs', 1, LANGSTA_TALFONSTER_MS), version: heltal(version, 'version'), runda: runda === null ? null : ettId(runda, 'runda'),
  };
});

/**
 * Sant när svaret får nå spelaren. Spelservern prövar det för texten och igen för varje senare del, och kastar det som inte gäller:
 * svaret hör till en annan fråga, bordet kör en annan utlagd version, eller tiden är ute. msSedanFragan är tiden sedan frågan
 * ställdes första gången, på en klocka hos spelservern som aldrig ställs om. En ny runda eller en nyare bild kastar inte svaret. Att
 * spelaren sitter kvar prövar spelservern därtill.
 */
export const svaretGaller = (fraga: Samtalsfraga, svar: Samtalssvar, nu: { readonly spelversion: number; readonly msSedanFragan: number }): boolean =>
  svar.fraga === fraga.id && nu.spelversion === fraga.spelversion && nu.msSedanFragan <= Math.min(fraga.talaInomMs, svar.gallerMs);

// Tystnaden ------------------------------------------------------------------------------------------------------

/**
 * Varför dealern inte svarar på en fråga som Sprites har tagit emot, och vad spelservern gör då:
 * samma_fraga: försök igen med samma id medan fönstret är öppet. Inget är köpt eller antecknat, och Sprites sparar inte tystnaden.
 * nasta_fraga: ställ aldrig den frågan igen, för den kan vara betald. Samma id ger samma tystnad. Nästa fråga ställs som vanligt.
 * ingen_fraga: fråga inte mer. Hur länge avgör spelservern.
 *
 * Orsaken säger aldrig vem eller vad som låg bakom: inte en annan spelare, vilket tak, vilken leverantör eller vilken regel. Det
 * står i tjänstens logg. Den stannar hos spelservern, och för spelaren är dealern bara tyst.
 */
export const TYSTNAD = {
  /** Sprites hinner inte just nu, eller så har spelaren redan en fråga på väg. */
  inte_nu: 'samma_fraga',
  /** Svaret blev inte klart i talfönstret. */
  for_sent: 'nasta_fraga',
  /** Frågan eller svaret har ett innehåll som dealern inte tar upp. */
  sparrat: 'nasta_fraga',
  /** Något gick sönder, eller så är id:t redan använt: av en annan fråga, eller före en glömska. */
  fel: 'nasta_fraga',
  /** Ett tak är nått. */
  taket: 'ingen_fraga',
  /** Dealerns svar är avstängda. */
  avstangt: 'ingen_fraga',
} as const satisfies Readonly<Record<string, 'samma_fraga' | 'nasta_fraga' | 'ingen_fraga'>>;
export type Tystnadsorsak = keyof typeof TYSTNAD;
export type Tystnad = { readonly tyst: Tystnadsorsak };

export const provaTystnad = provare((varde): Tystnad => ({ tyst: ettAv(falten(varde, ['tyst']).tyst, Object.keys(TYSTNAD) as Tystnadsorsak[], 'tyst') }));

// Avslaget och klockan -------------------------------------------------------------------------------------------

/**
 * Varför Sprites inte tog emot en bild eller en fråga som har rätt form:
 * gammal_version: bilden är inte nyare än den Sprites har, eller så gäller frågan en bild som Sprites inte har fått. En fråga om en
 * äldre bild tas emot, också när rundan har bytts.
 * okant_bord: Sprites har ingen bild av bordet hos det bolaget och med den dealern.
 * klockan_skiljer: se klockanSkiljer.
 * Inget är köpt. Samma fråga får komma igen med samma id när rätt bild är framme, så länge talfönstret är öppet.
 */
export const AVSLAGSORSAKER = ['gammal_version', 'okant_bord', 'klockan_skiljer'] as const;
export type Avslagsorsak = (typeof AVSLAGSORSAKER)[number];
export type Avslag = { readonly orsak: Avslagsorsak };

export const provaAvslag = provare((varde): Avslag => ({ orsak: ettAv(falten(varde, ['orsak']).orsak, AVSLAGSORSAKER, 'orsak') }));

/** Så långt före Sprites klocka får spelserverns gå. */
export const KLOCKTOLERANS_MS = 2000;
/** Så gammal får en bild vara när den kommer fram. Resan och en maskin som vaknar ryms. */
export const LANGSTA_RESA_MS = 10_000;

/** Sant när skillnaden mellan bildens tid och mottagarens klocka inte kan bero på resan. */
export const klockanSkiljer = (skickad: number, nu: number): boolean => skickad - nu > KLOCKTOLERANS_MS || nu - skickad > LANGSTA_RESA_MS;

// Glömskan -------------------------------------------------------------------------------------------------------

/**
 * Det mesta som Sprites får minnas om en spelare hos en dealer i ett bolag. Varje minne har nyckeln bolag, dealer och spelarens
 * referens, aldrig namnet, så att ett bolags bord aldrig får veta något från ett annats. Det raderas hogstDagar efter spelarens
 * senaste besök hos dealern i bolaget. Saldot är inte med: det gäller bara i bilden och blir aldrig ett minne. Det enda om spelaren
 * som sparas utanför minnet är svaret under frågans id, se SVARET_SPARAS_MS.
 */
export const MINNET = {
  nyckel: ['bolag', 'dealer', 'spelare'],
  falt: ['namn', 'raknare', 'anteckningar', 'hander'],
  hogstDagar: 30,
  flestAnteckningar: 3,
  langstaAnteckning: 140,
  flestHander: FLEST_I_HISTORIKEN,
} as const;

/**
 * Glömmer allt om en spelare hos en dealer i ett bolag, också de sparade svaren. Spelservern börjar samtidigt om historiken och sittningen där, se
 * Historik: Sprites kan inte skilja en glömd hand från en ny.
 */
export type GlomHosDealer = { readonly bolag: string; readonly dealer: string; readonly spelare: string };
/** Glömmer spelaren helt, hos varje dealer i varje bolag, också de sparade svaren. Skickas när ett konto tas bort. Historiken börjar om överallt. */
export type GlomSpelaren = { readonly spelare: string };

/**
 * Det är gjort, eller bilden är mottagen. Svaret säger aldrig om det fanns något att glömma. Det glömda får inte komma tillbaka:
 * Sprites ser till det i ett samtal som pågår, och spelservern i historiken i nästa bild.
 */
export type Klart = { readonly klart: true };

export const provaGlomHosDealer = provare((varde): GlomHosDealer => {
  const { bolag, dealer, spelare } = falten(varde, ['bolag', 'dealer', 'spelare']);
  return { bolag: ettId(bolag, 'bolag'), dealer: ettId(dealer, 'dealer'), spelare: referens(spelare, 'spelare') };
});

export const provaGlomSpelaren = provare((varde): GlomSpelaren => ({ spelare: referens(falten(varde, ['spelare']).spelare, 'spelare') }));

export const provaKlart = provare((varde): Klart => {
  krav(falten(varde, ['klart']).klart === true, 'klart ska vara true.');
  return { klart: true };
});

// Kroppen --------------------------------------------------------------------------------------------------------

/** Läser kroppen i ett anrop eller ett svar: storleken i byte först, sedan JSON och sist formen. */
export function lasJson<T>(text: string, storst: number, prova: (varde: unknown) => Provat<T>): Provat<T> {
  if (new TextEncoder().encode(text).length > storst) return nej(`Större än ${storst} byte.`);
  let varde: unknown;
  try {
    varde = JSON.parse(text);
  } catch {
    return nej('Inte JSON.');
  }
  return prova(varde);
}
