// Markernas färger och hur deras ovansida och kant ritas, i millimeter. Källa: casino 83a6bc8, studion/entre/scen.mjs (chipTex).
import { MATT } from '@scout/innehall-bord/matt';

type Pensel = CanvasRenderingContext2D;

/** Högsta valören först. `text` är siffrans färg. */
export const VALORER = [
  { varde: 1000, farg: '#d8b25a', text: '#1c1710' },
  { varde: 500, farg: '#6a4aa8', text: '#f2f1ed' },
  { varde: 100, farg: '#17191c', text: '#f2f1ed' },
  { varde: 25, farg: '#2f7a5c', text: '#f2f1ed' },
  { varde: 5, farg: '#c94a3f', text: '#f2f1ed' },
] as const;
export type Valor = (typeof VALORER)[number];

const FLACK = '#f2f1ed';
const TYPSNITT = '"Space Grotesk Variable", "Arial Narrow", "Roboto Condensed", sans-serif';
/** Fläckar runt markern, och hur stor del av varvet en fläck tar. */
const FLACKAR = 8;
const FLACKDEL = 0.42;
export const MARKERRADIE = MATT.marker.radie * 1000;
/** Den nedsänkta mitten. Markerns form har kanten på samma ställe. */
export const MITTRADIE = 11.6;

/** Ovansidan med mitten i (0, 0). Den fyller en kvadrat, så att grannen i bilden aldrig lyser igenom i en förminskad bild. */
export function ritaOvansida(pensel: Pensel, { varde, farg, text }: Valor): void {
  const R = MARKERRADIE;
  const cirkel = (r: number): void => {
    pensel.beginPath();
    pensel.arc(0, 0, r, 0, Math.PI * 2);
  };
  pensel.fillStyle = farg;
  pensel.fillRect(-R - 1, -R - 1, 2 * R + 2, 2 * R + 2);
  for (let nr = 0; nr < FLACKAR; nr++) {
    const mitt = (nr / FLACKAR) * Math.PI * 2;
    const halv = (FLACKDEL / FLACKAR) * Math.PI;
    const ringbit = (inre: number, yttre: number, halva: number): void => {
      pensel.beginPath();
      pensel.arc(0, 0, yttre, mitt - halva, mitt + halva);
      pensel.arc(0, 0, inre, mitt + halva, mitt - halva, true);
      pensel.closePath();
      pensel.fill();
    };
    pensel.fillStyle = FLACK;
    ringbit(14.4, R + 1.4, halv);
    // Den smala randen i fläcken ligger i markerns egen färg, som på en gjuten marker.
    pensel.fillStyle = farg;
    ringbit(15.4, R + 1.4, halv * 0.24);
  }
  // Mitten är en egen skiva, lite mörkare, med en tunn ring och siffran.
  pensel.fillStyle = 'rgb(0 0 0 / 0.2)';
  cirkel(MITTRADIE);
  pensel.fill();
  pensel.strokeStyle = text;
  pensel.globalAlpha = 0.75;
  pensel.lineWidth = 0.42;
  cirkel(MITTRADIE - 1.3);
  pensel.stroke();
  pensel.globalAlpha = 1;
  pensel.fillStyle = text;
  pensel.textAlign = 'center';
  const hojd = varde === 1000 ? 5.4 : varde >= 100 ? 6.6 : 8.4;
  pensel.font = `700 ${hojd / 0.7}px ${TYPSNITT}`;
  pensel.fillText(String(varde), 0, hojd / 2);
}

/** Kanten utrullad: ett varv på bredden. Mörkare upptill och nertill, så att markerna i en stapel går att räkna. */
export function ritaKant(pensel: Pensel, { farg }: Valor, x: number, y: number, bredd: number, hojd: number): void {
  pensel.fillStyle = farg;
  pensel.fillRect(x, y, bredd, hojd);
  const steg = bredd / FLACKAR;
  for (let nr = 0; nr <= FLACKAR; nr++) {
    const mitt = x + nr * steg;
    const halv = (steg * FLACKDEL) / 2;
    const fran = Math.max(x, mitt - halv);
    pensel.fillStyle = FLACK;
    pensel.fillRect(fran, y, Math.min(x + bredd, mitt + halv) - fran, hojd);
    const smal = Math.max(x, mitt - halv * 0.24);
    pensel.fillStyle = farg;
    pensel.fillRect(smal, y, Math.min(x + bredd, mitt + halv * 0.24) - smal, hojd);
  }
  const skugga = pensel.createLinearGradient(0, y, 0, y + hojd);
  for (const [lage, styrka] of [[0, 0.62], [0.2, 0.08], [0.8, 0.08], [1, 0.62]] as const) skugga.addColorStop(lage, `rgb(0 0 0 / ${styrka})`);
  pensel.fillStyle = skugga;
  pensel.fillRect(x, y, bredd, hojd);
}
