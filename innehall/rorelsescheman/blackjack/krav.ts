import type { Klipptider } from '../format.ts';

/**
 * Handlingarna som en runda inte går att spela utan. Speltypens kontrakt äger kravet, men innehall läser aldrig spel. Provet
 * i spel/blackjack/prov/standard-1.test.ts faller när de två skiljer sig. Egen fil, så att kontrollen aldrig drar in listan.
 */
export const KRAVDA: ReadonlySet<string> = new Set(['vila', 'till-skon', 'dra-kort', 'ge-kort', 'vand-kort', 'samla-in']);

/**
 * Så länge bordet väntar. Samma tal som RORELSETIDER i spel/blackjack/kontrakt/tider.ts, som äger dem. Den som låser ett schema
 * utanför spel tar dem härifrån, och samma prov faller när de skiljer sig.
 */
export const BORDETS_TIDER: Klipptider = Object.freeze({ ledMs: 4700, kortMs: 2500 });
