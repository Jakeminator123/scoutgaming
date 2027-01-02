// Orden på sidan för steg 4. Stegets namn och ingress står i studio.ts. Raden om det som spelas, och rutornas namn, står i kartan.ts.
import { BORDSBREDD, type Bordsbrist, type Bordsprov } from '@scout/innehall-bord/kontroll';
import { MATT } from '@scout/innehall-bord/matt';
import type { Egenbesked, Egenbrist } from '@scout/innehall-dockor/format';
import type { Vald } from '../app/(studion)/3-rorelser/grannar.ts';
import type { Handled, Handrad } from '../app/(studion)/4-gra-studio/handtyper.ts';
import type { Nej } from '../app/(studion)/4-gra-studio/egen-fil.ts';
import type { Bordssvar } from '../app/(studion)/4-gra-studio/eget-bord.ts';
import type { Egetsvar } from '../app/(studion)/4-gra-studio/egen-docka.ts';
import { type Tryck, vagnamn, type Vagnamn } from '../app/(studion)/4-gra-studio/kortval.ts';
import { gruppera, type Saknadgrupp } from '../app/(studion)/4-gra-studio/saknas.ts';
import { dockbesked } from './dockbesked.ts';
import { kartan, rutnamn } from './kartan.ts';

const uppraknat = (namn: readonly string[]): string => new Intl.ListFormat('sv').format(namn);

/** Så många namn får plats i en mening under Dealer. Hela listan står under Visa mer. */
const NAMN_I_MENINGEN = 3;
const deForsta = (namn: readonly string[]): string => uppraknat(namn.length > NAMN_I_MENINGEN ? [...namn.slice(0, NAMN_I_MENINGEN), 'mer'] : namn);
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
    const slut = kravs.length === 0 ? 'Inget som en runda kräver saknas.' : `En runda kräver något som saknas: ${deForsta(kravs)}.`;
    return `${harDocka ? 'Dockan kommer fram när du spelar en hel hand eller trycker på ett kort under Visa mer.' : DOCKAN_INTE_HAR} ${slut}`;
  },
  egenFramme: 'Din egen docka står vid bordet.',
  okant: 'Något i länken finns inte. Du ser det vanliga i stället.',

  bakgrund: 'Bakgrund',
  valjBakgrund: 'Välj bakgrund',
  rummenSaknas: 'Rummen går inte att visa här än. Deras bilder är inte på plats.',
  bord: 'Bord',
  valjBord: 'Välj bord',
  visaAlla: 'Visa alla',
  visaFarre: 'Visa färre',
  tillbehor: 'Sko och slask',
  /** Det valda på raden. Samma namn sägs en gång. */
  tillbehoren: (sko: string | undefined, slask: string | undefined): string => [...new Set([sko, slask])].filter(Boolean).join(', '),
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
  // Raden under knappen. De sex första säger varför den är avstängd. Den andra gäller när en filmdealer i listan har klipp.
  handenFilm: 'Välj Docka för att spela en hand.',
  handenValjFilmdealer: 'Välj en filmdealer för att spela en hand.',
  handenUtanKlipp: 'Dealern har inga klipp än, så det går inte att spela en hand.',
  handenEgenDocka: 'Din egen docka kan inte dela kort här. Ta bort den, eller välj en annan.',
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
  handenUtanFilm: 'Ingen film visas. Korten läggs ändå.',
  handenDelvisFilm: 'Bara en del av korten har film. De andra läggs ändå.',
  visaMer: 'Visa mer',
  handen: { rubrik: 'Handen', rad: 'Det här gäller när du spelar en hel hand.' },
  valjProvhand: 'Välj hand',
  stega: 'Stega',
  halvFart: 'Halv fart',
  ljud: 'Ljud',
  stegaRad: 'Dealern stannar efter varje steg.',
  halvFartRad: 'Halv fart gäller från nästa steg.',
  halvFartFilm: 'Halv fart gäller från nästa steg. Filmen går i sin egen fart.',
  nastaSteg: 'Nästa steg',
  korten: { rubrik: 'Korten', rad: 'Tryck på ett kort och se dockan dela det.' },
  valjHand: kartan.valjHand,
  hand: kartan.hand,
  valjVag: 'Välj rörelse',
  // Under dealerns egna rörelser, när listan har fler vägar till kortet. Rubriken är kartans: Andra vägar.
  listansVagar: 'Dealern har inga klipp på de här än. Här spelas listans rörelse.',
  // På en väg som syns men inte går att spela.
  vagenSpelasInte: { bortvald: 'bortvald', ofardig: 'inte färdig än' },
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
  rundan: { rubrik: 'Rundan', rad: 'Allt dealern har gjort, det nyaste överst. Tryck på en rad för att välja bland dess klipp.', tom: 'Spela en hel hand, så fylls listan på här.' },
  helaRundan: (antal: number) => `Visa alla ${antal} rader`,
  farreRader: 'Visa färre rader',
  ingenRorelse: 'Det finns ingen rörelse för det här än.',
  anvandes: 'Användes',
  // Under ledets klipp. Orden på själva valen står i klippval.ts, för kartan har samma.
  valetGaller: 'Valen är samma som på kartan och sparas direkt. Här gäller de nästa gång du spelar en hand.',
  valetFilm: 'Valen är samma som på kartan och sparas direkt. Handen här ändras inte av dem än.',
  inteInlagd: 'Dealern är inte inlagd än, så det går inte att välja bland klippen.',
  kortetInteInlagt: 'Går inte att välja än.',
  ledetInteInlagt: 'Klippen till det här går inte att välja än.',
  godkannPaKartan: 'Godkänn på kartan',
  spelarListans: 'Förvalet går inte att spela här än. Så länge spelas listans klipp.',
  utfallet: 'Så gick det',
  platsensUtfall: (plats: number, utfall: 'vinst' | 'lika' | 'forlust') => `Plats ${plats}: ${{ vinst: 'vinst', lika: 'lika', forlust: 'förlust' }[utfall]}`,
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

/** Varför ett tryck på en ruta inte spelade något, med samma skäl som på kartan. */
export function spelasInte(ruta: Vald['ruta'], skal: NonNullable<Tryck['skal']>): string {
  const namn = rutnamn(ruta);
  switch (skal) {
    case 'bortvald': return `Inget spelas, för alla klipp är bortvalda: ${namn}`;
    case 'utan-forval': return `Inget spelas, för inget klipp är förval: ${namn}`;
    case 'ofardig': return `Rörelsen är inte färdig än: ${namn}`;
    default: return `Rörelsen finns inte än: ${namn}`;
  }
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

/** Raden under en filmdealer med klipp: korten som har film, räknade ur klippen. `flest` är namnet på handen som delar flest kort i given. */
export function filmdealernDelar(rader: readonly Pick<Handrad, 'kravs' | 'handling' | 'mal'>[], flest: string | undefined): string {
  const lagger = rader.flatMap(({ kravs, handling, mal }) => {
    const den = LAGGER.find((ett) => ett === handling);
    return den ? [{ kravs, handling: den, mal }] : [];
  });
  const korten = gruppera(lagger).map(saknadtext);
  if (korten.length === 0) return 'Dealern har ingen film där ett kort delas. Korten läggs ändå.';
  return `Dealern har film till det här: ${deForsta(korten)}. Andra kort läggs utan film.${flest === undefined ? '' : ` Du ser flest av dem med handen ${flest}, under Visa mer.`}`;
}

/** Varningen medan en filmdealer delar: inget led har film, eller bara en del av korten. Null när alla kort har det. */
export function filmenSaknas(led: readonly Pick<Handled, 'handling' | 'fil'>[]): string | null {
  const utan = led.filter(({ fil }) => fil === null);
  if (utan.length > 0 && utan.length === led.length) return graStudio.handenUtanFilm;
  return utan.some(({ handling }) => LAGGER.includes(handling)) ? graStudio.handenDelvisFilm : null;
}

/** Hur ett led i rundan löstes. Utan rörelse och utan kort stod dealern bara still. Under film glider inget kort. */
export function ledtext({ handling, satt }: Pick<Handled, 'handling' | 'satt'>, medFilm: boolean): string {
  const dealern = medFilm ? 'Filmen' : 'Dockan';
  if (satt === 'klipp') return dealern;
  if (satt === 'variant') return `${dealern}, en variant`;
  if (satt === 'kast' && !medFilm) return 'Kortet gled själv';
  return LAGGER.includes(handling) ? 'Kortet lades direkt' : 'Utan rörelse';
}

/** Ordagrant ur planen. */
const BESKED: Readonly<Record<Egenbesked, string>> = {
  delar: 'Klar att dela kort',
  handprofil: 'Handprofil saknas',
  'ror-sig': 'Kan röra sig, men inte dela kort',
  star: 'Kan bara stå här',
  'oppnas-inte': 'Filen går inte att öppna',
};

/** Vad dockan gör vid bordet. En fil som inte går att öppna har ett skäl i stället. */
const GOR: Readonly<Record<Exclude<Egenbesked, 'oppnas-inte'>, string>> = {
  delar: 'Dockan delar handen du har valt.',
  handprofil: 'Dockan står stilla. Storleken på händerna väljs i steg 2. Innan dess går scenen inte att låsa med den här dockan.',
  'ror-sig': 'Dockan spelar sina egna rörelser.',
  star: 'Dockan står stilla.',
};

const STILL: Readonly<Record<NonNullable<Egetsvar['still']>, string>> = {
  'passar-inte': 'Dockan står stilla, för rörelserna här passar inte just den. De görs klara i steg 2.',
  'finns-inte': 'Dockan står stilla, för rörelserna går inte att hämta här. De görs klara i steg 2.',
};

const STORST = 96;

const SKAL: Readonly<Record<Nej, string>> = {
  trasig: 'Filen är trasig, för tung eller av fel sort. Spara dockan på nytt som en 3D-fil och välj den igen.',
  packad: 'Filen är en förminskad kopia. Välj dockans ursprungliga fil.',
  'annan-adress': 'Filen hämtar delar från en annan adress. Spara allt i en enda fil och välj den igen.',
  'for-stor': `Filen är större än ${STORST} MB. Gör den mindre och välj den igen.`,
  'for-lange': 'Det tog för lång tid att läsa filen. Gör den mindre och välj den igen.',
  'ingen-kontroll': 'Det gick inte att kontrollera filen. Ladda om sidan och välj den igen.',
  'gar-inte-att-visa': 'Dockan går inte att visa vid bordet. Spara den på nytt och välj den igen.',
};

const DELAR: Readonly<Record<Egenbrist, string>> = {
  skelett: 'Dockan saknar ett helt skelett att röra sig med.',
  overkropp: 'Det saknas leder i höften, ryggen, halsen eller huvudet.',
  armar: 'Det saknas leder i armarna.',
  hander: 'Det saknas leder i händerna eller fingrarna.',
  ben: 'Det saknas leder i benen.',
  hud: 'Kroppen sitter inte fast i skelettet.',
  hojd: 'Dockans höjd är inte rimlig.',
  'ogon-mun': dockbesked['ogon-mun'],
  handstorlek: 'Händernas storlek känns inte igen.',
};

const tal = (varde: number, decimaler = 0): string =>
  new Intl.NumberFormat('sv-SE', { minimumFractionDigits: decimaler, maximumFractionDigits: decimaler }).format(varde);

/** Rutan Prova egen docka, under Dealer. */
export const egenDocka = {
  rubrik: 'Egen docka',
  rad: `Välj en 3D-fil på datorn, högst ${STORST} MB, och se dockan vid bordet.`,
  stannar: 'Filen stannar på din dator. Den laddas inte upp, och den följer inte med när du sparar.',
  valj: 'Prova egen docka',
  vantar: 'Bordet behöver visas innan du kan prova en docka.',
  laser: 'Läser filen …',
  avbryt: 'Avbryt',
  taBort: 'Ta bort',
  besked: BESKED,
  gor: GOR,
  still: STILL,
  skal: SKAL,
  saknas: 'Det här saknas eller stämmer inte:',
  delar: DELAR,
  // Efter en fil som inte gick att öppna.
  kvar: 'Den förra dealern står kvar.',
  vanligKvar: 'Den vanliga dockan gäller som förut.',
  mer: 'Mer om filen',
  matten: {
    storlek: 'Storlek',
    trianglar: 'Trianglar',
    hojd: 'Höjd i filen',
    leder: 'Leder',
    rorelser: 'Egna rörelser',
    takt: 'Bilder per sekund',
  },
  mb: (byte: number): string => `${tal(byte / 1024 / 1024, 1)} MB`,
  meter: (hojd: number): string => `${tal(hojd, 2)} m`,
  antal: (antal: number): string => tal(antal),
  ingenTakt: 'Mäts medan något rör sig',
  tung: 'Om dockan är för tung för en telefon visar sig först i steg 2.',
} as const;

const BORDSBESKED: Readonly<Record<Bordssvar['besked'], string>> = {
  passar: 'Korten ligger rätt på bordet',
  'korten-fel': 'Korten hamnar fel på bordet',
  'oppnas-inte': BESKED['oppnas-inte'],
};

const meter = (langd: number): string => `${tal(langd, langd < 0.1 ? 3 : 2)} m`;
const mm = (langd: number): string => `${tal(langd * 1000, langd < 0.01 ? 1 : 0)} mm`;

/** Varför korten hamnar fel, med måttet ur filen och det som det ska vara. */
export function bordsbristen(brist: Bordsbrist, { bredd, hojd }: Bordsprov): string {
  const SKA: Readonly<Record<Bordsbrist, string>> = {
    storlek: `Bordet är ${meter(bredd)} brett i filen. Det ska vara omkring ${tal(BORDSBREDD, 1)} m.`,
    plats: `Bordet står på fel ställe i filen. Den raka kanten mot dealern ska ligga ${meter(-MATT.filt.bakkant)} bakom filens mittpunkt.`,
    hojd: `Ytan ligger ${mm(Math.abs(hojd ?? 0))} för ${(hojd ?? 0) < 0 ? 'lågt' : 'högt'} i filen. Den ska ligga på höjden 0.`,
    'for-litet': 'Bordet når inte ut till alla platser för kort, sko och slask.',
    ojamnt: 'Ytan är inte plan under kort, sko och slask. Ta bort kort och annat som ligger löst på bordet i filen.',
  };
  return SKA[brist];
}

/** Rutan Prova eget bord, under Bord. */
export const egetBord = {
  rubrik: 'Eget bord',
  rad: `Välj en 3D-fil på datorn, högst ${STORST} MB, och se korten på det bordet.`,
  stannar: 'Bordet stannar på din dator. Det laddas inte upp, och det följer inte med när du sparar.',
  valj: 'Prova eget bord',
  vantar: 'Det vanliga bordet behöver visas innan du kan prova ett eget.',
  laser: 'Läser bordet …',
  avbryt: 'Avbryt',
  taBort: 'Ta bort bordet',
  besked: BORDSBESKED,
  skal: {
    ...SKAL,
    trasig: 'Filen är trasig, för tung eller av fel sort. Spara bordet på nytt som en 3D-fil och välj den igen.',
    packad: 'Filen är en förminskad kopia. Välj bordets ursprungliga fil.',
    'gar-inte-att-visa': 'Bordet går inte att visa här. Spara det på nytt och välj det igen.',
  } satisfies Readonly<Record<Nej, string>>,
  darfor: 'Det här behöver ändras i filen:',
  flyttat: 'I bilden är bordet flyttat eller ändrat i storlek, så att det syns. Filen är inte ändrad.',
  fargas: 'Färgen på bordet du väljer ovanför gäller också ditt eget.',
  egnaFarger: 'Bordet har sina egna färger. Valet ovanför ändrar dem inte.',
  kvar: 'Det förra bordet står kvar.',
  vanligKvar: 'Det vanliga bordet står kvar.',
} as const;
