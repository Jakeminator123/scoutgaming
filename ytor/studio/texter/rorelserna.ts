// Orden på kortet Rörelserna på steg 2. Hur det går medan de görs står i jobb.ts.
import type { Rorelsefel } from '../app/(skapa-dealer)/2-docka/rorelselaget.ts';

/** Vad som hände när någon tryckte, och vad man kan göra. */
const fel: Readonly<Record<Rorelsefel, string>> = {
  utloggad: 'Du är utloggad. Ladda om sidan och logga in igen.',
  // Servern säger inte vilket av de två det är.
  nekad: 'Det gick inte. Dockor som liknar en verklig person går inte att göra klara än. Annars saknar ditt konto rätten.',
  samtycke: 'Personens ja saknas eller gäller inte längre. Ordna det på steg 1 och försök sedan igen.',
  pagar_redan: 'Några av rörelserna görs redan. Vänta tills de är klara och försök sedan igen.',
  avbryts: 'Det förra försöket håller på att avbrytas. Vänta en stund och försök igen.',
  inaktuell: 'Rörelserna går inte att göra för den här dockan längre.',
  oklart: 'Vi vet inte om det kom igång. Försök igen. Inget görs dubbelt.',
  gick_inte: 'Det gick inte att börja. Ladda om sidan och försök igen.',
};

/** Rörelserna räknas efter alla, och klara efter hur många som är det: 1 av 3 rörelser är klar, 2 av 3 är klara. */
const nagra = (klara: number, alla: number): string =>
  `${klara} av ${alla} ${alla === 1 ? 'rörelse' : 'rörelser'} är ${klara === 1 || alla === 1 ? 'klar' : 'klara'}.`;

export const rorelserna = {
  rubrik: 'Rörelserna',
  gor: 'Gör klara rörelserna',
  om: 'Gör om',
  omRad: 'Det som saknas eller har ändrats räknas ut igen.',
  /** Inget saknas. Då kan ett tryck sluta utan att något räknades. */
  omAllaKlara: 'Bara det som har ändrats räknas ut igen. Har inget ändrats blir allt som förut.',
  gors: 'Rörelserna görs klara',
  avAlla: (klara: number, alla: number): string => `${klara} av ${alla}`,

  nagra,
  /** Bara när inget saknas. */
  allaKlara: (alla: number): string => (alla === 1 ? 'Rörelsen är klar.' : `Alla ${alla} rörelser är klara.`),
  /** Det sista försöket gick klart, men några gick inte att göra. */
  medSaknade: (klara: number, alla: number): string => `${nagra(klara, alla)} ${alla - klara} saknas.`,
  /** Efter ett klart försök: så många gick inte att göra om. De räknas som klara, för de gamla går att spela. */
  gamla: (antal: number): string => `${antal} gick inte att göra om, så ${antal === 1 ? 'den gamla' : 'de gamla'} finns kvar.`,
  /** Inget saknas, men det sista försöket misslyckades. Skälet står under. */
  inteOm: (alla: number): string => `Det gick inte att göra om ${alla === 1 ? 'den' : 'alla'}.`,

  garInte: 'Rörelserna går inte att göra om för den här dockan.',
  /** Listan över rörelserna är inte inlagd. */
  ingenLista: 'Rörelserna går inte att göra klara här än.',
  /** Jobbet kunde inte göra någon av dem som var kvar: ingen är klar än, några saknas, eller så skulle de bara göras om. */
  underlag: {
    ingen: 'Ingen rörelse gick att göra. Dockans fil eller filerna till rörelserna saknas eller duger inte.',
    saknade: 'De som saknas gick inte att göra. Filerna till dem saknas eller duger inte.',
    om: 'Filerna till rörelserna saknas eller duger inte. De gamla rörelserna finns kvar.',
  },
  fel,
} as const;
