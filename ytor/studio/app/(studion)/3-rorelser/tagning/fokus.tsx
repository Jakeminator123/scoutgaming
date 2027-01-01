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

/** Det som ska sägas på sidan som kommer, när det som raden handlade om är borta. */
let sagt: string | null = null;
export const lamnaBesked = (text: string): void => {
  sagt = text;
};

/** Visar beskedet och tar fokus. Ge den en key som byts när sidan visar något annat, så försvinner det gamla. Utan besked syns inget. */
export function Besked() {
  const rad = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (sagt !== null && rad.current) {
      rad.current.textContent = sagt;
      rad.current.focus();
    }
    sagt = null;
  }, []);
  return <p ref={rad} tabIndex={-1} className="text-md font-medium empty:hidden" />;
}
