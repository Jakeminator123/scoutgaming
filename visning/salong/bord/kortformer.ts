// Formerna på korten: de fyra färgerna och märket på baksidan. Aldrig som tecken, för en telefon kan byta dem mot bildtecken.
// Källa: casino 83a6bc8, studion/entre/scen.mjs (märket), och visning/scen3d/kortbild.ts (färgerna).
import type { Kort } from '../typer.ts';

type Pensel = CanvasRenderingContext2D;

/** En form: startpunkten, och sedan raka linjer (två tal) eller böjda (sex tal, som bezierCurveTo). */
type Form = readonly (readonly number[])[];

const cirkel = (x: number, y: number, r: number): Form => {
  const k = r * 0.5523;
  return [
    [x, y - r],
    [x + k, y - r, x + r, y - k, x + r, y],
    [x + r, y + k, x + k, y + r, x, y + r],
    [x - k, y + r, x - r, y + k, x - r, y],
    [x - r, y - k, x - k, y - r, x, y - r],
  ];
};
const FOT: Form = [[-0.035, 0.1], [0.035, 0.1], [0.05, 0.32, 0.1, 0.44, 0.22, 0.5], [-0.22, 0.5], [-0.1, 0.44, -0.05, 0.32, -0.035, 0.1]];

/** I en ruta från -0,5 till 0,5, med y nedåt. */
const FORMER: Readonly<Record<Kort['s'], readonly Form[]>> = {
  '♠': [
    [
      [0, -0.5],
      [0.09, -0.31, 0.46, -0.13, 0.46, 0.14],
      [0.46, 0.3, 0.35, 0.385, 0.235, 0.385],
      [0.13, 0.385, 0.045, 0.32, 0, 0.21],
      [-0.045, 0.32, -0.13, 0.385, -0.235, 0.385],
      [-0.35, 0.385, -0.46, 0.3, -0.46, 0.14],
      [-0.46, -0.13, -0.09, -0.31, 0, -0.5],
    ],
    FOT,
  ],
  '♥': [
    [
      [0, 0.5],
      [-0.09, 0.27, -0.48, 0.08, -0.48, -0.2],
      [-0.48, -0.37, -0.36, -0.465, -0.24, -0.465],
      [-0.13, -0.465, -0.045, -0.4, 0, -0.27],
      [0.045, -0.4, 0.13, -0.465, 0.24, -0.465],
      [0.36, -0.465, 0.48, -0.37, 0.48, -0.2],
      [0.48, 0.08, 0.09, 0.27, 0, 0.5],
    ],
  ],
  '♦': [
    [
      [0, -0.5],
      [0.1, -0.3, 0.25, -0.12, 0.4, 0],
      [0.25, 0.12, 0.1, 0.3, 0, 0.5],
      [-0.1, 0.3, -0.25, 0.12, -0.4, 0],
      [-0.25, -0.12, -0.1, -0.3, 0, -0.5],
    ],
  ],
  '♣': [cirkel(0, -0.245, 0.225), cirkel(-0.24, 0.13, 0.225), cirkel(0.24, 0.13, 0.225), cirkel(0, 0.02, 0.13), FOT],
};

function folj(pensel: Pensel, [start, ...linjer]: Form): void {
  pensel.moveTo(start![0]!, start![1]!);
  for (const linje of linjer) {
    if (linje.length === 2) pensel.lineTo(...(linje as [number, number]));
    else pensel.bezierCurveTo(...(linje as [number, number, number, number, number, number]));
  }
  pensel.closePath();
}

/** Fyller färgens form med mitten i (x, y). `vand` ställer den på huvudet. */
export function fyllFarg(pensel: Pensel, s: Kort['s'], x: number, y: number, storlek: number, vand = false): void {
  pensel.save();
  pensel.translate(x, y);
  pensel.scale(vand ? -storlek : storlek, vand ? -storlek : storlek);
  // Var del fylls för sig, så att två som går över varandra aldrig tar ut varandra.
  for (const form of FORMER[s]) {
    pensel.beginPath();
    folj(pensel, form);
    pensel.fill();
  }
  pensel.restore();
}

/** Scout Gamings märke: fyra hörn, ett S och en punkt. `sida` är märkets bredd. */
export function ritaMarke(pensel: Pensel, x: number, y: number, sida: number, linje: string, punkt: string, medHorn = true): void {
  pensel.save();
  pensel.translate(x - sida / 2, y - sida / 2);
  pensel.scale(sida / 100, sida / 100);
  pensel.strokeStyle = linje;
  pensel.lineCap = 'square';
  if (medHorn) {
    pensel.lineWidth = 7.5;
    pensel.stroke(new Path2D('M8 22V8H22M78 8H92V22M92 78V92H78M22 92H8V78'));
  }
  pensel.lineWidth = 9.5;
  pensel.stroke(new Path2D('M68 36C68 28 60 24 50 24C40 24 32 28 32 36C32 50 68 50 68 64C68 72 60 76 50 76C40 76 32 72 32 64'));
  pensel.fillStyle = punkt;
  pensel.beginPath();
  pensel.arc(50, 50, 7, 0, Math.PI * 2);
  pensel.fill();
  pensel.restore();
}
