// Orden i steg 5, Lägg ut. Bristerna och anmärkningarna är serverns egna meningar.
import type { Kollutfall, Laggutfall } from '../app/(studion)/5-lagg-ut/laggforsok.ts';

type Fel = Extract<Kollutfall | Laggutfall, { lage: 'fel' }>['fel'];

const lista = (namnen: readonly string[]): string => new Intl.ListFormat('sv').format(namnen);

/** Vad som hände, och vad man kan göra. Namnet står aldrig i ett fel. */
const fel: Readonly<Record<Fel, string>> = {
  saknas: 'Scenen finns inte längre. Öppna en annan bland dina scener.',
  personens_namn: 'Scenen behöver ett annat namn, för det syns för spelarna. Byt namnet i steg 4 och spara.',
  andrat: 'Något har ändrats sedan du öppnade sidan. Ladda om den och välj igen.',
  samtidigt: 'Ett bolag ändrades samtidigt, och inget lades ut. Försök en gång till.',
  utloggad: 'Du är utloggad. Ladda om sidan och logga in igen.',
  nekad: 'Ditt konto får inte göra det här.',
  oklart: 'Vi vet inte om scenen lades ut. Tryck på Lägg ut igen. Den läggs aldrig ut två gånger.',
  olast: 'Scenen gick inte att hämta.',
  gick_inte: 'Det gick inte. Ladda om sidan och försök igen.',
};

export const laggUt = {
  ingen: {
    rubrik: 'Ingen scen är vald',
    rad: 'Sätt ihop en scen i steg 4 och spara den. Sedan lägger du ut den här.',
    sattIhop: 'Sätt ihop en scen',
  },
  hamtar: 'Hämtar scenen …',
  igen: 'Försök igen',

  scen: 'Scenen',
  sparat: 'Det du har sparat läggs ut. Ändringar som inte är sparade kommer inte med. Valen av klipp i steg 3 och 4 följer med, och gäller i varje scen med samma dealer när den läggs ut nästa gång.',
  andra: 'Ändra scenen',

  bolag: 'Vilka bolag får scenen?',
  har: 'Har redan scenen.',
  harScout: 'Har redan ett spel med scenen.',
  avstangt: 'Avstängt. Det går inte att välja.',

  foljder: 'Det här händer',
  saknas: 'Det här saknas',
  saknasRad: 'Scenen går inte att lägga ut än.',
  oforandrad: 'Scenen är inte ändrad sedan den lades ut. Spelen som visar den fortsätter som förut.',
  byter: 'De här spelen byter vid nästa runda. En runda som pågår spelas klart som den är.',
  ingaSpel: 'Inget spel visar scenen än.',
  nyttNamn: 'Bolagen får se scenens nya namn. Spel som redan finns behåller sina namn.',
  nyttSpel: 'Scout får ett nytt spel med scenens namn. Det öppnas direkt.',
  farValja: (bolagen: readonly string[]): string => `${lista(bolagen)} får scenen bland sina val i Nytt spel.`,
  spelen: lista,
  nyttBord: (spelen: readonly string[]): string => `Bordet byts till scenens på ${lista(spelen)}. Bolagets eget passar inte dealern.`,

  utanBild: 'Scenen läggs ut utan egen bild. På korten visas en ritad bild.',
  knapp: 'Lägg ut',
  hinder: {
    brister: 'Rätta det som saknas först.',
    valj: 'Välj minst ett bolag.',
    oforandrat: 'Välj ett bolag till om fler ska få scenen.',
  },
  fel,

  krock: {
    rubrik: 'Scenen har ändrats i en annan flik',
    rad: 'Inget är utlagt. Här är det som är sparat nu.',
    visa: 'Fortsätt med det sparade',
  },

  kvitto: {
    rubrik: 'Scenen är utlagd',
    utlaggning: (nr: number): string => `Utläggning ${nr}`,
    bolag: 'De här bolagen har scenen',
    byter: 'De här spelen byter vid nästa runda',
    nyttSpel: (namn: string): string => `Scout har ett nytt spel, ${namn}. Det är öppet nu.`,
    lobbyn: 'Till Scouts lobby',
    fler: 'Lägg ut till fler bolag',
  },
} as const;
