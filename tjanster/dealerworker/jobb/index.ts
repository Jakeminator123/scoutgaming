// Vilka jobb dealerworkern kan göra. En typ som saknas här hämtas aldrig ur kön.
import type { Jobbkoder } from '../typer.ts';
import { skapaBakaRorelser } from './baka-rorelser.ts';
import { skapaByggDocka } from './dockbygge.ts';
import { skapaKapaTagning } from './kapa-tagning.ts';
import { skapaLasTagning } from './las-tagning.ts';
import { skapaLattaVarianter } from './latta-varianter.ts';
import { raderaPerson } from './radera-person.ts';
import { skapaTaEmotDocka } from './ta-emot-docka.ts';
import { tvattaBild } from './tvatta-bild.ts';
import { skapaKopaVyer } from './vyer.ts';
import { skapaKopaYta } from './yta.ts';

export const JOBBKODER: Jobbkoder = {
  'radera-person': raderaPerson,
  'las-tagning': skapaLasTagning(),
  'ta-emot-docka': skapaTaEmotDocka(),
  'tvatta-bild': tvattaBild,
  'latta-varianter': skapaLattaVarianter(),
  // Utan koppling: ett sådant jobb tar slut med leverantor, och inget skickas.
  'kopa-vyer': skapaKopaVyer(),
  'kopa-yta': skapaKopaYta(),
  'baka-rorelser': skapaBakaRorelser(),
  'kapa-tagning': skapaKapaTagning(),
  'bygg-docka': skapaByggDocka(),
};
