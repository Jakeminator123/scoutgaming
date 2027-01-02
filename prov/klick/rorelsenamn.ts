// En bakad rörelses namn: handlingen, målet och ankarna, som `ge-kort.p2.h1.k3.A2.3-A2.3`. Samma namn som `filnamn` i studions
// steg 3 räknar ur kartan. dockmappen.test.ts fäller den dag de två skiljer sig.
import type { Bakhuvud } from '@scout/innehall-rigg/bakfil';

/** Källhanden står inte i en bakad fil än, men på kartan. */
type Vagen = Pick<Bakhuvud, 'handling' | 'fran' | 'till'> & Partial<Pick<Bakhuvud, 'plats' | 'hand' | 'kort' | 'riktning'>> & { readonly franHand?: number };

export const rorelsenamn = ({ handling, plats, hand, kort, riktning, franHand, fran, till }: Vagen): string =>
  [handling, plats && `p${plats}`, hand && `h${hand}`, kort && `k${kort}`, riktning, franHand && `f${franHand}`, `${fran.namn}-${till.namn}`].filter(Boolean).join('.');
