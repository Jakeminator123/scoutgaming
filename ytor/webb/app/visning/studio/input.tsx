'use client';

import { Kort, Lankknapp, Valkort } from '@scout/visning-utseende';
import { Bilder, Film, Skanna } from '@scout/visning-utseende/ikoner';
import { useState } from 'react';
import { studio } from '../../../texter/visning/studio.ts';
import { TVA_SPALTER, Vidare } from './meny.tsx';

const { input } = studio;
const SATT = [
  { id: 'skanna', Ikon: Skanna },
  { id: 'film', Ikon: Film },
  { id: 'bilder', Ikon: Bilder },
] as const;

/** Steg 1: tre sätt att lämna underlag. */
export function Input() {
  const [valt, valj] = useState<(typeof SATT)[number]['id']>('skanna');
  return (
    <>
      <div className={TVA_SPALTER}>
        <fieldset aria-label={input.etikett} className="flex min-w-0 flex-col gap-3">
          {SATT.map(({ id, Ikon }) => (
            <Valkort
              key={id}
              rubrik={input.val[id].namn}
              rad={input.val[id].rad}
              ikon={<Ikon aria-hidden />}
              vald={valt === id}
              onClick={() => valj(id)}
              className="sm:p-5"
            />
          ))}
        </fieldset>
        <Kort className="self-start" aria-live="polite">
          <h2 className="text-xl">{input.sa}</h2>
          <ol className="mt-4 flex flex-col gap-3">
            {input.val[valt].gor.map((rad, nr) => (
              <li key={rad} className="flex gap-3 text-md">
                <span className="font-tal text-accent">{nr + 1}</span>
                {rad}
              </li>
            ))}
          </ol>
          <Lankknapp kommer className="mt-5 w-full">
            {valt === 'skanna' ? input.startaKamera : input.valjFil}
          </Lankknapp>
        </Kort>
      </div>
      <div>
        <Vidare till="2-docka">{input.vidare}</Vidare>
      </div>
    </>
  );
}
