'use client';

import { Knapp } from '@scout/visning-utseende';
import type { ReactNode } from 'react';
import type { Sprak } from '../../texter/sprak.ts';

type Val = {
  sprak: Sprak;
  /** Ordet på knappen. */
  knapp: string;
  levande: boolean;
  laddar: boolean;
  /** Nejet från servern. id pekar på meningen, så att fältet som får fokus kan läsa upp den. lank står under den. */
  fel: { id: string; text: string | null; lank?: ReactNode };
  utanSkript: string;
};

/**
 * Slutet på varje formulär: raden där ett nej visas, och knappen. Raden finns också när den är tom, så att inget flyttar sig när felet kommer.
 * På en telefon ligger knappen kvar längst ned medan man rullar, så att man ser var den är.
 */
export function Skickarad({ sprak, knapp, levande, laddar, fel, utanSkript }: Val) {
  return (
    <div className="skickarad">
      <div className="flex min-h-11 items-center">
        {fel.text === null ? null : (
          <div role="alert" className="py-1.5 text-base text-pretty text-fel">
            <p id={fel.id}>{fel.text}</p>
            {fel.lank}
          </div>
        )}
      </div>
      <Knapp type="submit" slag="primar" storlek="stor" disabled={!levande} laddar={laddar} sprak={sprak} className="w-full">
        {knapp}
      </Knapp>
      <noscript>
        <p className="mt-4 text-base text-svag">{utanSkript}</p>
      </noscript>
    </div>
  );
}
