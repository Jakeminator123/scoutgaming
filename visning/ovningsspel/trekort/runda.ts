// En runda trekortspoker: tre kort var, ett enda val, och sedan visar dealern. Reglerna står i regler.ts.
import {
  blandad, ge, geDolt, gorUpp, hoj, type Kort, type Korthandelse, nyRunda, provaDrag, type Slump, type Spellage, type Svar, vandDolda,
} from '../motor/index.ts';
import { avgor, LEKAR, type Rang, rang, type Utfall, utbetalning } from './regler.ts';

export type Plats = 'spelare' | 'dealer';
/** `spela` kostar en insats till, lika stor som anten. `lagg` lägger handen, och då är anten förlorad. */
export type Drag = 'spela' | 'lagg';
export type Handelse = Korthandelse<Plats, Utfall>;
export type Lage = Spellage<Plats, Utfall>;

/** Delar ut ur en nyblandad lek: först spelarens tre kort med framsidan upp, sedan dealerns tre med baksidan upp. */
export function start(ante: number, slump: Slump): Svar<Lage, Handelse> {
  return startaMed(ante, blandad(LEKAR, slump));
}

/** Samma giv ur en färdig sko, så att ett prov kan bestämma korten. Sidan använder start. */
export function startaMed(ante: number, sko: readonly Kort[]): Svar<Lage, Handelse> {
  let runda = nyRunda<Plats, Utfall>({ spelare: [], dealer: [] }, ante, sko);
  for (let nr = 0; nr < 3; nr++) runda = ge(runda, 'spelare');
  for (let nr = 0; nr < 3; nr++) runda = geDolt(runda, 'dealer');
  return runda;
}

/** Dragen som går just nu. `marker` är det spelaren har kvar: räcker det inte till en ante till går det bara att lägga sig. */
export function mojliga(lage: Lage, marker = Infinity): readonly Drag[] {
  if (lage.fas === 'slut') return [];
  return marker >= lage.insats ? ['spela', 'lagg'] : ['lagg'];
}

/** Spelarens enda val. Dealern visar sina kort också för den som la sig. */
export function dra(lage: Lage, drag: Drag): Svar<Lage, Handelse> {
  provaDrag(drag, mojliga(lage));
  const ante = lage.insats;
  let runda: Svar<Lage, Handelse> = { lage, handelser: [] };
  if (drag === 'spela') runda = hoj(runda, ante * 2);
  runda = vandDolda(runda);
  const spelarens = rang(runda.lage.kort.spelare);
  const dealerns = rang(runda.lage.kort.dealer);
  const utfall = drag === 'lagg' ? 'lagd' : avgor(spelarens, dealerns);
  return gorUpp(runda, utfall, utbetalning(utfall, ante, spelarens));
}

/** Det av läget som får visas. Dealerns `rang` är null tills korten är vända. */
export type Synligt = {
  readonly fas: Lage['fas'];
  readonly insats: number;
  readonly spelare: { readonly kort: readonly Kort[]; readonly rang: Rang };
  readonly dealer: { readonly kort: readonly Kort[]; readonly rang: Rang | null };
  /** Så många kort har dealern med baksidan upp. */
  readonly dolda: number;
  readonly utfall: Utfall | null;
  readonly utbetalt: number;
};

export function synligt({ fas, insats, kort, dolda, utfall, utbetalt }: Lage): Synligt {
  const spelare = { kort: kort.spelare, rang: rang(kort.spelare) };
  const dealer = { kort: kort.dealer, rang: dolda.length > 0 ? null : rang(kort.dealer) };
  return { fas, insats, spelare, dealer, dolda: dolda.length, utfall, utbetalt };
}
