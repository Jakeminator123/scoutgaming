/**
 * Handlingarna som en runda inte går att spela utan. Speltypens kontrakt äger kravet, men innehall läser aldrig spel. Provet
 * i spel/blackjack/prov/standard-1.test.ts faller när de två skiljer sig. Egen fil, så att kontrollen aldrig drar in listan.
 */
export const KRAVDA: ReadonlySet<string> = new Set(['vila', 'till-skon', 'dra-kort', 'ge-kort', 'vand-kort', 'samla-in']);
