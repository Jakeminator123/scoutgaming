'use client';

import type { Speltyp } from '@scout/grund-publicering/adress';
import type { Spelbordsval } from '@scout/spel-blackjack-klient/spelbord';
import { SPELKLIENTER } from '../../../../spelklienter.ts';

/** Bordet är platt tills sidan läser scenen. En funktion kan inte skickas från servern, så den står här. */
const utanScen: Spelbordsval['hamtaScen'] = async () => null;

export function Bordet({ spel, ...val }: Omit<Spelbordsval, 'scen' | 'hamtaScen'> & { spel: Speltyp }) {
  const Klient = SPELKLIENTER[spel];
  return <Klient {...val} scen={null} hamtaScen={utanScen} />;
}
