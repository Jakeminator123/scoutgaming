// Studions alla ord. Bara svenska: här arbetar bara Scouts utvecklare.
import type { Avdelning, Stegid } from '../steg.ts';

type Stegtext = {
  namn: string;
  /** Raden under namnet på studions första sida. */
  rad: string;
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
    rad: 'Skanna, filma eller ladda upp bilder',
    ingress: 'Här ska du visa hur dealern ser ut.',
    delar: [
      { namn: 'Skanna huvudet', rad: 'Bäst resultat', tips: ['Sätt dig i jämnt ljus.', 'Håll telefonen i ögonhöjd.', 'Vrid huvudet sakta åt båda hållen.'] },
      { namn: 'Ladda upp film', rad: 'En kort film räcker', tips: ['Filma hela överkroppen.', 'Visa båda händerna.', 'Titta in i kameran och vrid sedan på huvudet.'] },
      { namn: 'Ladda upp bilder', rad: 'Minst fem bilder', tips: ['Ta en bild rakt framifrån.', 'Ta två bilder från varje sida.', 'Ta en bild på händerna.'] },
    ],
    gor: 'Du väljer ett av de tre sätten och följer några korta råd.',
    lamnar: 'En skanning, en film eller bilder på en och samma person.',
    ut: 'Underlaget till dockan i steg 2.',
    knapp: 'Lämna in',
    byggs: 'Kommer senare i bygget: att lämna in underlaget (etapp 6).',
  },
  '2-docka': {
    namn: 'Docka',
    rad: 'Titta på dockan och godkänn den',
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
    rad: 'Se vad dealern kan och vad som saknas',
    ingress: 'Här ska du se allt som dealern kan göra i en runda.',
    delar: [
      { namn: 'Rundan', rad: 'Från vila till avslut, ett stadium i taget.' },
      { namn: 'Rutorna', rad: 'En ruta för varje kort till varje plats. Ett hål syns direkt.' },
      { namn: 'Rörelsen', rad: 'Var handen börjar och slutar, och vilka varianter som finns.' },
    ],
    gor: 'Du trycker på en ruta och ser rörelsen som hör dit.',
    lamnar: 'Inget nytt. Rörelserna som redan finns hämtas åt dig.',
    ut: 'En karta över det som finns och det som saknas.',
    knapp: 'Öppna kartan',
    byggs: 'Kommer i nästa del av bygget: kartan (5d).',
  },
  '4-gra-studio': {
    namn: 'Grå studio',
    rad: 'Sätt ihop dealer, bord och bakgrund',
    ingress: 'Här ska dealer, bord och bakgrund bli en scen.',
    delar: [
      { namn: 'Dealer', rad: 'Dockan från steg 2, med rörelserna från steg 3.' },
      { namn: 'Bakgrund', rad: 'Rummet bakom dealern. Du väljer på bild.' },
      { namn: 'Bord', rad: 'Bordets färg. Sko och slask går också att byta.' },
    ],
    gor: 'Du väljer delarna och ser scenen direkt.',
    lamnar: 'Dockan och rörelserna, och en egen bakgrund om du vill.',
    ut: 'En färdig scen med dealer, bord och bakgrund.',
    knapp: 'Sätt ihop scenen',
    byggs: 'Kommer i nästa del av bygget: scenen (3b). Att spara den kommer senare (etapp 6).',
  },
  '5-lagg-ut': {
    namn: 'Lägg ut',
    rad: 'Välj vilka bolag som får scenen',
    ingress: 'Här ska den färdiga scenen ut till bolagen.',
    delar: [
      { namn: 'Scout', rad: 'Är förvalt. Spelet öppnas direkt.' },
      { namn: 'Andra bolag', rad: 'De får scenens dealer, bakgrund och bord bland sina val.' },
      { namn: 'Ifyllt åt dig', rad: 'Spelets namn, språk och gräns för insatsen.' },
    ],
    gor: 'Du väljer ett eller flera bolag och trycker en gång.',
    lamnar: 'Scenen från steg 4.',
    ut: 'Ett spel hos Scout, och fler val för de andra bolagen.',
    knapp: 'Lägg ut',
    byggs: 'Kommer senare i bygget: att lägga ut till bolagen (etapp 6).',
  },
};

const avdelningar: Readonly<Record<Avdelning, { namn: string; rad: string }>> = {
  'skapa-dealer': { namn: 'Skapa dealer', rad: 'Hur ser dealern ut?' },
  studion: { namn: 'Studion', rad: 'Vad kan dealern göra, och var?' },
};

export const studio = {
  titel: 'Studion',
  tillChefen: 'Till chefens sidor',
  meny: 'Studions steg',
  rubrik: 'Från underlag till färdig scen',
  ingress: 'Först gör du en dealer. Sedan får dealern rörelser och ett rum. Den färdiga scenen lägger du ut till bolagen.',
  borja: 'Börja med steg 1',
  avdelningar,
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
    karta: 'En karta med en ruta för varje kort till varje plats. De flesta rutorna är ifyllda och några är tomma.',
    scen: 'En dealer vid ett grönt bord i ett grönt rum.',
  },
  kartan: { plats: 'Plats', kort: 'Kort', dealern: 'Dealern' },

  loggaUt: 'Logga ut',
  // Svaret kan ha tappats på vägen efter att servern loggade ut. Därför påstår texten inget.
  gickInte: 'Vi vet inte om du är utloggad. Försök igen.',

  // Besked. Den andra delen av rubriken står i lime.
  tillStart: 'Till startsidan',
  fel: { rubrik: ['Något', 'gick fel'], ingress: 'Försök igen. Hjälper det inte, vänta en stund.', igen: 'Försök igen' },
  saknad: { rubrik: ['Sidan', 'finns inte'], ingress: 'Adressen kan vara fel, eller så är sidan borttagen.', tillStudion: 'Till studion' },
  nekad: { rubrik: ['Du har inte', 'tillgång'], ingress: 'Ditt konto får inte öppna studion. Logga ut om du har ett annat konto.' },
} as const;
