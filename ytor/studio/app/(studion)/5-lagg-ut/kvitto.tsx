'use client';

import { Knapp, Lankknapp } from '@scout/visning-utseende';
import { useEffect, useRef } from 'react';
import type { Kvittosvar } from '../../../scenrutter.ts';
import { laggUt } from '../../../texter/lagg-ut.ts';
import { Spellista } from './foljder.tsx';

const ord = laggUt.kvitto;
/** Webbens lobby med Scouts eget bolag valt. */
const SCOUTS_LOBBY = '/lobby?bolag=scout';

/** Vad trycket gav. `iLobbyn`: Scout har ett spel med scenen, och då leder den fyllda knappen dit. */
export function Kvitto({ kvitto, iLobbyn, onFler }: { kvitto: Kvittosvar; iLobbyn: boolean; onFler: () => void }) {
  const { utlaggning, bolag, spel, scoutspel } = kvitto;
  const rubrik = useRef<HTMLHeadingElement>(null);
  // Knappen som hade fokus är borta. Rubriken tar över det och läses upp.
  useEffect(() => rubrik.current?.focus(), []);
  return (
    <div className="flex min-w-0 flex-col gap-6 wrap-anywhere">
      <div>
        <h2 ref={rubrik} tabIndex={-1} className="text-2xl">
          {ord.rubrik}
        </h2>
        <p className="mt-1 text-md text-svag">{ord.utlaggning(utlaggning)}</p>
      </div>
      {scoutspel === null ? null : <p className="text-md text-pretty text-godkant">{ord.nyttSpel(scoutspel)}</p>}
      {/* Alla som har scenen, också de som hade den före trycket. */}
      {bolag.length === 0 ? null : (
        <section>
          <h3 className="text-base font-medium">{ord.bolag}</h3>
          <ul className="mt-2 flex flex-col gap-1 text-md text-svag">
            {bolag.map((ett) => (
              <li key={ett}>{ett}</li>
            ))}
          </ul>
        </section>
      )}
      {spel.length === 0 ? null : (
        <section>
          <h3 className="mb-2 text-base font-medium">{ord.byter}</h3>
          <Spellista spel={spel} />
        </section>
      )}
      <div className="flex flex-wrap gap-3 max-sm:flex-col max-sm:items-stretch">
        {iLobbyn ? (
          <Lankknapp href={SCOUTS_LOBBY} slag="primar" storlek="stor">
            {ord.lobbyn}
          </Lankknapp>
        ) : null}
        <Knapp storlek="stor" onClick={onFler}>
          {ord.fler}
        </Knapp>
      </div>
    </div>
  );
}
