// Borden som alltid finns att välja: samma bord i fyra färger. Ett bolags egna bord kommer ur databasen, inte härifrån.
// Källa: casino 27cce132d, studion/entre/scen.mjs.
import type { Bord } from './format.ts';
import { MATT } from './matt.ts';

const TRA = '#5a5f63';
const { form } = MATT;

/** Förvalet först. */
export const BORDEN: readonly [Bord, ...Bord[]] = [
  { id: 'grafit', namn: 'Grafit', form, filt: '#2c2b29', tryck: '#d6ff3a', tra: TRA },
  { id: 'casinogron', namn: 'Casinogrön', form, filt: '#0f5540', tryck: '#e9dcb4', tra: TRA },
  { id: 'vinrod', namn: 'Vinröd', form, filt: '#6a1a2c', tryck: '#f0d9b0', tra: TRA },
  { id: 'nattbla', namn: 'Nattblå', form, filt: '#1a3266', tryck: '#cfe0ff', tra: TRA },
];
