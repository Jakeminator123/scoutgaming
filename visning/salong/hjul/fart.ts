// Hur hjulet snurrar: en knuff ger fart, friktionen tar den, och lugn gång är kvar. Ren räkning, så att kulans bana kan räknas i förväg.
import { klamp } from '../rum/tal.ts';

const VARV = Math.PI * 2;
/** Lugn gång, i radianer per sekund. */
export const LUGN = 0.05 * VARV;
/** Farten som hjulet får när kulan kastas, om det inte redan går fortare. */
const KASTFART = 0.26 * VARV;
/** Fortare än så går hjulet inte att dra, i varv per sekund. */
const HARDAST = 2.5;
/** Hur många gånger per sekund farten över lugn gång krymper med e. Ett tungt hjul på bra lager. */
const FRIKTION = 0.3;
/** Hur snabbt en knuff går över i hjulet. */
const KNUFF = 3.2;

/** Vinkeln är medurs uppifrån, i radianer. `knuff` är den del av en mjuk knuff som hjulet inte har hunnit ta emot. */
export type Hjullage = { vinkel: number; fart: number; knuff: number };

/** Hjulet går vidare åt samma håll som det gick. */
export const hjuletsHall = (fart: number): 1 | -1 => (fart < 0 ? -1 : 1);

/**
 * Hjulets läge efter `t` sekunder i fred, skrivet i `ut`. Räknas exakt och inte i små steg: tio bilder på en tiondel var ger samma läge
 * som en enda på en sekund. `ut` får vara samma som `fran`.
 */
export function hjuletOm(fran: Readonly<Hjullage>, t: number, ut: Hjullage): void {
  const lugn = LUGN * hjuletsHall(fran.fart);
  const over = fran.fart - lugn;
  const kvar = Math.exp(-FRIKTION * t);
  const knuffKvar = Math.exp(-KNUFF * t);
  const andel = (fran.knuff * KNUFF) / (KNUFF - FRIKTION);
  ut.vinkel = fran.vinkel + lugn * t + (over * (1 - kvar)) / FRIKTION + andel * ((1 - kvar) / FRIKTION - (1 - knuffKvar) / KNUFF);
  ut.fart = lugn + over * kvar + andel * (kvar - knuffKvar);
  ut.knuff = fran.knuff * knuffKvar;
}

/**
 * Farten som hjulet får av den som drar i det. Den som drar räknar varv per sekund som rotation.y i three, där plus är moturs uppifrån.
 * Pekaren kan stå still mellan två mätningar, och då är farten inget tal.
 */
export const dragfart = (varv: number): number => (Number.isFinite(varv) ? -klamp(varv, -HARDAST, HARDAST) * VARV : 0);

/** Knuffen som hjulet får när kulan kastas. */
export const kastknuff = (fart: number): number => hjuletsHall(fart) * Math.max(0, KASTFART - Math.abs(fart));
