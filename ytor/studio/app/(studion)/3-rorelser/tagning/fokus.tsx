'use client';

import { type ReactNode, useEffect, useRef } from 'react';

/** Sant när sidan strax byter innehåll för att något blev klart. Då försvinner det som hade fokus. */
let byter = false;
/** Ropas just innan sidan läses om, så att rubriken på det nya får fokus och läses upp. */
export const flyttaFokus = (): void => {
  byter = true;
};

/** Rubriken över det som kommer fram. Den tar bara fokus efter flyttaFokus(), aldrig när sidan öppnas. */
export function Rubrik({ children }: { children: ReactNode }) {
  const rubrik = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (byter) rubrik.current?.focus();
    byter = false;
  }, []);
  return (
    <h2 ref={rubrik} tabIndex={-1} className="text-xl">
      {children}
    </h2>
  );
}
