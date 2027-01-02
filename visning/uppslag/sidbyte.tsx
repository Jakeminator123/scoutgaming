// Sidans innehåll glider när man går till en annan sida, medan rummet och huvudet står kvar. Länken säger åt vilket håll med
// transitionTypes: 'framat' mot bordet och 'bakat' därifrån. Klasserna står i visning/utseende/stil.css.
//
// Ska ligga ytterst i sidan, bredvid huvudet. Inuti ett annat element glider sidan ut men aldrig in, för då är det elementet som är nytt.
import { type ReactNode, ViewTransition } from 'react';

const BYTET = { framat: 'framat', bakat: 'bakat', default: 'none' };

/** Med en ny `key` glider innehållet också när bara en del av sidan byts, till exempel från ett steg till nästa. */
export function Sidbyte({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter={BYTET} exit={BYTET} default="none">
      {children}
    </ViewTransition>
  );
}
