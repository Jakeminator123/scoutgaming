// Vilka jobb dealerworkern kan göra. En typ som saknas här hämtas aldrig ur kön.
import type { Jobbkoder } from '../typer.ts';
import { skapaLasTagning } from './las-tagning.ts';
import { raderaPerson } from './radera-person.ts';

export const JOBBKODER: Jobbkoder = {
  'radera-person': raderaPerson,
  'las-tagning': skapaLasTagning(),
};
