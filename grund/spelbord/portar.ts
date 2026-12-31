// Dörren @scout/grund-spelbord/portar: ren kod för speltypen och minneslagret. Bara vidareexport.
// Det som bär en databas (Behorig, körningen och uppslagen) står i index.ts och kommer aldrig ut här.
export { LockSetExceeded, TableError } from './fel.ts';
export { chainRow, GENESIS, verifyChain } from './kedja.ts';
export { fingerprint, TICK_OUTCOMES, tickAnchor, tickIdOf } from './nycklar.ts';
export type { Granser, Regelprov, Spellage, Speltyp, Spelversion, Tider } from '@scout/grund-publicering';
export type {
  Behorighetsfraga,
  Bordslager,
  Bordslasning,
  Bordsrad,
  Bordsskrivning,
  Fas,
  Kedjeport,
  Kedjerad,
  Kedjesvar,
  Klockenhet,
  Klockhandelse,
  Klockport,
  Klockrad,
  Klockslag,
  Klockutfall,
  Kommandoenhet,
  Koordinator,
  Kvitto,
  Kvittonyckel,
  Kvittoport,
  Lagesunderlag,
  Lasplan,
  Medlem,
  Medlemsport,
  Mottag,
  Narvaroport,
  Pausport,
  Skorad,
  Skounderlag,
  Utkorgslasning,
  Utkorgsrad,
} from './typer.ts';
