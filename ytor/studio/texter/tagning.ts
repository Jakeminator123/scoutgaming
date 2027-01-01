// Orden på sidan där en tagning laddas upp och visas. Vad dealern gör heter detsamma som i steg 4, och står i film.ts.
import type { Framsteg } from '@scout/grund-jobb/typer';
import type { HandNr, Plats } from '@scout/innehall-bord/format';
import type { Filmval } from '@scout/innehall-filmklipp/foljdval';
import { HOPPGRANSER, type hoppfarg } from '@scout/innehall-filmklipp/strecken';
import type { Tagningsuppgift } from '@scout/innehall-filmklipp/tagning';
import { FLEST_SEKUNDER, LANGSTA_FOLJD, SNABBAST } from '@scout/innehall-filmklipp/tagningsjobb';
import type { Del } from '../app/(studion)/3-rorelser/tagning/foljden.ts';
import type { Inlasningsfel } from '../app/(studion)/3-rorelser/tagning/inlasning.ts';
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
const vad = ({ handling, mal: { plats, hand, kort } }: Gjort): string =>
  film.vad({ handling, plats: (plats ?? null) as Plats | null, hand: (hand ?? null) as HandNr | null, kort: kort ?? null }) +
  (handling === 'ge-kort' || kort === undefined ? '' : `, kort ${kort}`);

/** Rörelsen utan plats och kort. Den här hade annars hetat som dealerns eget kort. */
const RORELSER: Readonly<Record<string, string>> = { 'ratta-kort': 'Rättar till ett kort' };
const rorelsen = (handling: string): string => RORELSER[handling] ?? vad({ handling, mal: {} });

const delar: Readonly<Record<Del, { readonly etikett: string; readonly svar: (film: Filmval) => string }>> = {
  rorelse: { etikett: 'Vad dealern gör', svar: ({ handling }) => rorelsen(handling) },
  plats: {
    etikett: 'Var',
    svar: ({ mal: { plats, hand = 1, riktning } }) =>
      `${plats === undefined ? kartan.dealern : kartan.plats(plats)}${hand === 1 ? '' : `, hand ${hand}`}${riktning === undefined ? '' : `, ${riktning}`}`,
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
const HOPPEN: Readonly<Record<ReturnType<typeof hoppfarg>, string>> = { gront: 'Litet hopp', gult: 'Märkbart hopp', rott: 'Stort hopp' };
const ledet = (led: { readonly handling: string | null; readonly plats?: number | null; readonly hand?: number | null; readonly kort?: number | null }): string =>
  led.handling === null ? 'Okänd rörelse' : vad({
    handling: led.handling,
    mal: { ...(led.plats != null && { plats: led.plats }), ...(led.hand != null && { hand: led.hand }), ...(led.kort != null && { kort: led.kort }) },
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
