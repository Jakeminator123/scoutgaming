// Dörren för servern. Skärmen läser ./typer, och bara innehall/personer läser ./utfarda.
export { bestall } from './bestall.ts';
export { JobbFel, type JobbFelKod } from './fel.ts';
export { farRullasUt, hamta, klart, livstecken, vanta } from './ko.ts';
export { begarAvbrott, koa } from './koa.ts';
export { godkannKop, kopLage } from './kop.ts';
export { lasBestallningar, lasJobb, lasKop, lasLetuppgift, lasPayload, raknaKvarHosLeverantor } from './las.ts';
export { planera } from './leverantorer.ts';
export { lasOppnaMappar, oppnaMapp, svaraTom } from './mappar.ts';
export type { Andamal, Personbevis } from './personbevis.ts';
export { avslutaKop, redUt, sparaHittad } from './red-ut.ts';
export { skickaKop } from './skicka.ts';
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
  type Kop,
  KOPLAGEN,
  type Koplage,
  type Koputfall,
  type Letuppgift,
  type Leverantorssvar,
  type Plan,
  SATT,
  type Satt,
  type Utfall,
} from './typer.ts';
