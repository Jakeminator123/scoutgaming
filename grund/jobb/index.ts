// Dörren för servern. Skärmen läser ./typer, och bara innehall/personer läser ./utfarda.
export { bestall } from './bestall.ts';
export { JobbFel, type JobbFelKod } from './fel.ts';
export { farRullasUt, hamta, klart, livstecken, vanta } from './ko.ts';
export { begarAvbrott, koa } from './koa.ts';
export { lasBestallningar, lasJobb } from './las.ts';
export { lasOppnaMappar, oppnaMapp, svaraTom } from './mappar.ts';
export type { Andamal, Personbevis } from './personbevis.ts';
export {
  type Bestallning,
  FELKODER,
  type Felkod,
  type Framsteg,
  type Hamtat,
  type Jobb,
  JOBBLAGEN,
  type Jobblage,
  JOBBTYPER,
  type Jobbtyp,
  type Koder,
  SATT,
  type Satt,
  type Utfall,
} from './typer.ts';
