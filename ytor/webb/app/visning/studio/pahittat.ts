import { exempel } from '../../../texter/visning/exempel.ts';
import { studio } from '../../../texter/visning/studio.ts';
import { type Direktiv, type Kartlage, type Klipp, type Kort, forstaKlipp, raknaOm, type Vag } from './hogerruta.ts';
import type { Stadium, Stalle } from './karta.ts';
import type { Dealer, Vinkel } from './skapa.ts';

// Allt påhittat i studions visning: korten med sina klipp, dealrarna, personerna, bilderna och priserna. Vilka klipp som ska finnas är inte bestämt.
const { namn } = studio.karta;
const PLATSER = [1, 2, 3, 4, 5, 6, 7];
const GIVNA = [1, 2, 3, 4, 5];
const [SALONGEN, NATTBORDET] = exempel.spel.map((spel) => spel.namn);

const NYA_VAGAR: readonly Vag[] = ['rakna-fram', 'ladda-upp', 'filma-dockan'];
const RORELSEN_FINNS: readonly Vag[] = ['gor-klar', ...NYA_VAGAR];
// En rörelse utan mål går inte att räkna fram ur ett annat kort.
const UTAN_MAL: readonly Vag[] = ['ladda-upp', 'filma-dockan'];

const direktiv = (text: string, andring: Partial<Direktiv> = {}): Direktiv => ({ text, stamning: null, ofta: 'ibland', lugn: false, styras: false, slutord: '', ...andring });

type Klippval = Partial<Omit<Klipp, 'id' | 'spel'>> & { spel?: readonly (string | undefined)[] };
let nr = 0;
const klippen = (sekunder: number, vag: Vag, val: readonly Klippval[]): Klipp[] =>
  val.map((ett, plats) => {
    nr += 1;
    const spel = (ett.spel ?? []).filter((spelet) => spelet !== undefined);
    return { id: `klipp-${nr}`, namn: studio.karta.klippnamn(plats + 1), lage: 'godkant', rad: null, val: plats === 0 ? 'forval' : 'variant', vag, andel: 1, sekunder, fore: null, ...ett, spel };
  });

type Uppgift = {
  stadium: Stadium;
  namn: string;
  fran: Stalle;
  till: Stalle;
  plats?: number | 'dealer';
  kort?: number;
  text: Direktiv;
  sekunder?: number;
  vagar?: readonly Vag[];
  /** Klippen på kortet. Ett tomt fält är ett godkänt klipp, och en tom lista är ett hål. */
  klipp?: readonly Klippval[];
};
const kort = ({ stadium, namn: kortnamn, fran, till, plats, kort: nummer, text, sekunder = 2, vagar = UTAN_MAL, klipp = [{}] }: Uppgift, ordning: number): Kort =>
  raknaOm({
    id: `kort-${ordning + 1}`,
    stadium,
    namn: kortnamn,
    fran,
    till,
    plats: plats ?? null,
    kort: nummer ?? null,
    finns: false,
    varianter: 0,
    vagar,
    klipp: klippen(sekunder, vagar.includes('rakna-fram') ? 'rakna-fram' : 'ladda-upp', klipp),
    direktiv: text,
  });

// De rutor i given som inte bara har ett godkänt klipp. Nyckeln är plats och kort.
const SARSKILDA: Record<string, readonly Klippval[]> = {
  '1-1': [{ spel: [SALONGEN, NATTBORDET] }, {}, {}],
  '1-2': [{}, { lage: 'vantar', val: 'bort', spel: [NATTBORDET] }],
  '2-1': [{ spel: [SALONGEN] }, {}, { val: 'bort' }],
  '2-2': [{}, { lage: 'nytt' }],
  '3-3': [{ lage: 'passar-inte' }],
  '4-1': [{}, {}],
  '5-4': [{ lage: 'stannade', val: 'variant', andel: 0.4 }],
  '6-4': [{ lage: 'nytt', val: 'variant' }],
};

const giv = (plats: number | 'dealer', nummer: number): Uppgift => ({
  stadium: 'GIV',
  namn: plats === 'dealer' ? namn.givDealer(nummer) : namn.giv(nummer, plats),
  fran: 'A2M',
  till: 'A2M',
  plats,
  kort: nummer,
  text: direktiv(plats === 'dealer' ? 'Lägg kortet framför dig utan att titta på det.' : 'Lägg kortet lugnt på platsen. Titta på spelaren när det ligger.'),
  sekunder: 1.4,
  // För de tidiga platserna finns rörelsen redan. För resten saknas den.
  vagar: plats !== 'dealer' && plats <= 3 ? RORELSEN_FINNS : NYA_VAGAR,
  klipp: SARSKILDA[`${plats}-${nummer}`] ?? (nummer === 5 || (plats === 'dealer' && nummer === 4) ? [] : [{}]),
});

const uppgifter: readonly Uppgift[] = [
  { stadium: 'VILA', namn: namn.vantar, fran: 'A1', till: 'A1', text: direktiv('Stå lugnt med händerna på bordet. Andas och blinka.', { stamning: 'lugn', ofta: 'ofta', lugn: true }), sekunder: 6, klipp: [{ spel: [SALONGEN, NATTBORDET] }, {}, {}, {}] },
  { stadium: 'VILA', namn: namn.serSigOm, fran: 'A1', till: 'A1', text: direktiv('Titta runt bordet, från plats till plats.', { stamning: 'lugn' }), sekunder: 4, klipp: [{}, {}, {}] },
  { stadium: 'VILA', namn: namn.nickar, fran: 'A1', till: 'A1', text: direktiv('Nicka kort mot spelaren och le.', { stamning: 'glad', ofta: 'sallan' }), klipp: [] },
  { stadium: 'REDO', namn: namn.tillSkon, fran: 'A1', till: 'A2.3', text: direktiv('För handen till skon i en mjuk båge.') },
  { stadium: 'REDO', namn: namn.franSkon, fran: 'A2.3', till: 'A1', text: direktiv('Lägg tillbaka handen på bordet.') },
  ...PLATSER.flatMap((plats) => GIVNA.map((nummer) => giv(plats, nummer))),
  ...GIVNA.map((nummer) => giv('dealer', nummer)),
  ...PLATSER.map(
    (plats): Uppgift => ({
      stadium: 'SPELARENS TUR',
      namn: namn.pekar(plats),
      fran: 'A1',
      till: 'A1',
      plats,
      text: direktiv('Peka på platsen med öppen hand och vänta på svaret.'),
      vagar: NYA_VAGAR,
      klipp: plats === 7 ? [] : [{}],
    }),
  ),
  { stadium: 'DEALERNS TUR', namn: namn.vander, fran: 'A1', till: 'A1', plats: 'dealer', kort: 2, text: direktiv('Vänd kortet långsamt, så att alla hinner se.', { stamning: 'spand', slutord: 'langsamt' }), sekunder: 3, klipp: [{ spel: [SALONGEN] }, {}] },
  ...PLATSER.map(
    (plats): Uppgift => ({
      stadium: 'AVSLUT',
      namn: namn.betalar(plats),
      fran: 'A1',
      till: 'A1',
      plats,
      text: direktiv('Skjut fram markerna och le mot spelaren.', { stamning: 'glad' }),
      // En ruta där inget sätt ger ett klipp: där går det inte att beställa.
      vagar: plats === 7 ? [] : NYA_VAGAR,
      klipp: plats < 6 ? [{}] : [],
    }),
  ),
  { stadium: 'AVSLUT', namn: namn.samlarIn, fran: 'S1', till: 'A1', text: direktiv('Samla in korten i ett enda svep.'), sekunder: 3 },
];

export const exempelkort: readonly Kort[] = uppgifter.map(kort);

// Kartan öppnas på en ruta med både förval och variant, så att valet går att byta direkt.
function kartan(alla: readonly Kort[]): Kartlage {
  const start = alla.find(({ plats, kort: nummer }) => plats === 2 && nummer === 1) ?? alla[0];
  return { kort: alla, valt: start?.id ?? '', klipp: start ? forstaKlipp(start) : null, ruta: 'kortet', nej: null, utkast: null, innan: null };
}
export const kartstart = kartan(exempelkort);
/** Kartan för en ny dealer. Inget spel använder den än, så inget väntar på radering och inget har slutat passa. */
export const nyDealerkarta = kartan(
  exempelkort.map((ett) => raknaOm({ ...ett, klipp: ett.klipp.filter(({ lage }) => lage === 'godkant' || lage === 'nytt').map((klipp) => ({ ...klipp, spel: [] })) })),
);

/** Personer i underlaget. Utan samtycke går det inte att bygga en dealer av personen. */
export const personer: readonly { id: string; namn: string; samtycke: boolean }[] = [
  { id: 'person-a', namn: 'Person A', samtycke: true },
  { id: 'person-b', namn: 'Person B', samtycke: false },
];
export const FORSTA_PERSON = 'person-a';
export const harSamtycke = (id: string | null): boolean => personer.some((person) => person.id === id && person.samtycke);

/** Spelen är de som visningen redan har, så att samma dealer är låst av samma spel överallt. */
const spelMed = (dealer: string): readonly string[] =>
  exempel.spel.filter(({ scen }) => exempel.scener.some((en) => en.id === scen && en.dealer === dealer)).map((spel) => spel.namn);
/** Dealern som kartan och scenen gäller tills en ny är godkänd. Ett spel använder den, så den går inte att radera. */
export const forstaDealern: Dealer = { id: 'dealer-1', namn: 'Dealer A', lage: 'klar', spel: spelMed('Dealer A') };
export const dealrar: readonly Dealer[] = [
  forstaDealern,
  { id: 'dealer-2', namn: 'Dealer B', lage: 'klar', spel: spelMed('Dealer B') },
  { id: 'dealer-3', namn: 'Dealer C', lage: 'ur-listan', spel: spelMed('Dealer C') },
  { id: 'dealer-4', namn: 'Dealer D', lage: 'klar', spel: [] },
];

/** Bilderna att välja bland, per vinkel. Den första är förvald. */
export const bildforslag: Record<Vinkel, readonly { nr: number; rad: string }[]> = {
  fram: [{ nr: 1, rad: 'Skarp' }, { nr: 2, rad: 'Blundar' }, { nr: 3, rad: 'Lite mörk' }],
  hoger: [{ nr: 1, rad: 'Skarp' }, { nr: 2, rad: 'Lite suddig' }],
  'langt-hoger': [{ nr: 1, rad: 'Skarp' }, { nr: 2, rad: 'Håret täcker örat' }],
  vanster: [{ nr: 1, rad: 'Skarp' }, { nr: 2, rad: 'Lite mörk' }],
  'langt-vanster': [{ nr: 1, rad: 'Lite mörk, men går att använda' }, { nr: 2, rad: 'Suddig' }],
};
/** Vinkeln som saknas när man lämnar egna bilder. Där väljer ägaren själv. */
export const saknadVinkel: Vinkel = 'langt-vanster';

/** Priserna i USD, och krediterna hos den som gör jobbet. kvar är det som får köpas för i dag. */
export const priser = {
  'kop-bilder': { vantat: 0.3, hogst: 5, krediter: 12, kvar: 20 },
  'kop-figur': { vantat: 1.2, hogst: 5, krediter: 48, kvar: 19.7 },
} as const;
