'use client';

import { PilNer } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type ReactNode, useId, useState } from 'react';

type Radens = {
  namn: string;
  /** Det som gäller nu, i radens andra ände. Det syns också när raden är stängd. */
  valt?: ReactNode;
  /** Raden är en rubrik på sidan. */
  rubrik?: boolean;
  children: ReactNode;
};

/** En rad med en tunn linje under, som öppnas och visar det som hör till den. Hela raden går att trycka på. Det inuti finns kvar när den är stängd. */
export function Vikrad({ namn, valt, rubrik = false, oppen, onByt, children }: Radens & { oppen: boolean; onByt: () => void }) {
  const id = useId();
  const Namn = rubrik ? 'h2' : 'p';
  return (
    <div className="min-w-0 border-b border-linje">
      <div className="group relative flex min-h-16 items-center gap-4 py-2">
        <Namn className="min-w-0 font-rubrik text-xl font-medium">
          <button
            type="button"
            aria-expanded={oppen}
            aria-controls={id}
            aria-describedby={valt ? `${id}-valt` : undefined}
            onClick={onByt}
            className="-ml-px min-h-11 max-w-full cursor-pointer wrap-break-word rounded-sm border border-transparent text-left after:absolute after:inset-0"
          >
            {namn}
          </button>
        </Namn>
        <span id={`${id}-valt`} className="min-w-0 flex-1 truncate text-right text-md text-svag">
          {valt}
        </span>
        <PilNer
          aria-hidden
          className={klassnamn('size-5 shrink-0 text-svag transition-[rotate,color] duration-300 ease-mjuk group-hover:text-skrift', oppen && 'rotate-180')}
        />
      </div>
      <div id={id} hidden={!oppen}>
        <div className="flex min-w-0 animate-upp-in flex-col gap-6 pt-1 pb-7">{children}</div>
      </div>
    </div>
  );
}

/** Samma rad, som själv minns om den är öppen. `oppen` är läget när sidan öppnas. */
export function Utfallt({ oppen = false, ...resten }: Radens & { oppen?: boolean }) {
  const [visas, setVisas] = useState(oppen);
  return <Vikrad {...resten} oppen={visas} onByt={() => setVisas(!visas)} />;
}
