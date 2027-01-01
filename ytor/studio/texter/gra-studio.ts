// Orden på sidan för steg 4. Stegets namn och ingress står i studio.ts. Raden om det som spelas, och rutornas namn, står i kartan.ts.
import type { Vald } from '../app/(studion)/3-rorelser/grannar.ts';
import type { Handled } from '../app/(studion)/4-gra-studio/handtyper.ts';
import { vagnamn, type Vagnamn } from '../app/(studion)/4-gra-studio/kortval.ts';
import type { Saknadgrupp } from '../app/(studion)/4-gra-studio/saknas.ts';
import { kartan, rutnamn } from './kartan.ts';

const uppraknat = (namn: readonly string[]): string => new Intl.ListFormat('sv').format(namn);

/** Så många namn får plats i meningen under Dealer. Hela listan står under Visa mer. */
const NAMN_I_MENINGEN = 3;
const DOCKAN_INTE_HAR = 'Dockan går inte att visa här än.';

export const graStudio = {
  dealer: 'Dealer',
  valjDealer: 'Välj dealer',
  dealrar: { docka: 'Docka', film: 'Film' },
  filmdealer: 'Filmdealer',
  baraEgna: 'Ingen, bara egna klipp',
  filmdealernsKlipp: 'Dealerns klipp visas här senare. Så länge kan du prova egna filmklipp.',
  // Under Dealer, när Docka är vald. `kravs` är namnen på det som en runda kräver och som saknas. Det står där också utan dockan.
  underDealer: (kravs: readonly string[], harDocka: boolean) => {
    const saknas = kravs.length > NAMN_I_MENINGEN ? [...kravs.slice(0, NAMN_I_MENINGEN), 'mer'] : kravs;
    const slut = kravs.length === 0 ? 'Inget som en runda kräver saknas.' : `En runda kräver något som saknas: ${uppraknat(saknas)}.`;
    return `${harDocka ? 'Dockan kommer fram när du spelar en hel hand eller trycker på ett kort under Visa mer.' : DOCKAN_INTE_HAR} ${slut}`;
  },
  okant: 'Något i länken finns inte. Du ser det vanliga i stället.',

  bakgrund: 'Bakgrund',
  valjBakgrund: 'Välj bakgrund',
  rummenSaknas: 'Rummen går inte att visa här än. Deras bilder är inte på plats.',
  bord: 'Bord',
  valjBord: 'Välj bord',
  visaAlla: 'Visa alla',
  visaFarre: 'Visa färre',
  flerVal: 'Fler val',
  sko: 'Sko',
  valjSko: 'Skons utseende',
  slask: 'Slask',
  valjSlask: 'Slaskens utseende',

  laggTill: 'Lägg till',
  egenFarg: 'Egen färg',
  egenFargRad: 'Bilden ändras medan du väljer.',
  egenBild: 'Att lägga till en egen bild kommer senare i bygget.',

  visaSom: 'Visa som',
  nivaer: { dator: 'Dator', telefon: 'Telefon', enkel: 'Enkel' },
  enkel: 'Enkel är utan skuggor, för en äldre dator eller telefon.',
  bilden: (bord: string, bakgrund: string) => `Bordet ${bord} med bakgrunden ${bakgrund}`,
  hamtarScenen: 'Hämtar scenen',
  hamtarRummet: 'Hämtar rummet …',
  ingetBord: 'Bordet går inte att visa här än',
  ingetBordRad: 'Du kan ändå välja och skicka länken.',
  ingenScen: 'Scenen gick inte att visa.',
  igen: 'Försök igen',

  kopiera: 'Kopiera länken',
  kopierad: 'Länken är kopierad.',
  gickInte: 'Det gick inte att kopiera länken.',
  kopieraSjalv: 'Kopiera länken härifrån',
  loggaInForst: 'Den som öppnar länken ska vara inloggad först.',

  spela: 'Spela en hel hand',
  borjaOm: 'Börja om',
  stoppa: 'Stoppa',
  // Raden under knappen. De tre första säger varför den är avstängd.
  handenFilm: 'Välj Docka för att spela en hand.',
  handenUtanBord: 'Bordet går inte att visa här än, så det går inte att spela.',
  handenBordetHamtas: 'Det går att spela när bordet syns.',
  handenVald: (namn: string) => `Vald hand: ${namn}.`,
  // Efter handens namn: "Vanlig vinst. Steg 2 av 5."
  handenHamtar: (steg: number, av: number) => `Hämtar steg ${steg} av ${av}.`,
  handenSpelar: (steg: number, av: number) => `Steg ${steg} av ${av}.`,
  handenVantar: (steg: number, av: number) => `Steg ${steg} av ${av} är klart. Tryck på Nästa steg under Visa mer.`,
  handenKlar: 'Handen är klar. Hur det gick står i Rundan under Visa mer.',
  handenStannade: 'Handen stannade, för nästa steg gick inte att hämta. Tryck på knappen för att börja om.',
  handenUtanDocka: 'Dockan visas inte. Korten läggs ändå.',
  visaMer: 'Visa mer',
  handen: { rubrik: 'Handen', rad: 'Det här gäller när du spelar en hel hand.' },
  valjProvhand: 'Välj hand',
  stega: 'Stega',
  halvFart: 'Halv fart',
  ljud: 'Ljud',
  stegaRad: 'Dealern stannar efter varje steg.',
  halvFartRad: 'Halv fart gäller från nästa steg.',
  nastaSteg: 'Nästa steg',
  korten: { rubrik: 'Korten', rad: 'Tryck på ett kort och se dockan dela det.' },
  valjHand: kartan.valjHand,
  hand: kartan.hand,
  valjVag: 'Välj rörelse',
  finnsInteAn: (namn: string) => `Rörelsen finns inte än: ${namn}`,
  bordetInteFramme: 'Bordet är inte framme. Vänta tills det syns och tryck igen.',
  valjDocka: 'Välj Docka för att dela ett kort.',
  dockanInteHar: DOCKAN_INTE_HAR,
  saknas: {
    rubrik: 'Det som saknas',
    kravs: 'En runda kräver det här:',
    resten: 'En runda går att spela utan det här:',
    inget: 'Inget saknas.',
    film: 'Vad som saknas bland filmklippen visas inte här än.',
  },
  rundan: { rubrik: 'Rundan', rad: 'Allt dealern har gjort, det nyaste överst. Tryck på en rad för att välja bort en rörelse.', tom: 'Spela en hel hand, så fylls listan på här.' },
  helaRundan: (antal: number) => `Visa alla ${antal} rader`,
  farreRader: 'Visa färre rader',
  ingenRorelse: 'Det finns ingen rörelse för det här än.',
  anvandes: 'Användes',
  valjBort: 'Välj bort',
  taMed: 'Ta med igen',
  bortRad: 'Det gäller nästa gång du spelar, och bara här i fliken. Inget sparas.',
  utfallet: 'Så gick det',
  platsensUtfall: (plats: number, utfall: 'vinst' | 'lika' | 'forlust') => `Plats ${plats}: ${{ vinst: 'vinst', lika: 'lika', forlust: 'förlust' }[utfall]}`,
  provaDocka: { rubrik: 'Prova en egen docka', rad: 'Här ska du se om en egen docka passar vid bordet.' },
  kommer: 'Kommer senare i bygget.',
} as const;

/** Ankarna i ord. Ett nytt ankare som saknas här visas med sitt eget namn. */
const ANKARNA: Readonly<Record<string, string>> = {
  A1: 'vilan',
  'A1.2': 'den avslappnade vilan',
  'A2.3': 'skon',
  A2M: 'handbytet',
  A3: 'det lagda kortet',
  S1: 'insamlingen',
};
const ankaret = (namn: string): string => ANKARNA[namn] ?? namn;

const VAGARNA = { 'hel-giv': 'Hel giv', overlapp: 'Överlapp' } as const;

/** Vägens namn på sin knapp: "Hel giv", "Överlapp" eller "Från handbytet till vilan". */
export function vagtext(namn: Vagnamn): string {
  if (namn.slag !== 'mellan') return VAGARNA[namn.slag];
  const { fran, till } = namn;
  return fran === till ? `Från ${ankaret(fran)} och tillbaka` : `Från ${ankaret(fran)} till ${ankaret(till)}`;
}

/** Rörelserna som lägger ett kort. Kommer filmen inte ligger kortet där ändå. */
const LAGGER: readonly Vald['ruta']['handling'][] = ['ge-kort', 'vand-kort', 'dela'];

/** Raden när en rörelse inte kom. Har rutan flera vägar står det vilken, för de andra kan fungera. */
export function rorelseSaknas({ ruta, vag }: Vald): string {
  const vagen = ruta.vagar.length > 1 ? ` (${vagtext(vagnamn(ruta, vag))})` : '';
  return `Rörelsen gick inte att hämta: ${rutnamn(ruta)}${vagen}. ${LAGGER.includes(ruta.handling) ? 'Kortet läggs ändå.' : 'Bordet visas ändå.'}`;
}

/** 1, 2, 3 blir "1–3". Har raden en lucka räknas talen upp. */
const talen = (tal: readonly number[]): string =>
  tal.length > 1 && tal.at(-1)! - tal[0]! === tal.length - 1 ? `${tal[0]}–${tal.at(-1)}` : uppraknat(tal.map(String));

/** Gruppens namn, till exempel "Kort 2–7 till plats 1–7, hand 3". Det är den första rutans namn på kartan, med alla tal. */
export function saknadtext({ handling, hand, riktning, platser, kort }: Saknadgrupp): string {
  const [plats] = platser;
  const [forsta] = kort;
  const mal = {
    ...(plats === undefined ? {} : { plats }), ...(hand === null ? {} : { hand }),
    ...(forsta === undefined ? {} : { kort: forsta }), ...(riktning === null ? {} : { riktning }),
  };
  return rutnamn({ handling, mal }).replace(/(plats) \d+/, `$1 ${talen(platser)}`).replace(/(kort) \d+/i, `$1 ${talen(kort)}`);
}

/** Hur ett led i rundan löstes. Utan rörelse och utan kort stod dealern bara still. */
export function ledtext({ handling, satt }: Pick<Handled, 'handling' | 'satt'>): string {
  if (satt === 'klipp') return 'Dockan';
  if (satt === 'variant') return 'Dockan, en variant';
  if (satt === 'kast') return 'Kortet gled själv';
  return LAGGER.includes(handling) ? 'Kortet lades direkt' : 'Utan rörelse';
}
