// Ren räkning: hur grön bakgrunden är i en bild, och om bilden har en mask under sig. Det gröna får skilja mellan filmer, så
// varje film mäts för sig.
// Alla gränser för det gröna står här. filmyta.ts räknar med samma i grafikkortet.
import type { Gronmatt } from './typer.ts';

/** Så långt från nivån, i andel av den, räknas en punkt som bakgrund. Rymmer den skuggade filten. */
export const TOLERANS = 0.6;
/** Under den här andelen av nivån hör punkten till det filmade. Däremellan går kanten. */
export const KANT = 0.1;

/** Lägre än så är grått med brus. Det enda måttet som inte är en andel av nivån, eftersom nivån räknas ur det som är kvar. */
const LAGST = 0.1;
/** Är mindre än så av bilden grönt finns ingen grön bakgrund. */
const MINSTA_ANDEL = 0.05;
/** Så stor del av de gröna punkterna ska rymmas i spridningen. Resten är kanter runt det filmade. */
const DE_FLESTA = 0.95;

/**
 * Mäter en bild i RGBA, 0 till 255. Måttet är grönt minus det största av rött och blått. Nivån är medianen bland de gröna
 * punkterna, och spridningen hur långt från den de flesta ligger, i andel av nivån. Är den högst `TOLERANS` försvinner allt
 * det gröna. `null` när bilden inte har någon grön bakgrund.
 */
export function matGront(punkter: ArrayLike<number>): Gronmatt | null {
  const antal = Math.floor(punkter.length / 4);
  /** Hur många punkter som har varje mått. */
  const rakning = Array.from({ length: 256 }, () => 0);
  let grona = 0;
  for (let i = 0; i < antal * 4; i += 4) {
    const matt = Math.round(punkter[i + 1]! - Math.max(punkter[i]!, punkter[i + 2]!));
    if (matt <= LAGST * 255) continue;
    rakning[matt]!++;
    grona++;
  }
  if (grona === 0 || grona < antal * MINSTA_ANDEL) return null;

  let mitten = 0;
  for (let sett = rakning[0]!; sett < grona / 2; sett += rakning[mitten]!) mitten++;
  let ifran = 0;
  for (let sett = rakning[mitten]!; sett < grona * DE_FLESTA; sett += (rakning[mitten - ifran] ?? 0) + (rakning[mitten + ifran] ?? 0)) {
    ifran++;
  }
  return { niva: mitten / 255, spridning: Math.min(1, ifran / mitten), andel: grona / antal };
}

/** Så långt från svart och från vitt, 0 till 255, räknas en punkt ändå dit. Filmens packning flyttar färgerna lite. */
const NASTAN = 40;
/** Så stor del av masken ska vara svart eller vit. Resten är mjuka kanter. */
const REN_MASK = 0.85;
/** Minst så stor del av masken ska vara svart, och minst så stor del vit. */
const MINST_AV_VARJE = 0.005;

/**
 * Sant när filmen har bilden överst och masken under: nedre halvan är nästan bara svart och vit, med båda i bilden.
 * `punkter` är en bild i RGBA, 0 till 255, och `bredd` hur många punkter en rad har.
 */
export function matMask(punkter: ArrayLike<number>, bredd: number): boolean {
  const rader = Math.floor(punkter.length / 4 / bredd);
  const forsta = Math.ceil(rader / 2) * bredd;
  const antal = rader * bredd - forsta;
  let svarta = 0;
  let vita = 0;
  for (let i = forsta * 4; i < rader * bredd * 4; i += 4) {
    const [r, g, b] = [punkter[i]!, punkter[i + 1]!, punkter[i + 2]!];
    if (Math.max(r, g, b) <= NASTAN) svarta++;
    else if (Math.min(r, g, b) >= 255 - NASTAN) vita++;
  }
  return antal > 0 && svarta + vita >= antal * REN_MASK && Math.min(svarta, vita) >= antal * MINST_AV_VARJE;
}
