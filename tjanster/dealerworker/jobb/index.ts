// Vilka jobb dealerworkern kan göra. En typ som saknas här hämtas aldrig ur kön.
import type { Jobbkoder } from '../typer.ts';
import { skapaBakaRorelser } from './baka-rorelser.ts';
import { skapaLasTagning } from './las-tagning.ts';
import { lattaVarianter } from './latta-varianter.ts';
import { raderaPerson } from './radera-person.ts';
import { taEmotDocka } from './ta-emot-docka.ts';
import { tvattaBild } from './tvatta-bild.ts';
import { skapaKopaVyer } from './vyer.ts';
import { skapaKopaYta } from './yta.ts';

export const JOBBKODER: Jobbkoder = {
  'radera-person': raderaPerson,
  'las-tagning': skapaLasTagning(),
  'ta-emot-docka': taEmotDocka,
  'tvatta-bild': tvattaBild,
  'latta-varianter': lattaVarianter,
  // Utan koppling: ett sådant jobb tar slut med leverantor, och inget skickas.
  'kopa-vyer': skapaKopaVyer(),
  'kopa-yta': skapaKopaYta(),
  'baka-rorelser': skapaBakaRorelser(),
};
