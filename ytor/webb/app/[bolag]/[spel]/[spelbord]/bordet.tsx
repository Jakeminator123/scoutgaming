'use client';

import type { Speltyp } from '@scout/grund-publicering/adress';
import type { Spelbordsval } from '@scout/spel-blackjack-klient/spelbord';
import { SPELKLIENTER } from '../../../../spelklienter.ts';

/** Ingen ny scen mitt i besöket än: scenen från öppningen gäller. En funktion kan inte skickas från servern, så den står här. */
const utanScen: Spelbordsval['hamtaScen'] = async () => null;

export function Bordet({ spel, ...val }: Omit<Spelbordsval, 'hamtaScen'> & { spel: Speltyp }) {
  const Klient = SPELKLIENTER[spel];
  return <Klient {...val} hamtaScen={utanScen} />;
}
