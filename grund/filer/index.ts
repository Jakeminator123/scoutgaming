// Dörren för servern. Webbläsaren läser ./format, och lokal körning hämtar sin filklient ur ./lokal.
export { aterprova } from './aterprov.ts';
export { FilFel, type FilFelKod } from './fel.ts';
export {
  FILTYPER,
  type Filpost,
  filsokvag,
  lasFilsokvag,
  provaFilpost,
  publikAdress,
  sammaFiltyp,
  SLAG,
  type Slag,
  STORSTA_FIL,
  UPPLADDNINGSADRESS,
} from './format.ts';
export { skapaPrivatLager } from './lager.ts';
export { skapaPubliktLager } from './publikt.ts';
export {
  begarPersonensRadering,
  begarRadering,
  type Foraldralos,
  foraldralosa,
  kvarAttRadera,
  markeraDealerfiler,
  markeraRaderad,
  type Raderingsrad,
  sistaTillstandForPerson,
  skrivGravsten,
} from './radering.ts';
export { lasFil, nyastePrivata, registreraFil } from './register.ts';
export {
  bestallTillstand,
  hamtaNyckel,
  lasTillstand,
  provaUppladdning,
  sistaTillstand,
  slutforUppladdning,
} from './tillstand.ts';
export type {
  BlobKlient,
  Blobobjekt,
  Blobval,
  Fil,
  Filprov,
  Lagerval,
  Leverantorsfel,
  PrivatLager,
  PubliktLager,
  Tillstand,
  Tillstandsrad,
  Utfardare,
} from './typer.ts';
