// De fasta bakgrunderna. De behöver ingen bild och finns därför alltid. Den första är förvalet.
import type { Bakgrund } from './format.ts';

/**
 * Den enda gröna i repot, sRGB 2, 168, 63: samma som i filmmodellens ankarbilder. Fonden i 3D, kommande ankarbilder och det som
 * friläggningen utgår från läser den här. Skriv aldrig ett eget grönt någon annanstans: två gröna ger en sämre friläggning.
 * Byts färgen ska radens id bytas med, i OMGJORDA i innehall/scener/rader.ts.
 */
export const GRONT = '#02a83f';

export const FASTA: readonly [Bakgrund, ...Bakgrund[]] = [
  { id: 'gron', namn: 'Grön', visning: { slag: 'farg', farg: GRONT }, ursprung: null },
  { id: 'studio', namn: 'Studio', visning: { slag: 'studio' }, ursprung: null },
];
