// Orden i rutan Beställ ett klipp, och om ett klipp som inte är färdigt för dockan. Enkla ord: inget om hur det görs bakom.
import type { Skal, Vag } from '@scout/innehall-rorelser/vagar';
import type { Bestallsatt } from '../bestallningsrutter.ts';

const satt: Readonly<Record<Bestallsatt, { readonly namn: string; readonly rad: string }>> = {
  'gor-klar': { namn: 'Gör klar', rad: 'Rörelsen finns redan. Den görs färdig för den här dockan.' },
  'rakna-fram': { namn: 'Räkna fram ur ett annat kort', rad: 'Går fort och kostar inget.' },
};

const vagar: Readonly<Record<Vag, string>> = {
  'gor-klar': 'Gör klar',
  'rakna-fram': 'Räkna fram ur ett annat kort',
  'ladda-upp-rorelse': 'Ladda upp en rörelse',
  'ladda-upp-film': 'Ladda upp en film',
};

const skal: Readonly<Record<Skal, string>> = {
  'gar-inte-att-gora': 'Dockan går inte att göra rörelser för. Se vad som saknas i steg 2.',
  'star-kvar': 'I hand 3 och 4 står dealern kvar, så här behövs ingen egen rörelse.',
  'ingen-kalla': 'Det finns inget annat kort på samma plats att räkna ur.',
  'nar-inte': 'Handen når inte dit från något annat kort.',
  'sparen-saknas': 'Underlaget till rörelserna finns inte här, så inget går att räkna ur.',
  'saker-pa-bordet': 'Kortet som det räknas ur har mer än ett kort i handen.',
  'kommer-senare': 'Kommer senare',
};

/** Varför beställningen inte gick, och vad man kan göra. */
export type Bestallfel = 'utloggad' | 'nekad' | 'samtycke' | 'pagar_redan' | 'andrat' | 'lagring' | 'oklart' | 'gick_inte';
const fel: Readonly<Record<Bestallfel, string>> = {
  utloggad: 'Du är utloggad. Ladda om sidan och logga in igen.',
  nekad: 'Du får inte beställa klipp för den här dealern.',
  samtycke: 'Personens ja saknas eller gäller inte längre.',
  pagar_redan: 'Ett annat klipp görs för den här dockan just nu. Försök igen när det är klart.',
  andrat: 'Något har ändrats sedan rutan öppnades. Stäng den och öppna den igen.',
  lagring: 'Filerna gick inte att nå. Vänta en stund och försök igen.',
  oklart: 'Vi fick inget svar. Tryck igen: det blir ändå bara en beställning.',
  gick_inte: 'Det gick inte. Försök igen.',
};

export const bestall = {
  knapp: 'Beställ',
  gorKlar: 'Gör klar',
  rubrik: 'Beställ ett klipp',
  ifyllt: 'Ifyllt åt dig',
  dealer: 'Dealer',
  kort: 'Kort',
  direktiv: 'Så gör dealern',
  utanDirektiv: 'Inget är skrivet på kortet än.',
  hur: 'Hur ska det göras?',
  laser: 'Vi tar reda på vad som går att göra.',
  satt,
  vagar,
  skal,
  /** Sätten som inte går just nu, med skälet bredvid. */
  gerInget: 'Går inte här',
  kopt: { namn: 'Köpt film', rad: 'Görs av en filmtjänst.', nar: 'Kommer senare' },
  // Ordet för omgången är valt för att textregeln inte släpper igenom det som planen kallar den.
  saknas: 'Rörelsen saknas. Lämna den med nästa omgång rörelser.',
  fardigt: 'Klippet är redan färdigt. Stäng rutan och ladda om sidan.',
  /** Det som just skrevs på kortet gick inte att spara, och då beställs inget. */
  osparat: 'Det du skrev på kortet gick inte att spara, så inget är beställt. Stäng rutan och se vad som står under texten.',
  gors: 'Ett annat klipp görs för den här dockan just nu. Du kan beställa när det är klart.',
  standard: 'Den här dockan följer med Scout och får inga nya rörelser: filen som de räknas ur finns inte här. Välj en egen docka för att beställa ett klipp.',
  stang: 'Stäng',
  fel,
  // Ett klipp som inte är färdigt för dockan.
  lagen: { gors: 'Görs', gickInte: 'Gick inte', inte: 'Inte färdigt' },
  inteFardigt: 'Klippet är inte färdigt för den här dockan. Det går inte att spela än.',
  egetInteFardigt: 'Klippet går inte att välja förrän det är färdigt.',
  gickInte: 'Klippet gick inte att göra färdigt.',
  klippetGors: 'Klippet görs',
  // Ovanför kartan, för en egen docka som inte är redo.
  utanDocka: 'Dealern har ingen docka än. Lämna in den i steg 2, så går klippen att göra.',
  utanRorelser: 'Dockan har inga färdiga rörelser än. Gör dem klara i steg 2.',
  tillSteg2: 'Till steg 2',
  /** Så heter dockan som följer med Scout, när dealern också har egna dockor att välja. */
  scoutsDocka: 'Scouts docka',
} as const;
