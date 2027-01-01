// Vilka jobb dealerworkern kan göra. En typ som saknas här hämtas aldrig ur kön.
import type { Jobbkoder } from '../typer.ts';
import { skapaLasTagning } from './las-tagning.ts';
import { raderaPerson } from './radera-person.ts';
import { skapaKopaVyer } from './vyer.ts';
import { skapaKopaYta } from './yta.ts';

export const JOBBKODER: Jobbkoder = {
  'radera-person': raderaPerson,
  'las-tagning': skapaLasTagning(),
  // Utan koppling: ett sådant jobb tar slut med leverantor, och inget skickas.
  'kopa-vyer': skapaKopaVyer(),
  'kopa-yta': skapaKopaYta(),
};
