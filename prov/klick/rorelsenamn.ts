// En bakad rörelses namn: handlingen, målet och ankarna, som `ge-kort.p2.h1.k3.A2.3-A2.3`. Samma namn som `filnamn` i studions
// steg 3 räknar ur kartan. dockmappen.test.ts fäller den dag de två skiljer sig.
import type { Bakhuvud } from '@scout/innehall-rigg/bakfil';

type Vagen = Pick<Bakhuvud, 'handling' | 'fran' | 'till'> & Partial<Pick<Bakhuvud, 'plats' | 'hand' | 'kort' | 'riktning'>>;

export const rorelsenamn = ({ handling, plats, hand, kort, riktning, fran, till }: Vagen): string =>
  [handling, plats && `p${plats}`, hand && `h${hand}`, kort && `k${kort}`, riktning, `${fran.namn}-${till.namn}`].filter(Boolean).join('.');
