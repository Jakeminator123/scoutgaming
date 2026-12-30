import { bildforslag, dealrar as exempeldealrar, FORSTA_PERSON, forstaDealern, harSamtycke, saknadVinkel } from './pahittat.ts';

// Reglerna för Skapa dealer, från Ny dealer till en godkänd dealer. Rena funktioner, som i hogerruta.ts.
export type Satt = 'kamera' | 'film' | 'bilder' | 'figur' | 'docka';
export type Skarm = 'dealrar' | 'ny' | 'fil' | 'kamera' | 'underlag' | 'kop-bilder' | 'kop-figur' | 'bygge' | 'granska' | 'klar';
export type Vinkel = 'fram' | 'hoger' | 'langt-hoger' | 'vanster' | 'langt-vanster';
export type Hand = 'liten' | 'mellan' | 'stor';
export type Del = 'ansikte' | 'ogon' | 'hander';
export type Dealer = { id: string; namn: string; lage: 'klar' | 'ur-listan'; spel: readonly string[] };
/**
 * vinkel är platsen i VINKLAR som kameran står på. bilder är den valda bilden per vinkel, null när den saknas.
 * bestallt gäller köpet på skärmen: med andel 1 är det framme. steg är byggets steg, 0 till 3, och andel hur långt det har kommit.
 * vald är dealern som kartan och scenen gäller.
 */
export type Skapalage = {
  skarm: Skarm;
  satt: Satt;
  verklig: boolean;
  person: string | null;
  vinkel: number;
  bilder: Record<Vinkel, number | null>;
  ja: boolean;
  bestallt: boolean;
  steg: number;
  andel: number;
  stannade: boolean;
  harStannat: boolean;
  hand: Hand;
  bockar: Record<Del, boolean>;
  namn: string;
  dealrar: readonly Dealer[];
  vald: string;
};
/** vidare är den fyllda knappen när inget annat står: Välj fil, Fortsätt och Godkänn dealern. bestall är köpet, ta-om tar om en bild eller köpet. */
export type Skapahandelse =
  | { gor: 'ny'; satt: Satt }
  | { gor: 'person'; verklig: boolean; person: string | null }
  | { gor: 'bild'; vinkel: Vinkel; bild: number }
  | { gor: 'ja'; ja: boolean }
  | { gor: 'bocka'; del: Del; ja: boolean }
  | { gor: 'hand'; hand: Hand }
  | { gor: 'namn'; namn: string }
  | { gor: 'ur-listan' | 'ta-tillbaka' | 'radera' | 'valj-dealer'; dealer: string }
  | { gor: 'valj-satt' | 'ta-bilden' | 'ta-om' | 'bestall' | 'vidare' | 'tillbaka' | 'avbryt' | 'ta-om-steget' | 'bygg-om' | 'godkann-inte' | 'tick' };
export type Stopp = 'samtycke' | 'bild' | 'ja' | 'bockar' | 'namn' | 'arbetar';

export const VINKLAR: readonly Vinkel[] = ['fram', 'hoger', 'langt-hoger', 'vanster', 'langt-vanster'];
export const DELAR: readonly Del[] = ['ansikte', 'ogon', 'hander'];
export const BYGGSTEG = 4;

const UR_BILDER = ['underlag', 'kop-bilder', 'kop-figur', 'bygge', 'granska', 'klar'] as const;
export const VAGAR: Record<Satt, readonly Skarm[]> = {
  kamera: ['ny', 'fil', 'kamera', ...UR_BILDER],
  film: ['ny', 'fil', ...UR_BILDER],
  bilder: ['ny', 'fil', ...UR_BILDER],
  figur: ['ny', 'fil', 'bygge', 'granska', 'klar'],
  docka: ['ny', 'fil', 'granska', 'klar'],
};

const STEG_2: readonly Skarm[] = ['kop-bilder', 'kop-figur', 'bygge', 'granska', 'klar'];
export const stegFor = (skarm: Skarm): '1-input' | '2-docka' => (STEG_2.includes(skarm) ? '2-docka' : '1-input');

const INGA_BOCKAR: Record<Del, boolean> = { ansikte: false, ogon: false, hander: false };
const arKop = (skarm: Skarm) => skarm === 'kop-bilder' || skarm === 'kop-figur';

function forvaldaBilder(satt: Satt): Record<Vinkel, number | null> {
  const bild = (vinkel: Vinkel) => (satt === 'kamera' || (satt === 'bilder' && vinkel === saknadVinkel) ? null : (bildforslag[vinkel][0]?.nr ?? null));
  return {
    fram: bild('fram'),
    hoger: bild('hoger'),
    'langt-hoger': bild('langt-hoger'),
    vanster: bild('vanster'),
    'langt-vanster': bild('langt-vanster'),
  };
}

function ledigtNamn(dealrar: readonly Dealer[]): string {
  const namn = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((bokstav) => `Dealer ${bokstav}`);
  return namn.find((ett) => !dealrar.some((dealer) => dealer.namn === ett)) ?? 'Dealer';
}

/** En ny dealer från början. Ja är förvalt på frågan om en verklig person, och en person är vald. */
export const nyDealer = (satt: Satt, dealrar: readonly Dealer[], vald = forstaDealern.id): Skapalage => ({
  skarm: 'fil',
  satt,
  verklig: true,
  person: FORSTA_PERSON,
  vinkel: 0,
  bilder: forvaldaBilder(satt),
  ja: false,
  bestallt: false,
  steg: 0,
  andel: 0,
  stannade: false,
  harStannat: false,
  hand: 'mellan',
  bockar: INGA_BOCKAR,
  namn: ledigtNamn(dealrar),
  dealrar,
  vald,
});

/** Dealrarna som har en karta att visa: den första, och de som är gjorda här. */
export const medKarta = ({ dealrar }: Skapalage): readonly Dealer[] =>
  dealrar.filter(({ id }) => id === forstaDealern.id || !exempeldealrar.some((dealer) => dealer.id === id));

/** Dealern som kartan och scenen gäller: den som senast godkändes eller valdes. Raderas den är det den första igen. */
export const valdDealer = (lage: Skapalage): Dealer => medKarta(lage).find(({ id }) => id === lage.vald) ?? forstaDealern;

/** Vad som stoppar den fyllda knappen. Null när den går att trycka på. */
export function stopp(lage: Skapalage): Stopp | null {
  switch (lage.skarm) {
    case 'fil':
      return lage.verklig && !harSamtycke(lage.person) ? 'samtycke' : null;
    case 'kamera':
    case 'underlag':
      return VINKLAR.some((vinkel) => lage.bilder[vinkel] === null) ? 'bild' : null;
    case 'kop-bilder':
    case 'kop-figur':
      if (!lage.bestallt) return lage.ja ? null : 'ja';
      return lage.andel < 1 ? 'arbetar' : null;
    case 'bygge':
      return lage.stannade ? null : 'arbetar';
    case 'granska':
      if (DELAR.some((del) => !lage.bockar[del])) return 'bockar';
      return lage.namn.trim() === '' ? 'namn' : null;
    default:
      return null;
  }
}

/** Sant medan ett köp eller ett bygge pågår. Då behövs tick. */
export const arbetar = (lage: Skapalage): boolean => stopp(lage) === 'arbetar';

/** Skärmen öppnas från början. Varje köp får sitt eget ja, och ett bygge granskas alltid på nytt. */
const oppna = (lage: Skapalage, skarm: Skarm): Skapalage => ({
  ...lage,
  skarm,
  ja: false,
  bestallt: false,
  steg: 0,
  andel: 0,
  stannade: false,
  bockar: INGA_BOCKAR,
});

function vidare(lage: Skapalage): Skapalage {
  if (stopp(lage) || lage.skarm === 'bygge' || lage.skarm === 'ny') return lage;
  if (lage.skarm === 'klar') return oppna(lage, 'dealrar');
  // Ett köp måste vara framme innan nästa skärm.
  if (arKop(lage.skarm) && !lage.bestallt) return lage;
  const vag = VAGAR[lage.satt];
  const nasta = vag[vag.indexOf(lage.skarm) + 1];
  if (!nasta || !vag.includes(lage.skarm)) return lage;
  if (nasta !== 'klar') return oppna(lage, nasta);
  const namn = lage.namn.trim();
  // Ett nummer ur exemplet används aldrig igen: det bestämmer hur dealern ser ut.
  const nr = Math.max(exempeldealrar.length, ...lage.dealrar.map(({ id }) => Number(/^dealer-(\d+)$/.exec(id)?.[1] ?? 0))) + 1;
  const id = `dealer-${nr}`;
  return { ...lage, skarm: 'klar', namn, dealrar: [{ id, namn, lage: 'klar', spel: [] }, ...lage.dealrar], vald: id };
}

function tillbaka(lage: Skapalage): Skapalage {
  if (lage.skarm === 'ny') return oppna(lage, 'dealrar');
  // Ett köp som är på väg avbryts med Avbryt.
  if (arKop(lage.skarm) && arbetar(lage)) return lage;
  const vag = VAGAR[lage.satt];
  // Ett omtaget bygge av en färdig docka går tillbaka till filen, som är steget före granskningen.
  const har = lage.skarm === 'bygge' && !vag.includes('bygge') ? 'granska' : lage.skarm;
  const forra = vag[vag.indexOf(har) - 1];
  if (!forra || forra === 'bygge' || lage.skarm === 'klar') return lage;
  const nytt = oppna(lage, forra);
  // Det som redan är köpt köps inte igen.
  return arKop(forra) ? { ...nytt, bestallt: true, andel: 1 } : nytt;
}

function tick(lage: Skapalage): Skapalage {
  if (!arbetar(lage)) return lage;
  const fram = (del: number) => Math.min(1, Math.round((lage.andel + del) * 100) / 100);
  if (lage.skarm !== 'bygge') return { ...lage, andel: fram(0.05) };
  // Byggets fyra steg delar på samma tid som ett köp.
  const andel = fram(0.2);
  // En färdig figur stannar en gång, så att Ta om steget syns.
  if (lage.satt === 'figur' && lage.steg === 2 && !lage.harStannat && andel > 0.5) return { ...lage, andel, stannade: true, harStannat: true };
  if (andel < 1) return { ...lage, andel };
  return lage.steg + 1 < BYGGSTEG ? { ...lage, steg: lage.steg + 1, andel: 0 } : oppna(lage, 'granska');
}

const bytDealer = (lage: Skapalage, id: string, ny: Dealer['lage']): Skapalage => ({
  ...lage,
  dealrar: lage.dealrar.map((dealer) => (dealer.id === id ? { ...dealer, lage: ny } : dealer)),
});

/** En händelse som inte går på skärmen ger samma läge tillbaka. */
export function stegaSkapa(lage: Skapalage, handelse: Skapahandelse): Skapalage {
  const { skarm } = lage;
  switch (handelse.gor) {
    case 'valj-satt':
      return oppna(lage, 'ny');
    case 'ny':
      return nyDealer(handelse.satt, lage.dealrar, lage.vald);
    case 'person':
      return { ...lage, verklig: handelse.verklig, person: handelse.verklig ? handelse.person : null };
    case 'bild':
      return { ...lage, bilder: { ...lage.bilder, [handelse.vinkel]: handelse.bild } };
    case 'ja':
      return { ...lage, ja: handelse.ja };
    case 'bocka':
      return skarm === 'granska' ? { ...lage, bockar: { ...lage.bockar, [handelse.del]: handelse.ja } } : lage;
    case 'hand':
      // En annan hand är en annan docka, så den granskas från början.
      return handelse.hand === lage.hand ? lage : { ...lage, hand: handelse.hand, bockar: INGA_BOCKAR };
    case 'namn':
      return { ...lage, namn: handelse.namn };
    case 'ur-listan':
      return bytDealer(lage, handelse.dealer, 'ur-listan');
    case 'ta-tillbaka':
      return bytDealer(lage, handelse.dealer, 'klar');
    case 'radera':
      // En dealer som ett spel använder går inte att radera.
      return { ...lage, dealrar: lage.dealrar.filter(({ id, spel }) => id !== handelse.dealer || spel.length > 0) };
    case 'valj-dealer':
      return { ...lage, vald: handelse.dealer };
    case 'ta-bilden': {
      const vinkel = VINKLAR[lage.vinkel];
      if (skarm !== 'kamera' || !vinkel || lage.bilder[vinkel] !== null) return lage;
      const bilder = { ...lage.bilder, [vinkel]: bildforslag[vinkel][0]?.nr ?? 1 };
      // Kameran står kvar på den sista vinkeln när alla är tagna.
      return { ...lage, bilder, vinkel: Math.min(lage.vinkel + 1, VINKLAR.length - 1) };
    }
    case 'ta-om': {
      if (arKop(skarm)) return lage.bestallt && lage.andel === 1 ? oppna(lage, skarm) : lage;
      const har = VINKLAR[lage.vinkel];
      if (skarm !== 'kamera' || !har) return lage;
      // Den senaste bilden: den man står på om den är tagen, annars den förra.
      const nr = lage.bilder[har] === null ? lage.vinkel - 1 : lage.vinkel;
      const vinkel = VINKLAR[nr];
      return vinkel ? { ...lage, vinkel: nr, bilder: { ...lage.bilder, [vinkel]: null } } : lage;
    }
    case 'bestall':
      return arKop(skarm) && !lage.bestallt && lage.ja ? { ...lage, bestallt: true, andel: 0 } : lage;
    case 'vidare':
      return vidare(lage);
    case 'tillbaka':
      return tillbaka(lage);
    case 'avbryt':
      if (skarm === 'bygge') return tillbaka(lage);
      return arKop(skarm) && arbetar(lage) ? oppna(lage, skarm) : lage;
    case 'ta-om-steget':
      return lage.stannade ? { ...lage, stannade: false, andel: 0 } : lage;
    case 'bygg-om':
      return skarm === 'granska' ? oppna(lage, 'bygge') : lage;
    case 'godkann-inte':
      return skarm === 'granska' ? oppna(lage, 'dealrar') : lage;
    case 'tick':
      return tick(lage);
  }
}

/**
 * Läget som ett steg visar. Steg 1 visar dealrarna när arbetet har gått vidare.
 * Öppnas steg 2 utan att något är påbörjat byggs en färdig figur. Är man mitt i steg 1 står läget kvar, och steg 2 säger att steg 1 inte är klart.
 */
export function lageI(steg: '1-input' | '2-docka', lage: Skapalage): Skapalage {
  if (stegFor(lage.skarm) === steg) return lage;
  if (steg === '1-input') return { ...lage, skarm: 'dealrar' };
  return lage.skarm === 'dealrar' ? { ...nyDealer('figur', lage.dealrar, lage.vald), skarm: 'bygge' } : lage;
}
