'use client';

import type { Speltyp } from '@scout/grund-publicering/adress';
import type { Spelbordsval } from '@scout/spel-blackjack-klient/spelbord';
import { useMemo } from 'react';
import { SPELKLIENTER } from '../../../../spelklienter.ts';
import { skapaHamtaScen } from './hamta-scen.ts';

/** En funktion kan inte skickas från servern, så hamtaScen skapas här. Den är densamma så länge bordet är det. */
export function Bordet({ spel, ...val }: Omit<Spelbordsval, 'hamtaScen'> & { spel: Speltyp }) {
  const Klient = SPELKLIENTER[spel];
  const { bordId } = val;
  const hamtaScen = useMemo(() => skapaHamtaScen(bordId), [bordId]);
  return <Klient {...val} hamtaScen={hamtaScen} />;
}
