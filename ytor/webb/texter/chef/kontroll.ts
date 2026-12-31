// Chefens kontroll: pausa, öppna och ta bort ett spel, och stänga, öppna och ta bort ett bolag.
import { bolagsfel } from '../fel/bolag.ts';
import { publiceringsfel } from '../fel/publicering.ts';

/** Det som händer vid borden när ett spel pausas eller tas bort, och när bolaget stängs. Klockan vid bordet gör det. */
const VID_BORDEN = [
  'En insats som inte har fått kort går tillbaka.',
  'Är korten utdelade avgör bordet handen. Spelaren kan inte dra fler kort.',
  'Spelarnas saldo är kvar.',
] as const;

export type Fragord = { knapp: string; rubrik: string; foljder: readonly string[] };

/** Knapparna vid ett spel. */
export const spelet = {
  pausa: (namn: string): Fragord => ({
    knapp: 'Pausa',
    rubrik: `Pausa ${namn}?`,
    foljder: ['Spelarna kommer inte in förrän spelet öppnas igen.', ...VID_BORDEN],
  }),
  oppna: (namn: string): Fragord => ({ knapp: 'Öppna', rubrik: `Öppna ${namn}?`, foljder: ['Spelarna kan komma in och spela direkt.'] }),
} as const;

export const installningar = {
  titel: 'Inställningar',
  tillbaka: 'Till bolaget',
  rubrik: 'Bolaget',
  oppet: 'Bolaget är öppet.',
  avstangt: 'Bolaget är avstängt. Ingen når dess lobby eller spel.',
  scouts: 'Scouts eget bolag går varken att stänga eller ta bort.',
  stang: {
    rubrik: 'Stäng tills vidare',
    rad: 'Allt spel stannar tills du öppnar bolaget igen. Ett bolag måste vara stängt innan det kan tas bort.',
    fraga: {
      knapp: 'Stäng bolaget',
      rubrik: 'Stänga bolaget?',
      foljder: ['Ingen når bolagets lobby eller spel, och teamet kommer inte in på bolagets sidor.', ...VID_BORDEN, 'Du kan öppna bolaget igen.'],
    },
  },
  oppna: {
    rubrik: 'Öppna igen',
    rad: 'Lobbyn, spelen och teamets sidor går att nå igen.',
    fraga: {
      knapp: 'Öppna bolaget',
      rubrik: 'Öppna bolaget?',
      foljder: ['Lobbyn, spelen och teamets sidor går att nå igen.', 'Ett spel som var pausat är fortfarande pausat.'],
    },
  },
  taBort: { rubrik: 'Ta bort', rad: 'Går inte att ångra. Du får se vad som händer innan du bekräftar.' },
} as const satisfies Record<string, string | { rubrik: string; rad: string; fraga?: Fragord }>;

/** Fältet med bolagets namn på samma sida. */
export const bolagsnamn = {
  rubrik: 'Namn',
  rad: 'Namnet visas i lobbyn och för teamet. Adressen ändras inte.',
  etikett: 'Bolagets namn',
  brist: 'Skriv bolagets namn, med högst 120 tecken.',
  knapp: 'Spara',
} as const;

export const taBort = {
  rubrik: (namn: string) => `Ta bort ${namn}?`,
  provar: 'Kontrollerar vad som händer…',
  /** Något ändrades medan frågan stod på skärmen. */
  igen: 'Något har ändrats sedan du öppnade frågan. Läs en gång till och skriv namnet igen.',
  falt: {
    spel: 'Spelets namn',
    bolag: 'Bolagets namn',
    hjalp: (namn: string) => `Skriv ${namn} för att bekräfta.`,
    fel: 'Namnet stämmer inte. Skriv det precis som det står.',
  },
  spel: {
    knapp: 'Ta bort',
    /** Bara för ett spel som är öppet nu. */
    oppet: ['Spelet är öppet nu. Spelarna kommer inte in mer.', ...VID_BORDEN],
    alltid: ['Det går inte att ångra.', 'Resultatet, händelserna och spelets namn är kvar.', 'Adressen går inte att använda till ett nytt spel.'],
  },
  bolag: {
    knapp: 'Ta bort bolaget',
    spelen: (namnen: readonly string[]) => `Det här tas också bort: ${namnen.join(', ')}.`,
    alltid: [
      'Det går inte att ångra.',
      'Teamet kommer aldrig in igen, och adressen går inte att använda till ett nytt bolag.',
      'Resultatet, händelserna och bolagets namn är kvar.',
    ],
  },
} as const;

/** Varför bolaget inte går att ta bort. Samma ord är svaret från rutten, om det ändras medan frågan står på skärmen. */
export const hinder = {
  bolaget_oppet: 'Bolaget är öppet. Stäng det först.',
  har_spelare: 'Bolaget har spelare, och deras saldo skulle bli låst. Stäng först varje spelares konto för gott. Vill du behålla spelarna låter du bolaget vara stängt i stället.',
} as const;

/** Spelarna som hindrar, som länkar. Bara de första är med, och minst: det kan finnas fler än som gick att räkna. */
export const kvar = {
  lista: 'Spelare kvar',
  antal: (antal: number, minst: boolean) => `${minst ? 'Minst ' : ''}${antal} spelare kvar.`,
  forsta: (visade: number) => `Här är de första ${visade}.`,
  /** Alla som gick att läsa har ett stängt konto. */
  olasta: 'Bolaget har så många spelare att alla inte går att visa här.',
} as const;

/** Ett nej betyder nästan alltid att sidan är gammal. */
export const spelfel = {
  ...publiceringsfel,
  nekad: 'Bolagets spel går inte att ändra just nu. Läs in sidan igen.',
  saknas: 'Spelet eller bolaget finns inte längre. Läs in sidan igen.',
  inaktuell: 'Någon annan hann ändra spelet. Läs in sidan igen och se hur det är nu.',
} as const;

export const bolagsandringsfel = {
  ...bolagsfel,
  ...hinder,
  nekad: 'Bolaget går inte att ändra just nu. Läs in sidan igen.',
  saknas: 'Bolaget finns inte längre. Läs in sidan igen.',
  inaktuell: 'Någon annan hann ändra bolaget. Läs in sidan igen och se hur det är nu.',
  fel_namn: 'Namnet stämmer inte. Läs in sidan igen.',
} as const;
