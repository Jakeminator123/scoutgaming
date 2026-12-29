// Ett enkelt bord: en platt skiva med filt och en kant på de tre sidor där dealern inte står.
import { skrivGlb } from './glb.ts';
import type { Yta } from './glb.ts';
import { laggKloss } from './kloss.ts';
import type { Punkt } from './typer.ts';

/** Bordets halva bredd, och var det börjar vid dealern och slutar vid spelarna. */
const BORD = { bredd: 0.8, dealern: -1.55, spelarna: -0.65 } as const;

export function provbord(): Uint8Array<ArrayBuffer> {
  const filt: Yta = { platser: [], normaler: [], trianglar: [] };
  const kant: Yta = { platser: [], normaler: [], trianglar: [] };
  const lada = (yta: Yta, [x1, x2]: [number, number], [y1, y2]: [number, number], [z1, z2]: [number, number]): void => {
    const ande = (z: number) => ({ mitt: [(x1 + x2) / 2, (y1 + y2) / 2, z] as Punkt, sida: (x2 - x1) / 2, upp: (y2 - y1) / 2 });
    laggKloss(yta, ande(z1), ande(z2));
  };
  const { bredd, dealern, spelarna } = BORD;
  lada(filt, [-bredd, bredd], [-0.04, 0], [dealern, spelarna]);
  lada(kant, [-bredd - 0.08, -bredd], [-0.06, 0.02], [dealern, spelarna]);
  lada(kant, [bredd, bredd + 0.08], [-0.06, 0.02], [dealern, spelarna]);
  lada(kant, [-bredd - 0.08, bredd + 0.08], [-0.06, 0.02], [spelarna, spelarna + 0.08]);
  return skrivGlb({
    noder: [{ namn: 'bord' }],
    rot: 0,
    ytor: [
      { material: 'filt', farg: [0.03, 0.09, 0.07], yta: filt },
      { material: 'kant', farg: [0.01, 0.012, 0.02], yta: kant },
    ],
  });
}
