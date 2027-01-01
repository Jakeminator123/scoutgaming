import type { Klippmal, Klipptider } from '../format.ts';

/**
 * Handlingarna som en runda inte går att spela utan. Speltypens kontrakt äger kravet, men innehall läser aldrig spel. Provet
 * i spel/blackjack/prov/standard-1.test.ts faller när de två skiljer sig. Egen fil, så att kontrollen aldrig drar in listan.
 */
export const KRAVDA: ReadonlySet<string> = new Set(['vila', 'till-skon', 'dra-kort', 'ge-kort', 'vand-kort', 'samla-in']);

type Malfalt = readonly (keyof Klippmal)[];
const KORTMAL = { ska: ['kort'], kan: ['plats', 'hand'] } as const;
/**
 * Varje handling i kontraktet, också dem som listan saknar klipp för, med målet den ska ha och får ha. Samma prov faller när de
 * skiljer sig.
 */
export const HANDLINGARNAS_MAL: Readonly<Record<string, { readonly ska?: Malfalt; readonly kan?: Malfalt }>> = Object.freeze({
  vila: {}, svep: {}, 'till-skon': {}, 'fran-skon': {}, 'vanta-vid-skon': {}, 'dra-kort': {}, 'ge-kort': KORTMAL, titta: {}, 'hand-hem': KORTMAL,
  'ratta-kort': KORTMAL, dela: { ska: ['plats', 'hand'] }, peka: { ska: ['plats'], kan: ['hand'] }, 'vand-kort': {}, 'erbjud-forsakring': {},
  forsakring: { ska: ['plats', 'riktning'] }, marker: { ska: ['plats', 'riktning'] }, 'samla-in': { kan: ['plats'] },
});

/** Stämningarna i spel/blackjack/kontrakt/onskan.ts, som äger dem. Samma prov faller när de skiljer sig. */
export const STAMNINGAR: ReadonlySet<string> = new Set(['lugn', 'glad', 'lekfull', 'allvarlig']);

/**
 * Så länge bordet väntar. Samma tal som RORELSETIDER i spel/blackjack/kontrakt/tider.ts, som äger dem. Den som låser ett schema
 * utanför spel tar dem härifrån, och samma prov faller när de skiljer sig.
 */
export const BORDETS_TIDER: Klipptider = Object.freeze({ ledMs: 4700, kortMs: 2500 });
