'use client';

import { Kort } from '@scout/visning-utseende';
import { Filmottagning } from '../../../delar/filmottagning.tsx';
import { egenDocka as ord } from '../../../texter/uppladdning.ts';

/** Uppladdningen av en färdig docka. Inget händer med filen efteråt: dealern skapas i en senare leverans, och då kommer också personerna. */
export function EgenDocka() {
  return (
    <Kort className="max-w-2xl">
      <Filmottagning slag="dockor" rubrik={ord.rubrik} personer={[]} onKlar={() => {}} />
      <p className="mt-5 border-t border-linje pt-4 text-base text-pretty text-svag">{ord.rad}</p>
    </Kort>
  );
}
