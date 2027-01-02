// Giltiga exempel på kontraktets former. Alla värden är påhittade. Proven ändrar i dem och ser vad som nekas.
import type { AvgjordHand, Bordsbild, Fas, Hand, Historik, Plats, Provat, Samtalsfraga, Samtalssvar } from '../kontrakt.ts';

/** Ett påhittat uuid med samma siffra överallt. */
export const uuid = (siffra: string): string => '8-4-4-4-12'.replace(/\d+/g, (antal) => siffra.repeat(Number(antal)));
export const BORDET = { bolag: uuid('1'), bord: uuid('2'), dealer: uuid('3') };
export const RUNDA = uuid('4');
export const FORRA_RUNDAN = uuid('5');
export const SPELARE = 'a1'.repeat(32);
export const ANNAN = 'b2'.repeat(32);
export const NU = 1_800_000_000_000;

const HAND: Hand = { nr: 1, kort: ['8♠', 'K♦'] };
export const FORRA_HANDEN: AvgjordHand = { runda: FORRA_RUNDAN, utfall: 'vann', insats: 5000, netto: 5000 };
/** En hand från en tidigare sittning: den står i senaste men räknas inte i sittningen. */
const ALDRE_HANDEN: AvgjordHand = { runda: uuid('7'), utfall: 'forlorade', insats: 2500, netto: -2500 };
export const HISTORIK: Historik = { senaste: [FORRA_HANDEN, ALDRE_HANDEN], sittning: { hander: 1, netto: 5000 } };
export const INGEN_HISTORIK: Historik = { senaste: [], sittning: { hander: 0, netto: 0 } };
const PLATS: Plats = { plats: 2, spelare: SPELARE, namn: 'Provspelare 1', saldo: 97_500, insats: 2500, hander: [HAND], historik: HISTORIK };
const ANDRA: Plats = { plats: 5, spelare: ANNAN, namn: 'Provspelare 2', saldo: 0, insats: 100_000, hander: [{ nr: 1, kort: ['10♥', '5♣'] }], historik: INGEN_HISTORIK };

/** En spelare på plats 2 och en annan på plats 5, mitt i spelarens tur. */
export const BILD: Bordsbild = {
  ...BORDET, version: 7, runda: RUNDA, fas: 'spelarens_tur', sprak: 'sv', valuta: 'SEK', skickad: NU, synligFran: NU - 50, slut: NU + 15_000, tur: 2,
  dealerkort: ['A♣'], platser: [PLATS, ANDRA],
};
const utanKort = BILD.platser.map((plats) => ({ ...plats, hander: [] }));
const ingenTur = { tur: null, slut: null };
/** En delad plats: den ena handen förlorade och den andra vann. Rundan är med i historiken. */
const DELAD: Plats = {
  ...PLATS, insats: 5000, hander: [{ nr: 1, kort: ['8♠', 'K♦', '5♣'], utfall: 'forlorade' }, { nr: 2, kort: ['8♥', 'Q♣', '2♠'], utfall: 'vann' }],
  historik: {
    senaste: [{ runda: RUNDA, utfall: 'vann', insats: 2500, netto: 2500 }, { runda: RUNDA, utfall: 'forlorade', insats: 2500, netto: -2500 }, FORRA_HANDEN, ALDRE_HANDEN],
    sittning: { hander: 3, netto: 5000 },
  },
};

/** En giltig bild per fas. */
export const BILDER: Readonly<Record<Fas, Bordsbild>> = {
  insatser: { ...BILD, fas: 'insatser', runda: null, tur: null, dealerkort: [], platser: utanKort },
  giv: { ...BILD, ...ingenTur, fas: 'giv', dealerkort: [], platser: [PLATS, utanKort[1]!] },
  forsakring: { ...BILD, fas: 'forsakring', tur: null },
  spelarens_tur: BILD,
  dealerns_tur: { ...BILD, ...ingenTur, fas: 'dealerns_tur', dealerkort: ['A♣', '6♠', '3♦'] },
  avgjord: { ...BILD, ...ingenTur, fas: 'avgjord', dealerkort: ['A♣', '8♠'], platser: [DELAD] },
};

export const SAMTAL: Samtalsfraga = { id: uuid('8'), ...BORDET, spelare: SPELARE, version: 7, spelversion: 3, talaInomMs: 12_000, text: 'Hur går det för dig?' };
/** Svaret på SAMTAL. Det gäller kortare än talfönstret. */
export const SVARET: Samtalssvar = { id: uuid('6'), fraga: SAMTAL.id, text: 'Jag visar ett ess.', stamning: 'lekfull', gallerMs: 9000, version: 7, runda: RUNDA };

/**
 * Fält som aldrig får följa med, på någon nivå i någon form: det dolda, vem kontot är, betalningar, mätdata och sådant som
 * kunde styra spelet. Det sista namnet är ett eget fält när det kommer ur JSON.
 */
export const FORBJUDNA = [
  'sko', 'skon', 'shoe', 'shoeDraw', 'serial', 'holeDraw', 'doltKort', 'kommandeKort', 'nastaKort', 'konto', 'kontoId', 'spelarId', 'epost', 'mejl',
  'riktigtNamn', 'fornamn', 'adress', 'telefon', 'betalning', 'bankkonto', 'kortnummer', 'modell', 'ms', 'totalMs', 'usage', 'forbrukning', 'matning',
  'klipp', 'sha256', 'forslag', 'atgard', 'andraSaldo', 'vanta', 'pausa', '__proto__',
];

/** Värdet som det kommer fram: genom JSON, med ett fält till. Finns fältet redan gäller det riktiga värdet. */
export const medFalt = (varde: object, falt: string): unknown => JSON.parse(`{${JSON.stringify(falt)}:1,${JSON.stringify(varde).slice(1)}`);

/** Meningen som en prövare nekar med. Den kan hamna i en logg, så den får aldrig bära ett namn eller ett saldo ur bilden. */
export function felet(provat: Provat<unknown>): string {
  if (provat.ok) throw new Error(`Godtogs: ${JSON.stringify(provat.varde)}`);
  if (/provspelare|provbolag|97500/i.test(provat.fel)) throw new Error(`Meningen bär en uppgift om spelaren: ${provat.fel}`);
  return provat.fel;
}
