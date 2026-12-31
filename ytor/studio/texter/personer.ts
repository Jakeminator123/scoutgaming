// Orden på steg 1: personerna, samtycket och sätten att få en ny dealer. Texten som personen läser står i innehall/personer.
import type { Kortlage } from '@scout/innehall-personer/format';
import type { Satt } from '../app/(skapa-dealer)/1-input/ny-dealer.tsx';
import type { Personfel } from '../app/(skapa-dealer)/1-input/personforsok.ts';

const lagen: Readonly<Record<Kortlage, string>> = {
  'samtycke-saknas': 'Samtycke saknas',
  'bevis-saknas': 'Bevis saknas',
  klar: 'Klar att använda',
  raderas: 'Raderas',
  raderad: 'Raderad',
};

/** Vad som hände, och vad man kan göra. Namnet står aldrig i ett fel. */
const fel: Readonly<Record<Personfel, string>> = {
  namnet: 'Skriv ett namn på högst 120 tecken.',
  utloggad: 'Du är utloggad. Ladda om sidan och logga in igen.',
  nekad: 'Ditt konto får inte göra det här.',
  inaktuell: 'Texten har ändrats. Ladda om sidan och läs den nya.',
  borta: 'Personen raderas eller finns inte längre. Ladda om sidan.',
  oklart: 'Vi vet inte om det sparades. Försök igen. Det sparas aldrig två gånger.',
  gick_inte: 'Det gick inte att spara. Ladda om sidan och försök igen.',
};

export const personer = {
  rubrik: 'Personer',
  rad: 'En dealer får bara likna en verklig person som har sagt ja.',
  tomt: 'Inga personer än',
  tomtRad: 'Tryck på Ny person för att lägga till den första.',
  utanNamn: 'Raderad person',
  lagen,

  /** Står överst så länge texten är ett utkast. */
  utkast: {
    rubrik: 'Texten som personen läser är ett utkast',
    rader: [
      'Ett samtycke sparas, men det räknas inte förrän texten är godkänd.',
      'Skriv bara påhittade namn tills vidare. En person går inte att ta bort här förrän senare i bygget.',
    ],
  },

  ny: {
    knapp: 'Ny person',
    rubrik: 'Ny person',
    namn: 'Namn',
    hjalp: 'Namnet syns bara här i studion.',
    hjalpUtkast: 'Skriv ett påhittat namn. Det syns bara här i studion.',
    spara: 'Spara',
    sparad: 'Personen är sparad. Nu ska personen läsa texten.',
  },

  texten: {
    knapp: 'Läs texten',
    rubrik: 'Det här säger du ja till',
    utkast: 'Texten är ett utkast. Ett ja sparas, men det räknas inte än.',
    lamnat: 'Samtycket är lämnat',
    sparat: 'Samtycket är sparat. Nu saknas beviset.',
    sparatUtkast: 'Samtycket är sparat. Texten är ett utkast, så det räknas inte än.',
  },

  taEmot: {
    knapp: 'Ta emot',
    utanSamtycke: 'Låst tills personen har sagt ja till en godkänd text.',
    utanBevis: 'Låst tills beviset för samtycket finns. Det går att lämna in senare i bygget.',
    kommer: 'Låst än. Att ta emot filer kommer senare i bygget.',
  },
  raderas: 'Allt om personen tas bort. Det kan ta en stund.',
  raderad: 'Allt om personen är borttaget.',

  avbryt: 'Avbryt',
  fel,
} as const;

const satt: Readonly<Record<Satt['id'], { namn: string; rad: string }>> = {
  bilder: { namn: 'Bilder, film eller kamera', rad: 'Vi bygger dealern av det du lämnar.' },
  'fardig-figur': { namn: 'Färdig figur', rad: 'Vi gör så att den kan röra sig.' },
  'fardig-docka': { namn: 'Färdig docka', rad: 'Den är klar att granska.' },
  filmdealer: { namn: 'Filmdealer', rad: 'En dealer av färdiga filmklipp, utan docka.' },
};

export const nyDealer = {
  rubrik: 'Ny dealer',
  rad: 'Fyra sätt att börja.',
  kommer: 'Kommer',
  satt,
} as const;
