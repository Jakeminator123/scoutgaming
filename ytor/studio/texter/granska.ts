// Orden på steg 2 när en docka granskas: rörelseprovet, bockarna, Godkänn dealern och Godkänn inte.
import type { Dockdel, Granskning } from '@scout/innehall-dockor/format';
import type { Granskafel } from '../app/(skapa-dealer)/2-docka/granskaforsok.ts';

/** Själva provet: de tre närbilderna och knappen. */
export const rorelseprovet = {
  delar: { ansikte: 'Ansikte', ogon: 'Ögon', hander: 'Händer' } satisfies Record<Dockdel, string>,
  /** Ytans namn för skärmläsaren. */
  bilden: 'Dockan i tre närbilder',
  laddar: 'Hämtar dockan',
  /** Före det första trycket, vid minskad rörelse. */
  vilar: 'Dockan vilar.',
  spelar: 'Dockan ger ett kort och går hem.',
  klar: 'Provet är klart.',
  spela: 'Spela provet',
  spelaIgen: 'Spela igen',
  gickInte: 'Provet gick inte att visa.',
  igen: 'Försök igen',
} as const;

const DATUM = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'long', timeZone: 'Europe/Stockholm' });

/** Vad som hände, och vad man kan göra. Sidan läses om efter varje svar, så det som står där är det som är sparat. Utan svar läses den inte om. */
const fel: Readonly<Record<Granskafel, string>> = {
  utloggad: 'Du är utloggad, så det sparades inte. Ladda om sidan och logga in igen.',
  // Servern säger inte vilket av de två det är.
  nekad: 'Det sparades inte. Dockor som liknar en verklig person går inte att godkänna än. Annars saknar ditt konto rätten att godkänna.',
  samtycke: 'Det sparades inte. Personens ja saknas eller gäller inte längre. Ordna det på steg 1 först.',
  saknas: 'Det sparades inte. Dockan finns inte längre. Välj en annan i listan.',
  inaktuell: 'Det sparades inte, för något hade ändrats. Här står det som gäller nu.',
  oklart: 'Svaret kom inte fram. Här står det som är sparat. Saknas något, försök igen.',
  inget_svar: 'Inget svar kom fram, så vi vet inte om det sparades. Kontrollera nätet och försök igen.',
  gick_inte: 'Det gick inte att spara. Ladda om sidan och försök igen.',
};

export const granska = {
  lagen: { vantar: 'Väntar på dig', godkand: 'Godkänd', underkand: 'Inte godkänd' } satisfies Record<Granskning['lage'], string>,

  /** Före provet: dockan kontrolleras än, eller väntar på en handstorlek. */
  provetSen: 'Rörelseprovet är inte klart än. Det visas här när dockan är klar.',
  /** Dockan är klar, men utan prov. Rör sig inte ögonen eller munnen står meningen ur dockbesked.ts under. */
  ingetProv: 'Dockan går inte att godkänna.',
  provetSaknas: 'Rörelseprovet saknas för den här dockan.',

  /** Hur många av delarna som har en bock. */
  bockarna: (satta: number, alla: number): string =>
    satta === alla ? 'Alla delar har en bock. Nu går dealern att godkänna.' : satta === 0 ? 'Ingen del har en bock än.' : `${satta} av ${alla} delar har en bock.`,
  titta: 'Titta på dockan i provet, och sätt en bock under varje del som ser rätt ut.',
  bocka: { ansikte: 'Ansiktet ser rätt ut', ogon: 'Ögonen ser rätt ut', hander: 'Händerna ser rätt ut' } satisfies Record<Dockdel, string>,
  sparasDirekt: 'En bock sparas direkt och går inte att ta bort.',
  /** Raden under bocken. */
  vantaPaDockan: 'Går att sätta när dockan syns.',
  satt: 'Sparad.',

  godkann: 'Godkänn dealern',
  /** Medan en bock saknas. */
  kraver: 'Godkänn dealern går att trycka när alla tre bockarna är satta.',
  inte: 'Godkänn inte',
  inteRad: 'Godkänner du inte går dockan aldrig att använda. En ny fil lämnas på steg 1.',
  fraga: 'Ska dockan inte godkännas?',
  foljder: [
    'Det går inte att ångra.',
    'Den här dockan går aldrig att använda.',
    'Är en äldre docka av samma dealer godkänd gäller den vidare.',
    'En ny fil lämnas på steg 1.',
  ],

  upplast: 'Dealern är godkänd och upplåst.',
  /** Steg 4 läser inte de egna dockorna än. Säg aldrig att dealern redan går att välja. */
  upplastRad: 'Hur det går med resten av rörelserna står under Rörelserna. Än går dealern inte att välja i Grå studio.',
  tillRorelser: 'Till steg 3, Rörelser',
  nekad: 'Dockan är inte godkänd och går inte att använda.',
  nekadRad: 'Ta emot en ny fil på steg 1.',
  tillInput: 'Till steg 1, Input',
  /** Dagen då någon svarade, efter svensk tid. */
  svarade: (tid: Date): string => `Svaret gavs den ${DATUM.format(tid)}.`,

  fel,
} as const;
