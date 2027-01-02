// Det som står om en hand på sidan: korten som syns, och vad de är värda. Räknas ur händelserna som har hunnit synas, aldrig ur
// spelets läge, så att en summa aldrig avslöjar ett kort som inte har landat.
import { poang } from '@scout/visning-ovningsspel/baccarat';
import { summa } from '@scout/visning-ovningsspel/blackjack';
import { type Kort, type Korthandelse, oppnaKort } from '@scout/visning-ovningsspel/motor';
import { type Rang, rang } from '@scout/visning-ovningsspel/trekort';
import type { Kortspelet } from './regi.ts';

/** `dolda` är korten med baksidan upp. */
export type Synlighand = { readonly kort: readonly Kort[]; readonly dolda: number };

export function handen(visade: readonly Korthandelse[], plats: string): Synlighand {
  const kort = oppnaKort(visade, plats);
  const alla = visade.filter((handelse) => handelse.slag === 'kort' && handelse.till === plats).length;
  return { kort, dolda: alla - kort.length };
}

/** Summan eller poängen som en siffra. null i trekort, där handen har ett namn i stället, och innan något kort ligger. */
export function siffran(spel: Kortspelet, { kort }: Synlighand): string | null {
  if (!kort.length || spel === 'trekort') return null;
  return String(spel === 'blackjack' ? summa(kort).summa : poang(kort));
}

/** Handen i trekort, när alla tre korten syns. */
export const trekortshand = ({ kort }: Synlighand): Rang | null => (kort.length === 3 ? rang(kort) : null);
