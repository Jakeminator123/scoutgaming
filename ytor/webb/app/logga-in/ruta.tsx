'use client';

import { type ReactNode, useEffect, useRef } from 'react';
import { gest } from './dealern.ts';
import './ruta.css';

/** Åt sidan och tillbaka, i 0,4 sekunder. Bara läget ändras, så fälten behåller fokus och det som står i dem. */
const SKAKNING = { translate: ['0', '-0.5rem', '0.4rem', '-0.25rem', '0.15rem', '0'] };

/**
 * Det som man fyller i, inom sökarens fyra hörn. En linje sveper över det när sidan kommer, som när ett ansikte läses av. Varje nytt `nej`
 * skakar rutan en gång, och dealern på huvudet. `ja` ger en nick.
 */
export function Ruta({ nej, ja = false, children }: { nej?: object | null; ja?: boolean; children: ReactNode }) {
  const ruta = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!nej) return;
    gest('skaka');
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) ruta.current?.animate(SKAKNING, { duration: 400, easing: 'ease-out' });
  }, [nej]);
  useEffect(() => {
    if (ja) gest('nicka');
  }, [ja]);
  return (
    <div ref={ruta} className="ruta sokarhorn p-5 sm:p-7 liggande:p-5">
      {children}
    </div>
  );
}
