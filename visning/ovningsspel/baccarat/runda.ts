// En runda baccarat. Spelaren väljer bara före given, så hela rundan blir ett enda svar. Reglerna står i regler.ts.
import {
  blandad, ge, gorUpp, type Kort, type Korthandelse, nyRunda, type Slump, type Spellage, type Svar,
} from '../motor/index.ts';
import { arNaturlig, avgor, bankenTar, LEKAR, poang, spelarenTar, type Utfall, utbetalning, type Val } from './regler.ts';

export type Plats = 'spelare' | 'bank';
export type Handelse = Korthandelse<Plats, Utfall>;
export type Lage = Spellage<Plats, Utfall>;

/** En hel runda ur en nyblandad sko. `fas` är alltid slut. */
export function spela(val: Val, insats: number, slump: Slump): Svar<Lage, Handelse> {
  return spelaMed(val, insats, blandad(LEKAR, slump));
}

/** Samma runda ur en färdig sko, så att ett prov kan bestämma korten. Sidan använder spela. */
export function spelaMed(val: Val, insats: number, sko: readonly Kort[]): Svar<Lage, Handelse> {
  let runda = nyRunda<Plats, Utfall>({ spelare: [], bank: [] }, insats, sko);
  runda = ge(runda, 'spelare');
  runda = ge(runda, 'bank');
  runda = ge(runda, 'spelare');
  runda = ge(runda, 'bank');

  const { spelare, bank } = runda.lage.kort;
  if (!arNaturlig(spelare) && !arNaturlig(bank)) {
    if (spelarenTar(poang(spelare))) runda = ge(runda, 'spelare');
    const spelarensTredje = runda.lage.kort.spelare[2];
    if (bankenTar(poang(bank), spelarensTredje)) runda = ge(runda, 'bank');
  }

  const utfall = avgor(runda.lage.kort.spelare, runda.lage.kort.bank);
  return gorUpp(runda, utfall, utbetalning(val, utfall, insats));
}
