// En snurr: staplarna på duken, kulan och det som betalas ut. Vad som träffar och vad det ger står i regler.ts.
import { heltal, provaBelopp, type Slump } from '../motor/index.ts';
import { betalar, type Farg, farg, nyckel, ORDNING, provaSatsning, type Satsning, traffar } from './regler.ts';

/** En stapel marker på ett fält. */
export type Stapel = { readonly satsning: Satsning; readonly belopp: number };

/** `utbetalt` är allt som kommer tillbaka, de vinnande insatserna medräknade. `vinnare` är staplarna som träffade. */
export type Snurr = {
  readonly nummer: number;
  readonly farg: Farg;
  readonly utbetalt: number;
  readonly vinnare: readonly Stapel[];
};

/** Lägger marker på ett fält. Ligger det redan en stapel där blir den högre. */
export function satsa(staplar: readonly Stapel[], satsning: Satsning, belopp: number): readonly Stapel[] {
  provaSatsning(satsning);
  provaBelopp(belopp);
  const faltet = nyckel(satsning);
  if (!staplar.some((stapel) => nyckel(stapel.satsning) === faltet)) return [...staplar, { satsning, belopp }];
  return staplar.map((stapel) => (nyckel(stapel.satsning) === faltet ? { ...stapel, belopp: stapel.belopp + belopp } : stapel));
}

/** Kulan landar i ett av de 37 facken, alla lika troliga. Utan staplar är det bara en snurr. */
export function snurra(staplar: readonly Stapel[], slump: Slump): Snurr {
  for (const { satsning, belopp } of staplar) {
    provaSatsning(satsning);
    provaBelopp(belopp);
  }
  const nummer = ORDNING[heltal(slump, ORDNING.length)]!;
  const vinnare = staplar.filter(({ satsning }) => traffar(satsning, nummer));
  const utbetalt = vinnare.reduce((hittills, { satsning, belopp }) => hittills + belopp * (betalar(satsning) + 1), 0);
  return { nummer, farg: farg(nummer), utbetalt, vinnare };
}
