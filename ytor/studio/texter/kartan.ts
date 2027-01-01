// Orden på kartan i steg 3. Stegets namn och ingress står i studio.ts.
import type { Stadium } from '@scout/spel-blackjack/kontrakt/handlingar';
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
  bortvald: 'Det finns klipp här, men alla är bortvalda.',
  'hogre-niva': 'Klippet finns först på en högre nivå än den du har valt.',
};

const metoder: Readonly<Record<Metod, string>> = { rorelse: 'Docka', film: 'Film' };

export const kartan = {
  delas: 'Här ser du rörelserna som alla dealrar delar. En dealers egna klipp syns inte här än.',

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
  // Visas bara när rutan har flera.
  vagar: (antal: number) => `${antal} vägar`,
  vagarRad: 'Dealern kan börja eller sluta på olika ställen.',
  klippen: 'Klipp',
  forval: 'Förval',
  variant: (nr: number) => `Variant ${nr}`,
  bortvald: 'Bortvald',
  hurOfta: { sallan: 'Sällan', ibland: 'Ibland', ofta: 'Ofta' },
  langd: 'Längd',
  sekunder: (ms: number) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`,
  metod: 'Visas med',
  metoder,
  nivan: (niva: number) => `Nivå ${niva}`,
  parkerad: 'Parkerad',
  tagningen: 'Tagningen',
  tagningsfilm: (nr: number) => `Film ${nr}`,
  bilder: (forsta: number, sista: number) => `Bild ${forsta} till ${sista}`,
  halet: { saknas: 'Saknas', bortvald: 'Bortvald' },
  skal,

  // Överst i klippkortet: spela klippet med dockan. Namnen är rutornas, ur rutnamn.
  spela: 'Spela',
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
} as const;

/** Rutans namn, till exempel "Kort 3 till plats 2, hand 2". Hand 1 skrivs inte ut. Kontraktet kräver kortets nummer där det står. */
export function rutnamn({ handling, mal: { plats, hand = 1, kort, riktning } }: Pick<Ruta, 'handling' | 'mal'>): string {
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
    case 'dela': return `Dela på ${platsen ?? 'bordet'}`;
    case 'peka': return `Peka på ${platsen ?? 'bordet'}`;
    case 'vand-kort': return 'Vänd dealerns kort';
    case 'erbjud-forsakring': return 'Erbjud försäkring';
    case 'forsakring': return `Försäkring${vagen}`;
    case 'marker': return `Marker${vagen}`;
    case 'samla-in': return platsen === null ? 'Samla in korten' : `Samla in från ${platsen}`;
  }
}
