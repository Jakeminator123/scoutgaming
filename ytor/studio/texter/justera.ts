// Orden i läget Justera i steg 3. Inget av det sparas, och det ska stå så att det inte går att missa.
import type { Besked, Del } from '../app/(studion)/3-rorelser/justering.ts';

const tal = new Intl.NumberFormat('sv', { maximumFractionDigits: 1 });
const sekunder = new Intl.NumberFormat('sv', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const vem: Readonly<Record<Del, string>> = { hand: 'Handen', blick: 'Blicken' };
/** Det som blev, och det man drog när det är tydligt mer. */
function langden(cm: number, begart: number): string {
  const [blev, drogs] = [tal.format(cm), tal.format(begart)];
  return cm < begart * 0.95 && blev !== drogs ? `${blev} av ${drogs} cm` : `${blev} cm`;
}

/** Varför ett drag inte gjordes, med regeln som det hade brutit mot. */
const stoppat: Readonly<Record<NonNullable<Besked['regel']>, string>> = {
  handleden: 'Flytten gjordes inte. Handleden hade blivit för vriden.',
  filten: 'Flytten gjordes inte. Handen hade hamnat i bordet.',
  kortet: 'Flytten gjordes inte. Handen hade gått igenom kortet.',
};

export const justera = {
  knapp: 'Justera',
  // I stället för knappen när klippet är en film.
  film: 'En film går inte att justera. Flytta snittet eller filma om.',

  rubrik: 'Justera',
  ingetSparas: 'Inget sparas. Stänger du eller laddar om sidan är allt som förut.',
  dator: 'Öppna på en dator',
  datorRad: 'Där kan du flytta handen och blicken. Här kan du spela rörelsen och jämföra.',

  hamtar: 'Hämtar dockan',
  saknas: 'Rörelsen går inte att justera här än.',
  saknasRad: 'Tryck på Klar för att gå tillbaka.',
  gickInte: 'Det gick inte att visa dockan.',
  igen: 'Försök igen',

  flytta: 'Vad vill du flytta?',
  delar: { hand: 'Hand', blick: 'Blick' } satisfies Record<Del, string>,
  hjalp: {
    hand: 'Dra i en hand, eller flytta den med piltangenterna. Skift ger större steg.',
    blick: 'Dra i blickpunkten, eller flytta den med piltangenterna. Skift ger större steg.',
  } satisfies Record<Del, string>,
  huvudet: 'Huvudet följer med',
  huvudetNar: 'Från nästa flytt',
  scenen: 'Dealern vid bordet',
  handtag: { R: 'Dealerns högra hand', L: 'Dealerns vänstra hand', blick: 'Blickpunkten' },
  /** Det som står i handtaget på bilden. Sidan är dealerns egen. Blickpunkten är en prick. */
  tecken: { R: 'H', L: 'V', blick: null },

  tiden: 'Tid i rörelsen',
  tidenAv: (tid: number, langd: number) => `${sekunder.format(tid)} av ${sekunder.format(langd)} s`,
  angra: 'Ångra',
  spela: 'Spela',
  jamfor: 'Jämför med förut',
  spara: 'Spara som ny variant',
  klar: 'Klar',

  // Under bilden: vad som blev.
  spelar: 'Spelar med rörelsen före och efter.',
  spelarEnsam: 'Spelar.',
  spelaGickInte: 'Rörelsen gick inte att spela. Försök igen.',
  haller: 'Släpp för att se vad det blev.',
  forut: 'Så här var rörelsen förut.',
  kallan: 'Inget är ändrat.',
  blev: (del: Del, cm: number, begart: number) => `${vem[del]} flyttades ${langden(cm, begart)}.`,
  narInte: (cm: number, begart: number) => `Armen når inte längre. Handen flyttades ${langden(cm, begart)}.`,
  tarEmot: (cm: number, begart: number) => `Något tar emot. Handen flyttades ${langden(cm, begart)}.`,
  blickenNarInte: (cm: number, begart: number) => `Blicken når inte längre. Den flyttades ${langden(cm, begart)}.`,
  stoppat,
  gjordesInte: 'Flytten gjordes inte.',
  // Varför ett handtag är låst. Visas så länge det är låst, också innan någon har dragit i det.
  last: {
    R: 'Högra handen är låst här, så att kort och skarvar stämmer.',
    L: 'Vänstra handen är låst här, så att kort och skarvar stämmer.',
    bada: 'Händerna är låsta här, så att kort och skarvar stämmer.',
    blick: 'Blicken är låst här, så att skarven stämmer.',
  },
  tillFriTid: 'Till närmaste fria tid',
  // Ingen annan tid hjälper.
  lastHela: {
    R: 'Högra handen är låst i hela rörelsen, så att kort och skarvar stämmer.',
    L: 'Vänstra handen är låst i hela rörelsen, så att kort och skarvar stämmer.',
    bada: 'Händerna är låsta i hela rörelsen, så att kort och skarvar stämmer.',
    blick: 'Blicken är låst i hela rörelsen, så att skarven stämmer.',
  },
  forKort: 'Rörelsen är för kort för att justera.',
  blickenSynsInte: 'Dealern tittar utanför bilden just här. Välj en annan tid.',
} as const;
