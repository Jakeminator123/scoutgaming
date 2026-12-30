'use client';

import { Lankknapp, Segment } from '@scout/visning-utseende';
import { useState } from 'react';
import type { Bakgrund, Bordsfarg } from '../../../delar/scenbild.tsx';
import { studio } from '../../../texter/visning/studio.ts';
import { type Scenval, scenfraga } from '../scen.ts';
import { TVA_SPALTER, useScen, Vidare } from './meny.tsx';
import { useSkapa } from './minne.tsx';
import { Scenkort } from './scenkort.tsx';
import { valdDealer } from './skapa.ts';

const { scen: ord } = studio;
const lista = <T extends string>(namn: Record<T, string>) => (Object.keys(namn) as T[]).map((varde) => ({ varde, namn: namn[varde] }));

/** Steg 4: det enda stället där delarna väljs var för sig. Efter det är scenen en färdig sak. */
export function GraStudio() {
  // Next läser om adressen lite senare, så bilden följer det egna läget och ändras direkt.
  const [scen, bytScen] = useState(useScen());
  const [skapa] = useSkapa();
  const byt = (ny: Scenval) => {
    bytScen(ny);
    window.history.replaceState(null, '', scenfraga(ny));
  };
  return (
    <div className={TVA_SPALTER}>
      <div className="flex min-w-0 flex-col gap-3 self-start">
        <Scenkort scen={scen} />
        <Lankknapp kommer>{ord.spela}</Lankknapp>
      </div>
      <div className="flex min-w-0 flex-col gap-6">
        <div>
          <p className="text-base font-medium">{ord.dealer}</p>
          <p className="mt-1 text-md text-svag">
            <span className="text-skrift">{valdDealer(skapa).namn}</span> · {ord.franDockan}
          </p>
        </div>
        <Segment etikett={ord.bakgrund} val={lista<Bakgrund>(studio.bakgrunder)} valt={scen.bakgrund} onByt={(bakgrund) => byt({ ...scen, bakgrund })} />
        <Segment etikett={ord.bord} val={lista<Bordsfarg>(studio.bord)} valt={scen.bord} onByt={(bord) => byt({ ...scen, bord })} />
        <p className="text-base text-svag">{ord.senare}</p>
        <Vidare till="5-lagg-ut">{ord.vidare}</Vidare>
      </div>
    </div>
  );
}
