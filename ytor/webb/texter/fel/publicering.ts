// Felen när någon ändrar, öppnar, pausar eller tar bort ett spel. Bara på svenska, som sidorna.
import type { FelKod } from '@scout/grund-publicering';

/** En mening per kod. En kod som saknas är ett typfel. */
export const publiceringsfel: Readonly<Record<FelKod, string>> = {
  nekad: 'Du får inte ändra bolagets spel.',
  saknas: 'Spelet finns inte längre.',
  inaktuell: 'Någon annan hann ändra spelet. Ladda om sidan och försök igen.',
  nyckel_anvand: 'Du har redan sparat det här med andra val. Ladda om sidan och försök igen.',
  scout_paus: 'Scout har pausat spelet. Bara Scout kan öppna det igen.',
  radering_paus: 'Spelet är pausat för att dealern är borttagen. Det går inte att öppna igen.',
  opublicerat: 'Spelet är inte publicerat än. Publicera det först.',
  borttaget: 'Spelet är borttaget och går inte att ändra.',
  adress_upptagen: 'Ett annat spel har redan den adressen. Välj en annan.',
  fel_namn: 'Namnet stämmer inte. Skriv spelets namn precis som det står.',
  scen_ej_tilldelad: 'Bolaget har inte den scenen längre. Välj en annan.',
  scen_ej_godkand: 'Scenen går inte att använda än. Välj en annan.',
  for_manga_namn: 'Spelet har bytt adress för många gånger. Behåll den som är nu.',
  ogiltigt: 'Kontrollera valen för spelet och försök igen.',
  lagring: 'Vi når inte spelet just nu. Försök igen om en stund.',
};
