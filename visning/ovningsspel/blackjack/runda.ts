// En runda blackjack: given, spelarens drag och dealerns kort. Vad korten är värda och vem som vinner står i regler.ts.
import {
  blandad, ge, geDolt, gorUpp, hoj, type Kort, type Korthandelse, nyRunda, provaDrag, type Slump, type Spellage, type Svar, vandDolda,
} from '../motor/index.ts';
import { arBlackjack, avgor, DEALERN_STANNAR, LEKAR, summa, type Utfall, utbetalning } from './regler.ts';

export type Plats = 'spelare' | 'dealer';
export type Drag = 'kort' | 'stanna' | 'dubbla';
export type Handelse = Korthandelse<Plats, Utfall>;
export type Lage = Spellage<Plats, Utfall>;

/** Delar ut ur en nyblandad sko. Har någon blackjack är rundan slut direkt. */
export function start(insats: number, slump: Slump): Svar<Lage, Handelse> {
  return startaMed(insats, blandad(LEKAR, slump));
}

/** Samma giv ur en färdig sko, så att ett prov kan bestämma korten. Sidan använder start. */
export function startaMed(insats: number, sko: readonly Kort[]): Svar<Lage, Handelse> {
  let runda = nyRunda<Plats, Utfall>({ spelare: [], dealer: [] }, insats, sko);
  runda = ge(runda, 'spelare');
  runda = ge(runda, 'dealer');
  runda = ge(runda, 'spelare');
  runda = geDolt(runda, 'dealer');

  // Dealern tittar på sitt dolda kort. Ingen får höja mot en hand som redan är avgjord.
  const { kort, dolda } = runda.lage;
  const dealerns = [...kort.dealer, ...dolda.map((dolt) => dolt.kort)];
  return arBlackjack(kort.spelare) || arBlackjack(dealerns) ? avsluta(runda) : runda;
}

/** Dragen som går just nu. `marker` är det spelaren har kvar: räcker det inte till en lika stor insats går det inte att dubbla. */
export function mojliga(lage: Lage, marker = Infinity): readonly Drag[] {
  if (lage.fas === 'slut') return [];
  const farDubbla = lage.kort.spelare.length === 2 && marker >= lage.insats;
  return farDubbla ? ['kort', 'stanna', 'dubbla'] : ['kort', 'stanna'];
}

/** Ett drag. På 21 finns inget kvar att välja, så då går turen till dealern av sig själv. */
export function dra(lage: Lage, drag: Drag): Svar<Lage, Handelse> {
  provaDrag(drag, mojliga(lage));
  let runda: Svar<Lage, Handelse> = { lage, handelser: [] };
  if (drag === 'dubbla') runda = hoj(runda, lage.insats * 2);
  if (drag !== 'stanna') runda = ge(runda, 'spelare');
  const valjerIgen = drag === 'kort' && summa(runda.lage.kort.spelare).summa < 21;
  return valjerIgen ? runda : avsluta(runda);
}

/** Dealern vänder sitt kort, tar fler om det kan avgöra något, och gör upp. */
function avsluta(innan: Svar<Lage, Handelse>): Svar<Lage, Handelse> {
  let runda = vandDolda(innan);
  const { spelare } = runda.lage.kort;
  const redanAvgjort = summa(spelare).summa > 21 || arBlackjack(spelare);
  while (!redanAvgjort && summa(runda.lage.kort.dealer).summa < DEALERN_STANNAR) runda = ge(runda, 'dealer');
  const utfall = avgor(spelare, runda.lage.kort.dealer);
  return gorUpp(runda, utfall, utbetalning(utfall, runda.lage.insats));
}

export type Hand = { readonly kort: readonly Kort[]; readonly summa: number; readonly mjuk: boolean };

/** Det av läget som får visas. Dealerns summa räknar bara korten som ligger med framsidan upp. */
export type Synligt = {
  readonly fas: Lage['fas'];
  readonly insats: number;
  readonly spelare: Hand;
  readonly dealer: Hand;
  /** Så många kort har dealern med baksidan upp. */
  readonly dolda: number;
  readonly utfall: Utfall | null;
  readonly utbetalt: number;
};

export function synligt({ fas, insats, kort, dolda, utfall, utbetalt }: Lage): Synligt {
  const hand = (korten: readonly Kort[]): Hand => ({ kort: korten, ...summa(korten) });
  return { fas, insats, spelare: hand(kort.spelare), dealer: hand(kort.dealer), dolda: dolda.length, utfall, utbetalt };
}
