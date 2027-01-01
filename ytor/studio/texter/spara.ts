// Orden i steg 4 för att spara scenen, och för krocken när två flikar har ändrat samma scen.
import type { Lasfel, Sparfel } from '../app/(studion)/4-gra-studio/sparforsok.ts';

/** Vad som hände, och vad man kan göra. Namnet står aldrig i ett fel. */
const fel: Readonly<Record<Sparfel | Lasfel, string>> = {
  namnet: 'Skriv ett namn på högst 120 tecken.',
  personens_namn: 'Namnet syns för spelare och finns kvar i spelens adresser. Välj ett annat.',
  saknas: 'Scenen finns inte längre. Trycker du på Spara blir det du ser en ny scen.',
  ogiltigt: 'Något du har valt går inte att spara. Ladda om sidan och välj igen.',
  utloggad: 'Du är utloggad. Ladda om sidan och logga in igen.',
  nekad: 'Ditt konto får inte göra det här.',
  oklart: 'Vi vet inte om det sparades. Försök igen. Det sparas aldrig två gånger.',
  andrades: 'En annan flik ändrade scenen samtidigt. Tryck på Spara en gång till.',
  olast: 'Scenen gick inte att hämta.',
  gick_inte: 'Det gick inte att spara. Ladda om sidan och försök igen.',
};

export const spara = {
  omradet: 'Spara scenen',
  namn: 'Scenens namn',
  hjalp: 'Namnet syns för spelarna. Skriv inte en verklig persons namn.',
  spara: 'Spara',
  angra: 'Ångra',
  dinaScener: 'Dina scener',
  hamtar: 'Hämtar scenen som är sparad …',
  igen: 'Försök igen',
  andrat: 'Du har ändringar som inte är sparade.',
  /** Det sparade har ett val som inte går att visa, till exempel en dealer som är borta. */
  borta: 'Något i den sparade scenen går inte att välja längre. Sparar du gäller det du ser nu.',
  besked: {
    sparat: 'Sparat',
    jamkat: 'Sparat. Det som ändrades i en annan flik är också med.',
    tillbaka: 'Det sparade är tillbaka.',
  },
  fel,

  krock: {
    rubrik: 'Scenen har ändrats i en annan flik',
    rad: 'Välj vad som ska gälla och tryck på Spara. Inget ändras innan dess.',
    mitt: 'Ditt',
    sparat: 'Det sparade',
    delar: { namn: 'Namn', utseende: 'Utseende' },
    /** Ett val som den här sidan inte känner till. */
    okant: 'går inte att visa här',
  },
} as const;
