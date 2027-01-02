'use client';

// Sidans innehåll glider när man går till en annan sida, medan rummet och huvudet står kvar. Länken säger åt vilket håll med
// transitionTypes: 'framat' mot bordet och 'bakat' därifrån. Klasserna står i visning/utseende/stil.css.
//
// Ska ligga ytterst i sidan, bredvid huvudet. Inuti ett annat element glider sidan ut men aldrig in, för då är det elementet som är nytt.
import { type ReactNode, useState, useSyncExternalStore, ViewTransition } from 'react';
import { varden } from './varden.ts';

const BYTET = { framat: 'framat', bakat: 'bakat', default: 'none' };

/**
 * Med en ny `key` glider innehållet också när bara en del av sidan byts, till exempel från ett steg till nästa. En dator utan grafikkort
 * byter sida direkt: medan den bygger rummet hinner den inte rita rörelsen, och efter fyra sekunder avbryter webbläsaren den.
 */
export function Sidbyte({ children }: { children: ReactNode }) {
  // React startar en rörelse så fort en ny ViewTransition läggs in, också med 'none'. Den nya sidan får därför ingen alls. Det avgörs när
  // sidan kommer och ändras aldrig, annars hade innehållet börjat om. Den gamla kan ha en sedan innan datorn var prövad, och är då tyst.
  const [utan] = useState(varden.utanGrafikkort);
  const tyst = useSyncExternalStore(varden.prenumerera, varden.utanGrafikkort, () => false);
  if (utan) return children;
  const byte = tyst ? 'none' : BYTET;
  return (
    <ViewTransition enter={byte} exit={byte} default="none">
      {children}
    </ViewTransition>
  );
}
