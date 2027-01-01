// Studions alla ord. Bara svenska: här arbetar bara Scouts utvecklare.
import type { Avdelning, Stegid } from '../steg.ts';

type Stegtext = {
  namn: string;
  ingress: string;
  /** Det som steget består av, med tips i ordning. Det går inte att trycka på. */
  delar: readonly { namn: string; rad: string; tips?: readonly string[] }[];
  gor: string;
  lamnar: string;
  ut: string;
  /** Stegets egen knapp, avstängd tills steget är byggt. */
  knapp: string;
  /** Vad som kommer, och sist vilken leverans det är. */
  byggs: string;
};

const steg: Readonly<Record<Stegid, Stegtext>> = {
  '1-input': {
    namn: 'Input',
    ingress: 'Här börjar en dealer. Ska den likna en verklig person måste personen säga ja först.',
    delar: [
      { namn: 'Personer', rad: 'Ett kort för varje person, som säger vad som saknas.' },
      { namn: 'Ny dealer', rad: 'Fyra sätt att börja.' },
    ],
    gor: 'Du lägger till en person, och personen läser texten och säger ja.',
    lamnar: 'Personens namn och samtycke.',
    ut: 'En person som har sagt ja.',
    knapp: 'Ny person',
    byggs: 'Kommer senare i bygget: att ta emot underlaget till dockan (etapp 6).',
  },
  '2-docka': {
    namn: 'Docka',
    ingress: 'Här ska du titta noga på dockan innan den får röra sig.',
    delar: [
      { namn: 'Ansikte', rad: 'Formen stämmer från alla håll.' },
      { namn: 'Ögon', rad: 'Blicken är levande och rak.' },
      { namn: 'Händer', rad: 'Alla fingrar är hela.' },
      { namn: 'En egen docka', rad: 'Har du redan en färdig docka lämnar du in den här och hoppar över steg 1.' },
    ],
    gor: 'Du ser dockan från alla håll och kontrollerar ansikte, ögon och händer.',
    lamnar: 'Underlaget från steg 1, eller en docka som redan är färdig.',
    ut: 'En godkänd docka, redo för rörelser.',
    knapp: 'Godkänn dockan',
    byggs: 'Kommer senare i bygget: att granska dockan (etapp 6).',
  },
  '3-rorelser': {
    namn: 'Rörelser',
    ingress: 'Här ser du allt som dealern kan göra i en runda, och vad som saknas.',
    delar: [
      { namn: 'Rundan', rad: 'Från vila till avslut, ett stadium i taget.' },
      { namn: 'Rutorna', rad: 'En ruta för varje kort till varje plats. Ett hål syns direkt.' },
      { namn: 'Rörelsen', rad: 'Var handen börjar och slutar, och vilka varianter som finns.' },
    ],
    gor: 'Du trycker på en ruta och ser rörelsen som hör dit.',
    lamnar: 'Inget nytt. Rörelserna som redan finns hämtas åt dig.',
    ut: 'En karta över det som finns och det som saknas.',
    knapp: 'Öppna kartan',
    byggs: 'Kommer senare i bygget: att skriva vad dealern ska göra och flytta eller radera ett klipp (etapp 6).',
  },
  '4-gra-studio': {
    namn: 'Grå studio',
    ingress: 'Välj bakgrund och bord och se scenen direkt. Spela sedan en hel hand.',
    delar: [
      { namn: 'Dealer', rad: 'Dockan från steg 2, med rörelserna från steg 3.' },
      { namn: 'Bakgrund', rad: 'Rummet bakom dealern. Du väljer på bild.' },
      { namn: 'Bord', rad: 'Bordets färg. Sko och slask går också att byta.' },
    ],
    gor: 'Du väljer delarna, ser scenen direkt och spelar en hel hand.',
    lamnar: 'Inget nytt. Du kan lägga till en egen färg.',
    ut: 'En färdig scen med dealer, bord och bakgrund.',
    knapp: 'Sätt ihop scenen',
    byggs: 'Kommer senare i bygget: att lägga till en egen bild (etapp 6).',
  },
  '5-lagg-ut': {
    namn: 'Lägg ut',
    ingress: 'Välj vilka bolag som ska få scenen. Innan du trycker ser du vilka spel som byter.',
    delar: [
      { namn: 'Scout', rad: 'Är förvalt. Spelet öppnas direkt.' },
      { namn: 'Andra bolag', rad: 'De får scenens dealer, bakgrund och bord bland sina val.' },
      { namn: 'Spelen som redan visar scenen', rad: 'De byter vid nästa runda. Bolagets egna val är kvar.' },
    ],
    gor: 'Du väljer ett eller flera bolag och trycker en gång.',
    lamnar: 'Scenen från steg 4.',
    ut: 'Ett spel hos Scout, och fler val för de andra bolagen.',
    knapp: 'Lägg ut',
    byggs: 'Kommer senare i bygget: en riktig bild av scenen (etapp 6).',
  },
};

/** Avdelningarna på studions första sida. rad säger i en mening vad man gör där. */
const avdelningar: Readonly<Record<Avdelning, { namn: string; rad: string }>> = {
  'skapa-dealer': { namn: 'Skapa dealer', rad: 'Gör en dealer, från en person eller en film.' },
  studion: { namn: 'Studion', rad: 'Se vad dealern kan, sätt ihop scenen och lägg ut den till bolagen.' },
};

const lista = new Intl.ListFormat('sv-SE', { type: 'conjunction' });
const DATUM = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'long', timeZone: 'Europe/Stockholm' });
const DAG = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Europe/Stockholm' });
/** Dagens nummer i Sverige. Räknat på dagen och inte på timmar, så att ett dygn med 23 eller 25 timmar inte flyttar den. */
const dagnummer = (tid: Date): number => Date.parse(DAG.format(tid)) / 86_400_000;

export const studio = {
  titel: 'Studion',
  tillChefen: 'Till chefens sidor',
  meny: 'Studions steg',
  rubrik: 'Från underlag till färdig scen',
  avdelningar,
  /** Stegen i en avdelning: Steg 1 och 2: Input och Docka. */
  stegen: (stegen: readonly { id: Stegid; nr: number }[]): string =>
    `Steg ${stegen[0]!.nr} ${stegen.length > 2 ? 'till' : 'och'} ${stegen.at(-1)!.nr}: ${lista.format(stegen.map(({ id }) => steg[id].namn))}`,
  /** Scenerna står i dörrens ordning, den senast sparade först. Alla hos Scout delar dem, så orden säger inte vem som sparade. */
  senaste: {
    rubrik: 'Senaste arbetet',
    rad: 'Scenerna som sparades senast.',
    tomt: 'Inga scener att visa. När du sparar en i Grå studio står den här.',
    /** I dag, i går eller datumet, efter svensk tid. Går databasens klocka före är det ändå i dag. */
    sparad: (tid: Date, nu: Date): string => {
      const dagar = dagnummer(nu) - dagnummer(tid);
      return `Sparad ${dagar <= 0 ? 'i dag' : dagar === 1 ? 'i går' : `den ${DATUM.format(tid)}`}.`;
    },
    fortsatt: 'Fortsätt',
    alla: 'Visa alla i Dina scener',
  },
  steg,

  // Samma rubriker i alla steg.
  gor: 'Vad du gör',
  lamnar: 'Vad du lämnar in',
  ut: 'Vad som kommer ut',
  inteByggt: 'Steget är inte byggt än',
  bladdra: 'Förra och nästa steg',
  forra: (namn: string) => `Tillbaka till ${namn}`,
  nasta: (namn: string) => `Nästa: ${namn}`,
  bildtext: 'Ett ritat exempel.',
  bilder: {
    docka: 'En grå docka rakt framifrån, med ringar runt ansikte, ögon och händer.',
    scen: 'En dealer vid ett grönt bord i ett grönt rum.',
  },

  loggaUt: 'Logga ut',
  // Svaret kan ha tappats på vägen efter att servern loggade ut. Därför påstår texten inget.
  gickInte: 'Vi vet inte om du är utloggad. Försök igen.',

  // Besked. Den andra delen av rubriken står i lime.
  tillStart: 'Till startsidan',
  fel: { rubrik: ['Något', 'gick fel'], ingress: 'Försök igen. Hjälper det inte, vänta en stund.', igen: 'Försök igen' },
  saknad: { rubrik: ['Sidan', 'finns inte'], ingress: 'Adressen kan vara fel, eller så är sidan borttagen.', tillStudion: 'Till studion' },
  nekad: { rubrik: ['Du har inte', 'tillgång'], ingress: 'Ditt konto får inte öppna studion. Logga ut om du har ett annat konto.' },
} as const;
