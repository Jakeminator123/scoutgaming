// Orden på kartan i steg 3. Stegets namn och ingress står i studio.ts.
import type { Stadium } from '@scout/spel-blackjack/kontrakt/handlingar';
import type { Filmfel } from '../app/(studion)/3-rorelser/filmscen.ts';
import type { Halskal, Lage, Metod, Ruta } from '../app/(studion)/3-rorelser/karta.ts';

const stadier: Readonly<Record<Stadium, string>> = {
  vila: 'Vila',
  insatser: 'Insatser',
  redo: 'Redo',
  giv: 'Giv',
  tillbaka: 'Tillbaka',
  delning: 'Delning',
  'spelarens-tur': 'Spelarens tur',
  'dealerns-tur': 'Dealerns tur',
  forsakring: 'Försäkring',
  avslut: 'Avslut',
};

const lagen: Readonly<Record<Lage, string>> = { finns: 'finns', saknas: 'saknas', bortvald: 'bortvald' };

const skal: Readonly<Record<Halskal, string>> = {
  kravs: 'Klippet saknas, och utan det går en runda inte att spela.',
  reserv: 'Klippet saknas, men en runda går att spela ändå.',
  bortvald: 'Alla klipp här är bortvalda, så inget av dem spelas.',
  'utan-forval': 'Inget av klippen här är förval, så dealern har inget att spela.',
  'hogre-niva': 'Klippet finns först på en högre nivå än den du har valt.',
};

/** Det korta ordet för skälet. */
const halet: Readonly<Record<Halskal, string>> = {
  kravs: 'Saknas', reserv: 'Saknas', bortvald: 'Bortvald', 'utan-forval': 'Inget förval', 'hogre-niva': 'Saknas',
};

const metoder: Readonly<Record<Metod, string>> = { rorelse: 'Docka', film: 'Film' };

const sekunder = (ms: number): string => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

export const kartan = {
  valjDealer: 'Välj dealer',
  okandDealer: 'Dealern i länken finns inte. Du ser dockan i stället.',
  delas: 'Siffrorna och valen gäller bara den dealer du tittar på.',

  // Överst: rundan. Under siffrorna står om de gäller det som krävs eller allt.
  rundan: 'Rundan',
  helaRundan: 'Hela rundan',
  stadier,
  finnsAv: (finns: number, av: number) => `${finns} av ${av}`,
  finnsAvUpplast: (finns: number, av: number) => `${finns} av ${av} finns`,
  kravsInte: 'Krävs inte',
  tomt: 'Inget här',
  resten: (saknas: number) => (saknas === 0 ? 'Av resten saknas inget.' : `Av resten saknas ${saknas}.`),

  // Filtren.
  visa: 'Visa',
  bara: { kravs: 'Det som krävs', allt: 'Allt' },
  niva: 'Nivå',
  allaNivaer: 'Alla nivåer',
  uppTill: (niva: number) => `Upp till nivå ${niva}`,
  baraSaknas: 'Bara det som saknas',
  // Säger det om hela stadiet. Har en annan hand hål står i stället de två nästa.
  ingetSaknas: 'Inget saknas här.',
  ingetSaknasPa: (hand: number) => `Inget saknas på hand ${hand}.`,
  andraSaknar: (hander: readonly number[]) => `Det saknas klipp på hand ${new Intl.ListFormat('sv').format(hander.map(String))}.`,

  // Rutnätet.
  valjHand: 'Hand',
  hand: (nr: number) => `Hand ${nr}`,
  plats: (nr: number) => `Plats ${nr}`,
  kort: (nr: number) => `Kort ${nr}`,
  dealern: 'Dealern',
  rutnat: (stadium: string) => `${stadium}, en ruta för varje plats`,
  ovrigt: 'Övrigt',
  // Handen väljs först när allt visas, för bara hand 1 krävs.
  andraHander: 'Hand 2 till 4 krävs inte. Välj Allt för att se dem.',
  senareKort: 'Kort 8 och senare har inga egna klipp. De tonas fram på bordet.',
  lagen,
  upplast: (namn: string, lage: Lage) => `${namn}, ${lagen[lage]}`,

  // Filmerna som ingen har tolkat.
  utanRuta: 'Filmer utan ruta',
  utanRutaRad: 'Ingen har sagt vad de visar än, så de hör inte till någon ruta.',
  mellan: (fran: string, till: string) => (fran === till ? `Börjar och slutar i ${fran}` : `Från ${fran} till ${till}`),

  // Till höger: klippkortet.
  klippkortet: 'Klippkortet',
  valjRuta: 'Välj en ruta på kartan för att se klippet.',
  tillKartan: 'Till kartan',
  // Visas bara när rutan har flera. Vägarnas namn är steg 4:s, vagtext i gra-studio.ts.
  vagar: (antal: number) => (antal === 1 ? 'Dealerns väg' : `${antal} vägar`),
  vagarRad: 'Dealern kan börja eller sluta på olika ställen.',
  // Under Mer, när dealern har egna klipp på rutan.
  andraVagar: 'Andra vägar',
  andraVagarRad: 'Dealern har inga klipp på de här än, så det går inte att välja något där.',
  klippen: 'Klipp',
  forval: 'Förval',
  variant: (nr: number) => `Variant ${nr}`,
  bortvald: 'Bortvald',
  hurOfta: { sallan: 'Sällan', ibland: 'Ibland', ofta: 'Ofta' },
  langd: 'Längd',
  sekunder,
  metod: 'Visas med',
  metoder,
  nivan: (niva: number) => `Nivå ${niva}`,
  parkerad: 'Parkerad',
  tagningen: 'Tagningen',
  tagningsfilm: (nr: number) => `Film ${nr}`,
  bilder: (forsta: number, sista: number) => `Bild ${forsta} till ${sista}`,
  halet,
  skal,
  // Under skälet, när det finns klipp att välja. Den andra meningen står bara när något är nytt eller underkänt, och den tredje när rundan kräver kortet.
  behovs: { bortvald: 'Gör ett av dem till förval om dealern ska kunna det här.', 'utan-forval': 'Gör ett av dem till förval.' },
  godkannForst: 'Ett klipp som inte är godkänt måste godkännas först.',
  utanKortet: 'Utan det går en runda inte att spela.',
  // Ett klipp hos en dealer.
  sortOchLangd: (metod: Metod, ms: number) => `${metoder[metod]}, ${sekunder(ms)}`,
  inteInlagt: 'Klippet går inte att välja än.',
  spelasInteHar: 'Klippet går inte att spela här än.',
  filmenSpelas: 'Här ser du ett klipp i taget. Ett ja här ändrar inte det som spelas i Grå studio.',
  /** I stället för förklaringen av valen, när dealern inte har något att spela i Grå studio. */
  filmenSpelasInte: 'Klippen går inte att spela i Grå studio än. Det du godkänner och väljer här sparas.',
  tillGraStudio: 'Öppna Grå studio',
  mer: 'Mer',

  // Flytten av ett klipp till ett annat kort: handtaget på klippets rad, raden medan man drar, och listan under Mer.
  flytta: {
    rubrik: 'Flytta till …',
    rad: 'Ett klipp kan ligga på ett annat kort, om det passar där. Korten som passar lyser på kartan.',
    handtag: (namn: string) => `Flytta ${namn}: dra till ett kort som lyser, eller tryck för att välja kort`,
    oppna: (namn: string) => `Flytta ${namn} …`,
    passar: (namn: string) => `Kort som passar för ${namn}`,
    blirForval: 'Klippet blir förval där.',
    blirVariant: 'Kortet har redan ett förval, så klippet blir variant där. Du kan göra det till förval efteråt.',
    synsInte: 'Syns inte på kartan nu.',
    // Klippet behåller sin början och sitt slut. Handen i steg 4 tar det bara när dealerns hand redan står där det börjar.
    spelasNar: 'I en hel hand spelas klippet på sitt nya kort bara när dealerns hand står där klippet börjar.',
    ingetPassar: { rorelse: 'Inget annat kort passar. En rörelse kan bara flyttas till ett kort för samma plats och samma kort.', film: 'Inget annat kort passar. Ett filmklipp kan bara ligga på kortet det är gjort för.' },
    passarInte: (antal: number) => (antal === 1 ? 'Ett kort till passar inte.' : `${antal} andra kort passar inte.`),
    garInte: 'Klippet går inte att flytta just nu.',
    // På rutan, för den som lyssnar på sidan.
    lyser: 'passar för klippet',
    // Raden som följer med medan man drar.
    lyft: (namn: string, antal: number) => (antal === 0 ? `${namn}: inget annat kort passar.` : antal === 1 ? `${namn}: ett kort passar och lyser.` : `${namn}: ${antal} kort passar och lyser.`),
    dolda: (antal: number) => (antal === 1 ? 'Det syns inte på kartan nu. Släpp klippet här:' : `${antal} av dem syns inte på kartan nu. Släpp klippet här:`),
    flerDolda: (antal: number) => `Och ${antal} till, under Mer och Flytta till …`,
    slappHar: (kort: string) => `Släpp för att lägga klippet på ${kort}.`,
    passarInteHar: (kort: string, skal: string) => `Passar inte på ${kort}${skal === '' ? '' : `, för ${skal}`}.`,
    liggerHar: 'Klippet ligger redan här.',
    slappUtanfor: 'Släpp på ett kort som lyser. Esc avbryter.',
  },

  // Överst i klippkortet: spela klippet med dockan. Namnen är rutornas, ur rutnamn.
  spela: 'Spela',
  spelaKlippet: (namn: string) => `Spela ${namn}`,
  spelaMedGrannarna: 'Spela med grannarna',
  scenen: 'Dockan vid bordet',
  hamtar: 'Hämtar dockan',
  spelar: (namn: readonly string[]) => `Spelar: ${namn.join(', ')}`,
  spelat: (namn: readonly string[]) => `Klart: ${namn.join(', ')}`,
  rorelseSaknas: (namn: readonly string[]) => (namn.length === 1 ? `Rörelsen gick inte att hämta: ${namn[0]}` : `Rörelserna gick inte att hämta: ${namn.join(', ')}`),
  utanDocka: 'Dockan gick inte att hämta. Bordet och korten visas ändå.',
  gickInte: 'Det gick inte att visa bordet.',
  dockanInteHar: 'Dockan går inte att visa här än.',
  forsokIgen: 'Försök igen',

  // Klippet som film, för en filmdealer.
  filmen: 'Klippet',
  filmscenen: 'Klippet framför bordet',
  hamtarFilmen: 'Hämtar filmen',
  filmenInteHar: 'Filmen går inte att visa här än.',
  filmenSaknas: 'Filmen till klippet saknas.',
  filmenGorsOm: 'Tryck på Gör om och gör klippen igen.',
  filmfel: {
    saknas: 'Filmen till klippet saknas.',
    trasig: 'Filmen går inte att visa.',
    sen: 'Filmen kom inte fram.',
    stannade: 'Filmen stannade innan den var slut.',
  } satisfies Readonly<Record<Exclude<Filmfel, 'bordet'>, string>>,
  omFilen: 'Mer om filen',
  storlek: 'Storlek',
  punkter: ({ bredd, hojd }: { readonly bredd: number; readonly hojd: number }) => `${bredd} × ${hojd} punkter`,
  langdIBilder: (ms: number, bilder: number) => `${sekunder(ms)}, ${bilder} bilder`,
  takt: 'Bilder per sekund',
  landar: 'Kortet landar',
  landarVid: (ms: number) => `efter ${sekunder(ms)}`,
  landarSist: 'i den sista bilden',
} as const;

/**
 * Rutans namn, till exempel "Kort 3 till plats 2, hand 2". Hand 1 skrivs inte ut. Kontraktet kräver kortets nummer där det står. En
 * delning säger handen som kortet tas från bara när det är en annan än den närmast före.
 */
export function rutnamn({ handling, mal: { plats, hand = 1, kort, riktning, franHand } }: Pick<Ruta, 'handling' | 'mal'>): string {
  const platsen = plats === undefined ? null : `plats ${plats}${hand === 1 ? '' : `, hand ${hand}`}`;
  const vagen = platsen === null ? '' : riktning === 'in' ? ` in från ${platsen}` : ` ut till ${platsen}`;
  switch (handling) {
    case 'vila': return 'Vila';
    case 'svep': return 'Svep över bordet';
    case 'till-skon': return 'Till skon';
    case 'fran-skon': return 'Från skon';
    case 'vanta-vid-skon': return 'Vänta vid skon';
    case 'dra-kort': return 'Dra ett kort ur skon';
    case 'ge-kort': return `Kort ${kort} till ${platsen ?? 'dealern'}`;
    case 'titta': return 'Titta på sitt kort';
    case 'hand-hem': return platsen === null ? `Hem från dealerns kort ${kort}` : `Hem från kort ${kort} på ${platsen}`;
    case 'ratta-kort': return platsen === null ? `Rätta dealerns kort ${kort}` : `Rätta kort ${kort} på ${platsen}`;
    case 'dela': return `Dela på ${platsen ?? 'bordet'}${franHand === undefined ? '' : `, från hand ${franHand}`}`;
    case 'peka': return `Peka på ${platsen ?? 'bordet'}`;
    case 'vand-kort': return 'Vänd dealerns kort';
    case 'erbjud-forsakring': return 'Erbjud försäkring';
    case 'forsakring': return `Försäkring${vagen}`;
    case 'marker': return `Marker${vagen}`;
    case 'samla-in': return platsen === null ? 'Samla in korten' : `Samla in från ${platsen}`;
  }
}
