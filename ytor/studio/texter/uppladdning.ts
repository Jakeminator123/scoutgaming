// Orden när en fil laddas upp. Samma ord på varje sida som tar emot en fil.
import type { Uppladdningsfel, Uppladdningssteg } from '../delar/uppladdning.ts';
import { TILLATNA, type Uppladdningsslag } from '../filrutter.ts';

const SORT: Readonly<Record<Uppladdningsslag, string>> = {
  dockor: 'en 3D-fil',
  rorelser: 'en 3D-fil',
  filmklipp: 'en film i MP4, WebM eller MOV',
  personer: 'en bild, en film eller en PDF',
};
const storst = (slag: Uppladdningsslag): string => `${Math.floor(TILLATNA[slag].hogst / 1024 / 1024)} MB`;

const steg: Readonly<Record<Uppladdningssteg['steg'], string>> = {
  laser: 'Läser filen',
  skickar: 'Skickar filen',
  sparar: 'Kontrollerar filen',
};

/** Vad som hände, och vad man kan göra. */
const fel: Readonly<Record<Uppladdningsfel, (slag: Uppladdningsslag, sort?: string) => string>> = {
  fel_typ: (slag, sort = SORT[slag]) => `Filen är av fel sort. Välj ${sort}.`,
  for_stor: (slag) => `Filen är större än ${storst(slag)}. Gör den mindre och välj den igen.`,
  tom: () => 'Filen är tom. Välj en annan fil.',
  // Servern säger inte vilket av de två det är.
  nekad: () => 'Filen togs inte emot. Filer där en verklig person syns går inte att ladda upp än. Annars saknar ditt konto rätten att ladda upp.',
  samtycke: () => 'Personens ja saknas eller gäller inte längre. Ordna det först och ladda sedan upp filen igen.',
  utloggad: () => 'Du är utloggad. Ladda om sidan, logga in och välj filen igen.',
  natet: () => 'Anslutningen bröts. Kontrollera nätet och försök igen.',
  gick_inte: () => 'Filen gick inte att ladda upp. Försök igen. Hjälper det inte, vänta en stund.',
};

export const uppladdning = {
  valj: 'Välj fil',
  valjAnnan: 'Välj en annan fil',
  /** sort byter ut ordet för filen, på en sida som tar emot färre sorter än slaget. */
  vad: (slag: Uppladdningsslag, sort: string = SORT[slag]): string => `Välj ${sort} på högst ${storst(slag)}, eller dra hit den.`,
  fragan: 'Syns en verklig person?',
  ja: 'Ja',
  nej: 'Nej',
  vem: 'Vem är det?',
  valjPerson: 'Välj person',
  valjForst: 'Välj vem det är innan du laddar upp.',
  ingaPersoner: 'Det finns ingen person att välja än, så filen går inte att ladda upp.',
  baraNej: 'Välj Nej bara om ingen verklig person syns.',
  laddaUpp: 'Ladda upp',
  avbryt: 'Avbryt',
  forlopp: 'Så mycket av filen är skickat',
  steg,
  klar: 'Filen är mottagen.',
  avbruten: 'Uppladdningen är avbruten. Filen är kvar här om du vill börja om.',
  fel,
} as const;

/** Rutan på steg 2. */
export const egenDocka = {
  rubrik: 'En egen docka',
  rad: 'Här provar du att lämna in en färdig docka. Ingen dealer skapas än.',
} as const;
