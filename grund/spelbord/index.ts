// Dörren @scout/grund-spelbord: bara spelservern läser den.
export * from './portar.ts';
export * from './uppslag.ts';
export { skapaBordslager } from './enhet.ts';
export { BordskorningsFel } from './fel.ts';
export { FORSTA_VANTAN_MS, GLOMSKAN_SYNS_MS, skapaGlomskeko } from './glomskeko.ts';
export { skapaBordskorning } from './korning.ts';
export { lasSkounderlag } from './skounderlag.ts';
export type { BordskorningsKod } from './fel.ts';
export type { Glomska, Glomskeko, Glomskerad, TagenGlomska } from './glomskeko.ts';
export type { Behorig, Bordsfelsvy, Bordskorning, Korningsdelar, Korningshalsa, Korningskod } from './typer.ts';
