// Samma giv två gånger, byggd i kod. Med den startar Gammalt och nytt när servern saknar någon av mapparna.
// Den nya är längre i första ledet och har handen närmare kortet, så att de två aldrig går att förväxla.
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Givpar, Givruta, Givsida } from '../kontrakt.ts';
import type { Punkt } from '../provdocka/typer.ts';

const SKON: Punkt = [0.4, 0.03, -1.41];
const PLATSEN = kortplats('P2H1C1').mitt;

const pa = (a: Punkt, b: Punkt, del: number): Punkt => [a[0] + (b[0] - a[0]) * del, a[1] + (b[1] - a[1]) * del, a[2] + (b[2] - a[2]) * del];

/** En hand med pekfingrets topp i `topp`. De andra punkterna ligger bakåt och uppåt därifrån. */
const handen = ([x, y, z]: Punkt): Punkt[] =>
  Array.from({ length: 21 }, (_, nr): Punkt => {
    const finger = nr === 0 ? 2 : Math.floor((nr - 1) / 4);
    const bak = nr === 0 ? 4 : 3 - ((nr - 1) % 4);
    return [x + (1 - finger) * 0.018, y + bak * 0.012 + Math.abs(finger - 1) * 0.004, z - bak * 0.03];
  });

/** Kortet går från skon till platsen och ligger där i första ledets sista ruta. Sedan går handen tillbaka. */
function sidan(namn: string, [dit, hem]: readonly [number, number], mm: number, bakat: number): Givsida {
  const landning = dit - 1;
  const rutor = Array.from({ length: dit + hem - 1 }, (_, ruta): Givruta => {
    const lagt = ruta >= landning;
    const kort = pa(SKON, PLATSEN, Math.min(1, ruta / landning));
    const [x, y, z] = lagt ? pa(PLATSEN, SKON, (ruta - landning) / (hem - 1)) : kort;
    return {
      hoger: handen([x, y + mm / 1000, z]),
      vanster: handen([-0.25, 0.05, -1.5]),
      kort: { mitt: kort, lang: [0, 0, 1], fram: [0, 1, 0] },
    };
  });
  return {
    bilderPerSekund: 30,
    kamera: { ...MATT.kamera, bakat },
    led: [dit, hem].map((antal, nr) => ({ avtryck: `ritad-${namn}-${nr + 1}`, rutor: antal })),
    rutor,
    landning,
  };
}

export const ritadGiv = (): Givpar => ({ gammal: sidan('gammal', [20, 16], 12, 0.3), ny: sidan('ny', [24, 16], 5, 0) });
