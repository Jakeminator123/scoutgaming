// De fasta bakgrunderna. De behöver ingen bild och finns därför alltid. Den första är förvalet.
import type { Bakgrund } from './format.ts';

export const FASTA: readonly [Bakgrund, ...Bakgrund[]] = [
  // Samma gröna som i filmerna, så att en film och scenen i 3D får samma bakgrund.
  { id: 'gron', namn: 'Grön', visning: { slag: 'farg', farg: '#00b140' }, ursprung: null },
  { id: 'studio', namn: 'Studio', visning: { slag: 'studio' }, ursprung: null },
];
