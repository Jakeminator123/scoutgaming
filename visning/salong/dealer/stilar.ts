// Platshållarnas utseenden. Ren data, så att listan går att läsa utan att någon figur byggs. Huden är alltid porslin eller sten, aldrig
// en människas hudfärg: ingen ska tro att dealern föreställer någon.
import type { Dealerstil } from '../typer.ts';

/** Den första är den som visas om ingen har valt. Varje stil har en egen figur, se `index.ts`. */
export const STILAR: readonly [Dealerstil, ...Dealerstil[]] = [
  { id: 'elfenben', namn: 'Elfenben', hud: '#faf6ef', har: '#35363b', skjorta: '#f6f7f8', vast: '#1b1c1e', accent: '#d6ff3a' },
  { id: 'grafit', namn: 'Grafit', hud: '#535861', har: '#1a1b1f', skjorta: '#212328', vast: '#ddd5c6', accent: '#d6ff3a' },
];
