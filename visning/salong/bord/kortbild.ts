// Kortens bild: 52 framsidor och baksidan i ett rutnät på en enda duk. Allt ritas i kod, i millimeter.
// Baksidans källa: casino 83a6bc8, studion/entre/scen.mjs (bakTex).
import { MATT } from '@scout/innehall-bord/matt';
import { CanvasTexture, SRGBColorSpace } from 'three';
import type { Kort, Niva } from '../typer.ts';
import { type Farger, ritaFigur } from './figurer.ts';
import { fyllFarg, ritaMarke } from './kortformer.ts';
import { skapaSlump } from './yta.ts';

type Pensel = CanvasRenderingContext2D;

const VALORER: readonly Kort['r'][] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const FARGERNA: readonly Kort['s'][] = ['♠', '♥', '♦', '♣'];
const [B, H, HORN] = [MATT.kort.bredd * 1000, MATT.kort.hojd * 1000, MATT.kort.horn * 1000];
const KOLUMNER = VALORER.length;
const RADER = FARGERNA.length + 1;
/** Luften runt varje ruta i millimeter. Den är papper, så att grannen aldrig syns i en förminskad bild. */
const LUFT = 0.7;

const PAPPER = '#f9f7f1';
const SVART = '#15161a';
const ROTT = '#c8102e';
const GRAFIT = '#101214';
const LJUS = '#f2f1ed';
const LIME = '#d6ff3a';
const TYPSNITT = '"Space Grotesk Variable", "Arial Narrow", "Roboto Condensed", sans-serif';
const VERSAL = 0.7;

/** Var i bilden en ruta ligger, som andelar: nere till vänster och uppe till höger på kortet. */
export type Ruta = { readonly u0: number; readonly v0: number; readonly u1: number; readonly v1: number };
const rutan = (kolumn: number, rad: number): Ruta => {
  const [cb, ch] = [B + 2 * LUFT, H + 2 * LUFT];
  return {
    u0: (kolumn * cb + LUFT) / (KOLUMNER * cb), u1: (kolumn * cb + LUFT + B) / (KOLUMNER * cb),
    v0: 1 - (rad * ch + LUFT + H) / (RADER * ch), v1: 1 - (rad * ch + LUFT) / (RADER * ch),
  };
};
/** Framsidorna ligger i rutnät, så att ett kort bara behöver säga kolumn och rad. */
export const kortruta = ({ r, s }: Kort): { kolumn: number; rad: number } => ({ kolumn: VALORER.indexOf(r), rad: FARGERNA.indexOf(s) });
export const FORSTA = rutan(0, 0);
export const RUTSTEG = { u: 1 / KOLUMNER, v: -1 / RADER };
/** Baksidan, och en ruta med rent papper för kortens kant. */
export const BAKRUTA = { kolumn: 0, rad: 4 } as const;
export const BLANKRUTA = { kolumn: 1, rad: 4 } as const;

/** Märkenas platser: kolumn (-1 till 1) och rad (0 överst till 1 nederst). */
const [V, M, HO] = [-1, 0, 1];
const MARKEN: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  2: [[M, 0], [M, 1]],
  3: [[M, 0], [M, 0.5], [M, 1]],
  4: [[V, 0], [HO, 0], [V, 1], [HO, 1]],
  5: [[V, 0], [HO, 0], [M, 0.5], [V, 1], [HO, 1]],
  6: [[V, 0], [HO, 0], [V, 0.5], [HO, 0.5], [V, 1], [HO, 1]],
  7: [[V, 0], [HO, 0], [M, 0.25], [V, 0.5], [HO, 0.5], [V, 1], [HO, 1]],
  8: [[V, 0], [HO, 0], [M, 0.25], [V, 0.5], [HO, 0.5], [M, 0.75], [V, 1], [HO, 1]],
  9: [[V, 0], [HO, 0], [V, 1 / 3], [HO, 1 / 3], [M, 0.5], [V, 2 / 3], [HO, 2 / 3], [V, 1], [HO, 1]],
  10: [[V, 0], [HO, 0], [M, 1 / 6], [V, 1 / 3], [HO, 1 / 3], [V, 2 / 3], [HO, 2 / 3], [M, 5 / 6], [V, 1], [HO, 1]],
};

/** Valörens versalhöjd, och hur långt från kortets kanter dess mitt och fot står. Färgens mitt står `farg` från samma kant. */
const INDEX = { hojd: 10.6, x: 7.9, fot: 3.4, farg: 21.2, storlek: 7.8 };

/** Valören centrerad på x med grundlinjen på y. Tian knips ihop så att den blir nästan lika bred som de andra. */
function ritaValor(pensel: Pensel, r: Kort['r'], x: number, y: number): void {
  pensel.font = `700 ${INDEX.hojd / VERSAL}px ${TYPSNITT}`;
  pensel.save();
  pensel.translate(x, y);
  if (r === '10') pensel.scale(0.76, 1);
  pensel.fillText(r, 0, 0);
  // Ihopknipt blir tian också tunnare. En linje runt den ger tillbaka vikten.
  if (r === '10') pensel.strokeText(r, 0, 0);
  pensel.restore();
}

function ritaFramsida(pensel: Pensel, kort: Kort): void {
  const { r, s } = kort;
  const black = s === '♥' || s === '♦' ? ROTT : SVART;
  const farger: Farger = { black, ton: '#d9a94e', papper: PAPPER };
  if (r === 'J' || r === 'Q' || r === 'K') ritaFigur(pensel, { r, s }, farger);
  pensel.fillStyle = black;
  pensel.strokeStyle = black;
  pensel.lineWidth = 0.3;
  if (r === 'A') {
    fyllFarg(pensel, s, B / 2, H / 2, s === '♠' ? 42 : 33);
    if (s === '♠') ritaMarke(pensel, B / 2, H / 2 + 1.2, 19, PAPPER, LIME, false);
    pensel.fillStyle = pensel.strokeStyle = black;
  }
  for (const [kolumn, rad] of MARKEN[r] ?? []) fyllFarg(pensel, s, B / 2 + kolumn * 11, 16 + rad * 56, 10.8, rad > 0.5);
  // Båda valörerna står rättvända, inte upp och ner som på ett tryckt kort. I en hand syns bara den närmaste centimetern av korten
  // under det översta, och där läses en ensam 6 annars som en 9.
  ritaValor(pensel, r, INDEX.x, INDEX.fot + INDEX.hojd);
  fyllFarg(pensel, s, INDEX.x, INDEX.farg, INDEX.storlek);
  ritaValor(pensel, r, B - INDEX.x, H - INDEX.fot);
  fyllFarg(pensel, s, B - INDEX.x, H - INDEX.farg, INDEX.storlek);
}

/** Baksidan, i millimeter med kortets hörn i origo. Rutan runt om ska redan vara papper. */
export function ritaBaksida(pensel: Pensel): void {
  pensel.fillStyle = PAPPER;
  pensel.fillRect(0, 0, B, H);
  pensel.fillStyle = GRAFIT;
  pensel.beginPath();
  pensel.roundRect(1.9, 1.9, B - 3.8, H - 3.8, 2.4);
  pensel.fill();
  pensel.save();
  pensel.beginPath();
  pensel.roundRect(4.6, 4.6, B - 9.2, H - 9.2, 1.2);
  pensel.clip();
  pensel.strokeStyle = LIME;
  pensel.globalAlpha = 0.24;
  pensel.lineWidth = 0.22;
  pensel.beginPath();
  for (let x = -H; x < B; x += 2.6) {
    pensel.moveTo(x, 0);
    pensel.lineTo(x + H, H);
    pensel.moveTo(x + H, 0);
    pensel.lineTo(x, H);
  }
  pensel.stroke();
  pensel.restore();
  pensel.strokeStyle = LIME;
  pensel.lineWidth = 0.5;
  pensel.beginPath();
  pensel.roundRect(4.6, 4.6, B - 9.2, H - 9.2, 1.2);
  pensel.stroke();
  pensel.fillStyle = GRAFIT;
  pensel.beginPath();
  pensel.arc(B / 2, H / 2, 14.5, 0, Math.PI * 2);
  pensel.fill();
  pensel.lineWidth = 0.35;
  pensel.stroke();
  ritaMarke(pensel, B / 2, H / 2, 16.5, LJUS, LIME);
}

/** Snittet genom en lek: ett streck per kort, och en mörkare springa där en bunt slutar. I bildpunkter. */
export function ritaSnitt(pensel: Pensel, bredd: number, hojd: number): void {
  const slump = skapaSlump(3);
  for (let x = 0; x < bredd; ) {
    const springa = slump() < 0.07;
    const steg = springa ? 1 : 1 + slump() * 1.6;
    const ton = springa ? 142 : 178 + slump() * 26;
    // Lite kallt, för nyckelljuset är varmt och papper i trälampa ser ut som trä.
    pensel.fillStyle = `rgb(${ton - 7} ${ton - 2} ${ton + 5})`;
    pensel.fillRect(x, 0, steg + 0.5, hojd);
    x += steg;
  }
}

function ritaKortduk(niva: Niva): HTMLCanvasElement {
  const tathet = niva === 'latt' ? 2.4 : 3.6;
  const [cb, ch] = [B + 2 * LUFT, H + 2 * LUFT];
  const duk = document.createElement('canvas');
  duk.width = Math.round(KOLUMNER * cb * tathet);
  duk.height = Math.round(RADER * ch * tathet);
  const pensel = duk.getContext('2d', { alpha: false });
  if (!pensel) throw new Error('Webbläsaren kan inte rita korten.');
  pensel.fillStyle = PAPPER;
  pensel.fillRect(0, 0, duk.width, duk.height);
  pensel.textAlign = 'center';
  const iRutan = (kolumn: number, rad: number, rita: () => void): void => {
    pensel.save();
    pensel.scale(tathet, tathet);
    pensel.translate(kolumn * cb + LUFT, rad * ch + LUFT);
    rita();
    pensel.restore();
  };
  const kontur = (): void => {
    pensel.strokeStyle = '#c9c4b6';
    pensel.lineWidth = 0.36;
    pensel.beginPath();
    pensel.roundRect(0.1, 0.1, B - 0.2, H - 0.2, HORN);
    pensel.stroke();
  };
  for (const [rad, s] of FARGERNA.entries()) {
    for (const [kolumn, r] of VALORER.entries()) {
      iRutan(kolumn, rad, () => {
        ritaFramsida(pensel, { r, s });
        kontur();
      });
    }
  }
  iRutan(BAKRUTA.kolumn, BAKRUTA.rad, () => {
    ritaBaksida(pensel);
    kontur();
  });
  return duk;
}

/** Ritar hela bilden. Den som anropar lämnar tillbaka den med `dispose()`. */
export function ritaKortbild(niva: Niva): CanvasTexture {
  const bild = new CanvasTexture(ritaKortduk(niva));
  bild.colorSpace = SRGBColorSpace;
  // Kortet ses från sidan. Utan det här suddas valören ut i djupled.
  bild.anisotropy = 16;
  return bild;
}
