// Kung, dam och knekt som figurer av cirklar, bågar och trianglar i två toner. Varje figur ritas en gång för den övre halvan och en gång
// vriden ett halvt varv. Dräktens ringar är förskjutna en halv ring, så att halvorna möts i en spiral mitt på kortet.
import type { Kort } from '../typer.ts';
import { fyllFarg } from './kortformer.ts';

type Pensel = CanvasRenderingContext2D;
export type Farger = { readonly black: string; readonly ton: string; readonly papper: string };

/** Kortets mitt i millimeter. */
const MITT = { x: 31.5, y: 44 };
const RINGBREDD = 2.75;

const cirkel = (pensel: Pensel, x: number, y: number, r: number, fyll: string): void => {
  pensel.fillStyle = fyll;
  pensel.beginPath();
  pensel.arc(x, y, r, 0, Math.PI * 2);
  pensel.fill();
};
const form = (pensel: Pensel, fyll: string, d: string): void => {
  pensel.fillStyle = fyll;
  pensel.fill(new Path2D(d));
};
const linje = (pensel: Pensel, farg: string, bredd: number, d: string): void => {
  pensel.strokeStyle = farg;
  pensel.lineWidth = bredd;
  pensel.stroke(new Path2D(d));
};

/** Den yttersta ringen skiljer dem åt: kungens är hel, damens är pärlor och knektens är ränder. */
const YTTERST = { K: [], Q: [0, 3.3], J: [1.9, 1.55] } as const;

/** Dräkten: halva ringar runt kortets mitt. */
function ritaDrakt(pensel: Pensel, r: 'J' | 'Q' | 'K', { black, ton, papper }: Farger): void {
  const x = MITT.x - RINGBREDD / 2;
  const ring = (nr: number, farg: string, bredd = RINGBREDD): void => {
    pensel.strokeStyle = farg;
    pensel.lineWidth = bredd;
    pensel.beginPath();
    pensel.arc(x, MITT.y, (nr - 0.5) * RINGBREDD, Math.PI, Math.PI * 2);
    pensel.stroke();
  };
  for (const [nr, farg] of [black, papper, black, ton, black, papper].entries()) ring(nr + 1, farg);
  pensel.save();
  pensel.setLineDash(YTTERST[r]);
  pensel.lineCap = r === 'Q' ? 'round' : 'butt';
  ring(7, black, r === 'Q' ? 2.1 : RINGBREDD);
  pensel.restore();
}

/** Ansiktet: samma för alla tre, med mitten i (31.5, 21). */
function ritaAnsikte(pensel: Pensel, { black, papper }: Farger): void {
  form(pensel, papper, 'M26.4 17.5H36.6V22.5C36.6 26 34.4 28.4 31.5 28.4C28.6 28.4 26.4 26 26.4 22.5Z');
  linje(pensel, black, 0.62, 'M28 20.6H30.3M32.7 20.6H35M31.5 20.6V24H30.7');
}

const HUVUD: Readonly<Record<'J' | 'Q' | 'K', (pensel: Pensel, farger: Farger, s: Kort['s']) => void>> = {
  K(pensel, farger) {
    const { black, ton, papper } = farger;
    form(pensel, black, 'M24.4 17H38.6V27C38.6 33 35 36.5 31.5 38.5C28 36.5 24.4 33 24.4 27Z');
    ritaAnsikte(pensel, farger);
    form(pensel, black, 'M26.4 24.6C28.6 24.2 30.4 24.6 31.5 25.6C32.6 24.6 34.4 24.2 36.6 24.6V27.6C35.4 31.6 33.4 34.4 31.5 36C29.6 34.4 27.6 31.6 26.4 27.6Z');
    linje(pensel, papper, 0.5, 'M30.3 27.4H32.7M29.6 29.4V31.6M31.5 29.4V33.4M33.4 29.4V31.6');
    form(pensel, ton, 'M23.6 16.9L22.6 9.6L27.2 13.2L31.5 7.6L35.8 13.2L40.4 9.6L39.4 16.9Z');
    form(pensel, black, 'M23.4 15.6H39.6V18H23.4Z');
    for (const [x, y] of [[22.6, 9], [31.5, 6.9], [40.4, 9]] as const) cirkel(pensel, x, y, 1.15, black);
    for (const x of [27.5, 31.5, 35.5]) cirkel(pensel, x, 16.8, 0.55, papper);
  },
  Q(pensel, farger) {
    const { black, ton } = farger;
    form(pensel, black, 'M31.5 12.6C38.4 12.6 40.6 17.4 40.6 22.6C40.6 27.4 42.6 29.6 42.6 33.2C42.6 36 40.4 37.4 38 37.4H25C22.6 37.4 20.4 36 20.4 33.2C20.4 29.6 22.4 27.4 22.4 22.6C22.4 17.4 24.6 12.6 31.5 12.6Z');
    ritaAnsikte(pensel, farger);
    form(pensel, farger.papper, 'M29.4 27.4H33.6V31.4L37 37.4H26L29.4 31.4Z');
    form(pensel, ton, 'M29.9 25.6C30.6 25 31.1 25.1 31.5 25.4C31.9 25.1 32.4 25 33.1 25.6C32.6 26.5 30.4 26.5 29.9 25.6Z');
    form(pensel, ton, 'M24.6 15.4C24.6 11.4 27.6 8.4 31.5 8.4C35.4 8.4 38.4 11.4 38.4 15.4Z');
    form(pensel, black, 'M24.2 14.6H38.8V16.6H24.2Z');
    for (const [x, y] of [[25.3, 10.9], [28, 8.5], [31.5, 7.3], [35, 8.5], [37.7, 10.9]] as const) cirkel(pensel, x, y, 1, black);
    cirkel(pensel, 31.5, 33.6, 1.25, ton);
  },
  J(pensel, farger) {
    const { black, ton, papper } = farger;
    form(pensel, black, 'M24.3 15.5H38.7V23.6C38.7 26 40.2 27.2 41.9 27.2C40.6 30 36.4 30.2 35.4 27.2H27.6C26.6 30.2 22.4 30 21.1 27.2C22.8 27.2 24.3 26 24.3 23.6Z');
    form(pensel, papper, 'M29.1 27H33.9V32H29.1Z');
    ritaAnsikte(pensel, farger);
    linje(pensel, black, 0.62, 'M30 26.1H33');
    for (const [x, y] of [[25.9, 31.7], [28.7, 32.5], [31.5, 32.8], [34.3, 32.5], [37.1, 31.7]] as const) {
      cirkel(pensel, x, y, 1.95, black);
      cirkel(pensel, x, y, 1.3, papper);
    }
    form(pensel, black, 'M25.6 14.4C20.8 14.8 16.6 12 15.4 5.2C20.6 6 25 8.8 27.6 13.2Z');
    linje(pensel, papper, 0.45, 'M17 7C19.4 10 22.4 12.2 25.6 13.4');
    form(pensel, ton, 'M23.6 15.8C22.6 11 26.4 7.6 32 7.6C38.6 7.6 43 10.4 42.4 13.4C42 15.2 40.4 15.8 39 15.8Z');
    form(pensel, black, 'M23.4 14.6H39.6V17.4H23.4Z');
    cirkel(pensel, 26.2, 16, 0.8, papper);
  },
};

export function ritaFigur(pensel: Pensel, { r, s }: { readonly r: 'J' | 'Q' | 'K'; readonly s: Kort['s'] }, farger: Farger): void {
  for (const halva of [0, 1]) {
    pensel.save();
    if (halva) {
      pensel.translate(MITT.x * 2, MITT.y * 2);
      pensel.rotate(Math.PI);
    }
    ritaDrakt(pensel, r, farger);
    HUVUD[r](pensel, farger, s);
    pensel.fillStyle = farger.black;
    fyllFarg(pensel, s, 47.6, 13.4, 7.4);
    pensel.restore();
  }
}
