'use client';

import { Knapp } from '@scout/visning-utseende';
import { PilNer } from '@scout/visning-utseende/ikoner';
import { type ReactNode, useId, useState } from 'react';

/** En knapp som visar mer under sig. `oppen` är läget när sidan öppnas. */
export function Utfallt({ namn, oppen = false, children }: { namn: string; oppen?: boolean; children: ReactNode }) {
  const [visas, setVisas] = useState(oppen);
  const id = useId();
  return (
    <div className="min-w-0">
      <Knapp aria-expanded={visas} aria-controls={id} onClick={() => setVisas(!visas)} ikonEfter={<PilNer aria-hidden className={visas ? 'rotate-180' : undefined} />}>
        {namn}
      </Knapp>
      <div id={id} hidden={!visas}>
        <div className="flex min-w-0 flex-col gap-6 pt-5">{children}</div>
      </div>
    </div>
  );
}
