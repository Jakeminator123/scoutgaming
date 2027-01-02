// Orden på sidan där en tagning laddas upp och visas. Vad dealern gör heter detsamma som i steg 4, och står i film.ts.
import type { Framsteg } from '@scout/grund-jobb/typer';
import type { HandNr, Plats } from '@scout/innehall-bord/format';
import type { Filmval } from '@scout/innehall-filmklipp/foljdval';
import type { Kaphinder, Kapskal } from '@scout/innehall-filmklipp/kapskal';
import { HOPPGRANSER, type hoppfarg } from '@scout/innehall-filmklipp/strecken';
import type { Tagningsuppgift } from '@scout/innehall-filmklipp/tagning';
import { FLEST_SEKUNDER, LANGSTA_FOLJD, SNABBAST } from '@scout/innehall-filmklipp/tagningsjobb';
import type { Granskning } from '@scout/innehall-rorelsescheman/format';
import type { Del } from '../app/(studion)/3-rorelser/tagning/foljden.ts';
import type { Inlasningsfel } from '../app/(studion)/3-rorelser/tagning/inlasning.ts';
import type { Klippfel } from '../app/(studion)/3-rorelser/tagning/klippsvar.ts';
import type { Streckfel } from '../app/(studion)/3-rorelser/tagning/strecksvar.ts';
import { film } from './film.ts';
import { vagtext } from './gra-studio.ts';
import { kartan } from './kartan.ts';

const tal = (decimaler: number) => new Intl.NumberFormat('sv-SE', { minimumFractionDigits: decimaler, maximumFractionDigits: decimaler });
const [hela, tiondelar, hundradelar] = [tal(0), tal(1), tal(2)];
const minst = new Intl.NumberFormat('sv-SE');
const nar = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Stockholm' });
const sekunder = (rutor: number, takt: number): string => `${tiondelar.format(rutor / takt)} sekunder`;

type Gjort = Pick<Filmval, 'handling' | 'mal'>;
/** I rutorna på kartan är det kortet som skiljer två vägar hem. Här står det alltid, så att två rader aldrig heter lika. */
const vad = ({ handling, mal: { plats, hand, kort, riktning, franHand } }: Gjort): string =>
  film.vad({ handling, plats: (plats ?? null) as Plats | null, hand: (hand ?? null) as HandNr | null, kort: kort ?? null, riktning: riktning ?? null, franHand: franHand ?? null }) +
  (handling === 'ge-kort' || kort === undefined ? '' : `, kort ${kort}`);

/** Rörelsen utan plats och kort. Den här hade annars hetat som dealerns eget kort. */
const RORELSER: Readonly<Record<string, string>> = { 'ratta-kort': 'Rättar till ett kort' };
const rorelsen = (handling: string): string => RORELSER[handling] ?? vad({ handling, mal: {} });

const delar: Readonly<Record<Del, { readonly etikett: string; readonly svar: (film: Filmval) => string }>> = {
  rorelse: { etikett: 'Vad dealern gör', svar: ({ handling }) => rorelsen(handling) },
  plats: {
    etikett: 'Var',
    svar: ({ mal: { plats, hand = 1, riktning, franHand } }) =>
      `${plats === undefined ? kartan.dealern : kartan.plats(plats)}${hand === 1 ? '' : `, hand ${hand}`}${riktning === undefined ? '' : `, ${riktning}`}${franHand === undefined ? '' : `, från hand ${franHand}`}`,
  },
  kort: { etikett: 'Kort', svar: ({ mal: { kort } }) => (kort === undefined ? 'Inget kort' : kartan.kort(kort)) },
  vag: { etikett: 'Börjar och slutar', svar: ({ fran, till }) => vagtext({ slag: 'mellan', fran, till }) },
};

const fel: Readonly<Record<Inlasningsfel, string>> = {
  utloggad: 'Du är utloggad. Ladda om sidan, logga in och ladda upp filmen igen.',
  nekad: 'Filmen togs inte emot. Filmer där en verklig person syns går inte att använda än. Annars saknar ditt konto rätten.',
  samtycke: 'Personens ja saknas eller gäller inte längre. Ordna det först.',
  borta: 'Dealern eller filmen går inte att använda längre. Ladda om sidan och välj filmen igen.',
  pagar: 'Filmen läses redan, med svaren som du gav först. Försök igen om en stund, så öppnas tagningen.',
  oklart: 'Vi vet inte om filmen började läsas. Försök igen. Filmen blir aldrig två tagningar.',
  gick_inte: 'Filmen är uppladdad men började inte läsas. Försök igen. Hjälper det inte, vänta en stund.',
};

const streckfel: Readonly<Record<Streckfel, string>> = {
  inaktuell: 'Någon hann före. Läs om.',
  borta: 'Tagningen finns inte längre. Ladda om sidan och välj en annan.',
  ryms_inte: 'Filmen gick inte att dela så. Den kan vara för kort för allt i listan. Ta bort en rörelse och försök igen.',
  utloggad: 'Du är utloggad. Ladda om sidan, logga in och gör om det.',
  nekad: 'Det gick inte. Filmer där en verklig person syns går inte att ändra än. Annars saknar ditt konto rätten.',
  samtycke: 'Personens ja saknas eller gäller inte längre. Ordna det först.',
  oklart: 'Vi vet inte om det gick. Försök igen. Inget görs två gånger.',
  gick_inte: 'Det gick inte. Försök igen. Hjälper det inte, ladda om sidan.',
};

/** Varför tagningen inte går att göra klipp av. */
const hinder: Readonly<Record<Kaphinder, string>> = {
  'inte-gron': 'Filmen har ingen grön bakgrund, så dealern går inte att klippa ut. Ladda upp en film med grön bakgrund.',
  'fel-form': 'Bilden har fel form. Filmen ska vara liggande, i 16:9. Ladda upp en sådan film.',
  'kort-syns': 'Det syns kort i filmen. En sådan film går inte att göra klipp av än.',
  'inget-snitt': 'Filmen är inte delad än. Lägg ut strecken först.',
};
/** Varför en del av filmen inte blev ett klipp. */
const skal: Readonly<Record<Kapskal, string>> = {
  'utan-handling': 'Vi vet inte vad dealern gör här.',
  'utan-spar': 'Rörelsen till det här kortet är inte färdig, så klippet går inte att göra än.',
  hal: 'Dealern gick inte att klippa ut. Något på henne eller honom är lika grönt som bakgrunden.',
  nekat: 'Klippet gick inte att spara.',
  'annan-fil': 'Klippet blev inte likadant som förra gången. Det gamla är kvar.',
  'saknar-fil': 'Filmen till klippet saknas och gick inte att göra likadan igen. Flytta ett streck, spara och gör klippen igen.',
};
const granskad: Readonly<Record<Granskning, string>> = { ny: 'Nytt: inte granskat', godkand: 'Godkänt', underkand: 'Underkänt' };
const klippfel: Readonly<Record<Exclude<Klippfel, 'inaktuell'>, string>> = {
  borta: streckfel.borta,
  hinder: 'Filmen går inte att göra klipp av just nu. Ladda om sidan.',
  pagar: 'Klippen görs redan, efter strecken som de stod förut. Vänta tills det är klart och försök igen.',
  utloggad: streckfel.utloggad,
  nekad: 'Det gick inte. Filmer där en verklig person syns går inte att göra klipp av än. Annars saknar ditt konto rätten.',
  samtycke: streckfel.samtycke,
  oklart: streckfel.oklart,
  gick_inte: streckfel.gick_inte,
};

const HOPPEN: Readonly<Record<ReturnType<typeof hoppfarg>, string>> = { gront: 'Litet hopp', gult: 'Märkbart hopp', rott: 'Stort hopp' };
type Led = {
  readonly handling: string | null; readonly plats?: number | null; readonly hand?: number | null; readonly kort?: number | null;
  readonly riktning?: 'ut' | 'in' | null; readonly franHand?: number | null;
};
const ledet = (led: Led): string =>
  led.handling === null ? 'Okänd rörelse' : vad({
    handling: led.handling,
    mal: {
      ...(led.plats != null && { plats: led.plats }), ...(led.hand != null && { hand: led.hand }), ...(led.kort != null && { kort: led.kort }),
      ...(led.riktning != null && { riktning: led.riktning }), ...(led.franHand != null && { franHand: led.franHand }),
    },
  });

/** Hur filmen är gjord, i samma ord som i frågan. */
const METODER: Readonly<Record<Tagningsuppgift['metod'], string>> = {
  'docka-filmad': 'Filmad docka', 'genererad-dockfilm': 'Gjord med AI', 'genererad-ankarbild': 'Gjord med AI', 'filmad-person': 'Filmad person',
};

export const tagning = {
  rubrik: 'Ladda upp en tagning',
  ingress: 'Välj en dealer och släpp en film. Du får se hur lång den är, hur många bilder den har i sekunden och bilder ur den.',
  tagningen: 'Tagningen',
  valj: 'Välj dealer',
  valjForst: { rubrik: 'Välj en dealer', rad: 'Filmen hör alltid till en filmdealer. Välj vilken ovanför.' },
  saknas: { rubrik: 'Dealern finns inte', rad: 'Välj en av dealrarna ovanför. Bara en filmdealer kan ha tagningar.' },
  ingenDealer: { rubrik: 'Det finns ingen filmdealer än', rad: 'Skapa en under Ny filmdealer i steg 1.', knapp: 'Till steg 1' },

  // När en film av dealern inte får laddas upp.
  stangd: { rubrik: 'Filmer av den här dealern tas inte emot än', rad: 'Dealern är en verklig person. Sådana filmer går inte att ladda upp förrän studion är öppnad för dem.' },
  'ja-saknas': { rubrik: 'Personens ja saknas', rad: 'Dealern är en verklig person, och hennes eller hans ja saknas eller gäller inte längre. Ordna det i steg 1.' },

  // Frågorna om filmen.
  omFilmen: { rubrik: 'Om filmen', rad: 'Svaren går inte att ändra när filmen är sparad.' },
  kort: 'Syns kort i filmen?',
  ja: 'Ja',
  nej: 'Nej',
  hur: 'Hur är filmen gjord?',
  docka: METODER['docka-filmad'],
  ai: METODER['genererad-ankarbild'],
  filmen: 'Filmen',
  sort: 'en film i MP4 eller MOV',
  kraven: `Filmen ska vara en MP4 eller MOV, med lika lång tid mellan alla bilder. Den får ha högst ${SNABBAST} bilder i sekunden och vara högst ${FLEST_SEKUNDER / 60} minuter.`,
  kravenForKlipp: 'För att kunna bli klipp ska filmen också ha grön bakgrund, vara liggande i 16:9 och inte visa några kort.',
  /** Under frågan om korten, när svaret är Ja. */
  kortHindrar: 'En film där kort syns går inte att göra klipp av än.',
  gickInteAttLasa: 'Filen gick inte att läsa. Välj den igen.',

  // Vad dealern gör, i ordning.
  foljd: {
    rubrik: 'Vad gör dealern i filmen?',
    rad: 'Frivilligt. Säg det i ordning, så delas filmen vid varje rörelse.',
    oppna: 'Säg vad dealern gör',
    delar,
    valjRorelse: 'Välj rörelse',
    vad,
    vag: delar.vag.svar,
    laggTill: 'Lägg till',
    listan: 'Det dealern gör, i ordning',
    upp: 'Flytta upp',
    ner: 'Flytta ner',
    taBort: 'Ta bort',
    /** Skärmläsaren behöver veta vilken rad knappen hör till. */
    forRaden: (knapp: string, nr: number, namn: string): string => `${knapp} ${nr}, ${namn}`,
    motsInte: 'Börjar inte där raden före slutar. Då sparas filmen utan att delas.',
    slut: 'Inget i listan kan komma efter den sista rörelsen.',
    full: `Det får vara högst ${LANGSTA_FOLJD} rörelser.`,
  },

  // Efter uppladdningen.
  startar: 'Filmen är uppladdad. Nu börjar den läsas.',
  fel,
  igen: 'Försök igen',
  forloppet: 'Filmen läses',
  lastesInte: 'Filmen lästes inte',
  /** Det som görs just nu. Ett steg som saknas här ger ingen rad. */
  steget: ({ steg, tal: { klara = 0, alla = 0 } }: Framsteg): readonly string[] =>
    steg === 'hamtar' ? ['Hämtar filmen.'] : steg === 'laser' ? ['Läser bilderna i filmen.'] : steg === 'sparar' ? [`Sparar bilder ur filmen: ${klara} av ${alla}.`] : [],
  vantar: 'Filmen är uppladdad och läses av sig själv. Du kan stänga sidan och komma tillbaka.',
  gickInte: 'Försök igen, så läses samma film med samma svar. Du kan också välja en annan här nedanför.',
  dugerInte: 'Välj en annan film här nedanför, eller spara filmen på nytt och ladda upp den igen.',

  // Tagningen.
  nyFilm: 'Ladda upp en till',
  borttagen: { rubrik: 'Tagningen finns inte', rad: 'Den kan vara borttagen. Välj en annan, eller ladda upp en ny film.' },
  langd: 'Längd',
  sekunder,
  takt: 'Takt',
  takten: (takt: number): string => (takt === 1 ? '1 bild i sekunden' : `${hela.format(takt)} bilder i sekunden`),
  storlek: 'Storlek',
  storleken: ({ bredd, hojd }: { readonly bredd: number; readonly hojd: number }): string => `${bredd} × ${hojd}`,
  korten: 'Kort',
  syns: { syns: 'Syns', 'syns-inte': 'Syns inte' },
  bakgrund: 'Bakgrund',
  gron: (gron: boolean): string => (gron ? 'Grön' : 'Inte grön'),
  gjord: 'Gjord',
  metoder: METODER,
  remsan: { rubrik: 'Bilder ur filmen', rad: 'Rulla i sidled för att se hela filmen.' },
  tiden: (ruta: number, takt: number): string => `${hundradelar.format(ruta / takt)} s`,
  bilden: (ruta: number, takt: number): string => `Bilden vid ${hundradelar.format(ruta / takt)} sekunder`,
  ingaBilder: 'Det finns inga bilder ur filmen.',
  delad: { rubrik: 'Så är filmen delad', rad: 'Tiderna följer strecken när du har sparat dem.' },
  ledet,
  franTill: (forsta: number, sista: number, takt: number): string => `${hundradelar.format(forsta / takt)} till ${hundradelar.format(sista / takt)} sekunder`,

  // Strecken på remsan.
  strecken: {
    rubrik: 'Strecken',
    rad: 'Filmen delas vid varje streck. Välj ett streck och flytta det, en ruta eller en sekund i taget.',
    omHoppet: `Hoppet säger hur olika bilderna före och efter strecket är. Upp till ${minst.format(HOPPGRANSER.gront)} är litet, och över ${minst.format(HOPPGRANSER.gult)} är stort. Ett litet hopp betyder att bilderna är lika, inte att strecket står rätt. Spela skarven för att se det.`,
    namnet: (nr: number): string => `Streck ${nr}`,
    /** Panelens rubrik, som läses upp när strecket flyttas. */
    valt: (nr: number, antal: number, ruta: number, takt: number): string => `Streck ${nr} av ${antal}, vid ${hundradelar.format(ruta / takt)} sekunder`,
    fore: 'Före',
    efter: 'Efter',
    bilden: (sida: 'fore' | 'efter', ruta: number, takt: number): string => `Rutan ${sida === 'fore' ? 'före' : 'efter'}, vid ${hundradelar.format(ruta / takt)} sekunder`,
    ingenBild: 'Ingen bild',
    hopp: (farg: ReturnType<typeof hoppfarg>, hopp: number): string => `${HOPPEN[farg]} ${hundradelar.format(hopp)}`,
    mater: 'Mäter',
    inteMatt: 'Inte mätt',
    inteMattRad: 'Bilderna vid strecket gick inte att läsa ur filmen här. Strecket går ändå att flytta och spara.',
    borjar: 'Filmen börjar här',
    slutar: 'Filmen slutar här',
    forsta: 'Första delen börjar här',
    sista: 'Sista delen slutar här',
    mellan: (fore: string | null, efter: string | null): string =>
      fore !== null && efter !== null ? `Mellan ”${fore}” och ”${efter}”.` : fore === null ? `Före ”${efter}”.` : `Efter ”${fore}”.`,
    bakat: 'En ruta bakåt',
    framat: 'En ruta framåt',
    sekundBakat: 'En sekund bakåt',
    sekundFramat: 'En sekund framåt',
    langstBak: 'Strecket kan inte flyttas längre bakåt.',
    langstFram: 'Strecket kan inte flyttas längre framåt.',
    spara: 'Spara strecken',
    angra: 'Ångra',
    osparat: (antal: number): string => `${antal === 1 ? '1 streck är flyttat' : `${antal} streck är flyttade`}. Det är inte sparat än.`,
    sparat: 'Strecken är sparade.',
    lasOm: 'Läs om',
    fel: streckfel,
  },

  // Klippen som görs ur filmen, ett för varje del.
  klippen: {
    rubrik: 'Klippen',
    rad: 'Varje del av filmen blir ett eget klipp, utan det gröna. Filmen ändras inte.',
    knapp: 'Gör klippen',
    igen: 'Försök igen',
    osparat: 'Spara strecken först. Klippen delas där de sparade strecken står.',
    hinder,
    gors: 'Klippen görs',
    gorsInte: 'Klippen blev inte klara',
    antal: (klara: number, alla: number): string => `${hela.format(klara)} av ${hela.format(alla)}`,
    /** Räkningen kommer glest, och en kort film är klar innan den första. */
    vantar: 'Först läses hela filmen. Sedan räknas klippen här, några i taget. En kort film kan bli klar innan dess. Du kan stänga sidan och komma tillbaka.',
    fel: { ...klippfel, inaktuell: streckfel.inaktuell },
    /** Varför det inte gick, när orden för alla jobb inte räcker. */
    orsaker: { underlag: 'Filmen gick inte att göra klipp av.' },
    granskad,
    skal,
    utanSpar: 'Det är inget fel på filmen eller strecken. Försök igen när rörelsen till kortet är färdig.',
    ingetNytt: 'Inget nytt blev gjort den här gången.',
    allt: 'Allt som går att göra med de här strecken är gjort.',
    nya: 'Flytta ett streck och spara, så går det att göra nya klipp.',
    pakartan: 'Visa på kartan',
    omKartan: 'Kartan öppnas på den här dealern. Välj kortet där för att se klippet och säga vad du tycker. Rutan ser tom ut tills ett klipp är godkänt och valt som förval.',
  },

  // En tagning utan streck.
  utan: {
    rubrik: 'Filmen är inte delad än',
    rad: 'Ingen har sagt vad dealern gör, eller så stämde det inte med filmen.',
    foljden: 'Säg det i ordning. Du får ett förslag på var strecken ska stå, och sedan flyttar du dem rätt.',
    motsInte: 'Börjar inte där raden före slutar. Det går bra ändå: filmen får ett glapp där.',
    sist: 'Kontrollera listan först. Den går inte att ändra när strecken är utlagda.',
    knapp: 'Lägg ut strecken',
  },

  // Skarven: en sekund före strecket och en efter.
  skarven: {
    spela: 'Spela skarven',
    filmen: 'Skarven vid strecket',
    hamtar: 'Hämtar filmen.',
    fore: 'Före strecket',
    efter: 'Efter strecket',
    klar: 'Klart. Tryck igen för att se skarven en gång till.',
    flyttat: 'Tryck igen för att se skarven där strecket står nu.',
    gickInte: 'Filmen gick inte att spela här. Tryck igen för ett nytt försök.',
  },

  // Raderingen.
  mer: 'Mer',
  radera: {
    knapp: 'Radera tagningen',
    rubrik: 'Radera tagningen?',
    foljder: ['Filmen försvinner, och dockans film om den finns.', 'Bilderna ur filmen och alla streck försvinner.', 'Det går inte att ångra.'],
    ja: 'Radera',
    gickInte: 'Tagningen går inte att radera',
    anvands: (antal: number): string => `${antal === 1 ? 'Ett klipp är gjort' : `${antal} klipp är gjorda`} ur tagningen. Den går att radera först när ${antal === 1 ? 'klippet' : 'klippen'} är borta.`,
    klippen: 'Klipp ur tagningen',
    klippet: (led: number | null): string => (led === null ? 'Hela filmen' : `Del ${led} i filmen`),
    stang: 'Stäng',
    klar: 'Tagningen är raderad.',
  },

  // Listan med dealerns tagningar.
  alla: 'Dealerns tagningar',
  nar: (dag: Date): string => nar.format(dag),
  visas: 'Visas nu',
} as const;
