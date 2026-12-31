// En post per speltyp. Den enda filen som importerar @scout/spel-* som kod: kanalen och rutterna når speltypen genom värdet.
import { synligPresentation } from '@scout/spel-blackjack/kontrakt/handelser';
import { FELKODER, INTERNA_KODER, synligtSvar, tolkaKommando } from '@scout/spel-blackjack/kontrakt/kommandon';
import { synligtLage } from '@scout/spel-blackjack/kontrakt/lage';
import { oversattPresentation, provaSkobevis, skapaKoordinator } from '@scout/spel-blackjack/spelbord';
import type { Speltyp } from './typer.ts';

const SPELTYPER: ReadonlyMap<string, Speltyp> = new Map(([
  {
    slag: 'blackjack', tolkaKommando, synligtSvar, synligtLage, synligPresentation, felkoder: FELKODER, internaKoder: INTERNA_KODER,
    skapaKoordinator, oversattPresentation, provaSkobevis,
  },
] satisfies Speltyp[]).map((typ) => [typ.slag, Object.freeze(typ)]));

/** Ett okänt slag kastar. */
export function speltyp(slag: string): Speltyp {
  const typ = SPELTYPER.get(slag);
  if (!typ) throw new Error('Okänd speltyp.');
  return typ;
}
