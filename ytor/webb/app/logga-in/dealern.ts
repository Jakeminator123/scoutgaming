// Dealern bakom formuläret: blicken, och ja och nej med huvudet. Det är bara för ögat: inget här behövs för att logga in, och inget
// väntar på det. Utan rum, och för den som har bett om mindre rörelse, händer ingenting.
import type { Salong } from '@scout/visning-salong';
import { varden } from '@scout/visning-uppslag';
import { useEffect } from 'react';
import { blicken, type Synfalt } from './blicken.ts';

/** Så länge ser dealern på den som får svaret, också när fokus är tillbaka i lösenordet. */
const SVARET = 1300;
let svararTill = 0;

export function gest(slag: 'nicka' | 'skaka'): void {
  const salong = varden.salong();
  if (!salong || varden.stilla()) return;
  svararTill = performance.now() + SVARET;
  void salong.dealer.gest(slag);
}

const hemligt = (): boolean => performance.now() > svararTill && (document.activeElement?.matches('input[type="password"]') ?? false);

/** Huvudet följer musen, eller platsen där man senast tryckte. Räknas före varje bild, för kameran rör sig också. */
export function useBlicken(): void {
  useEffect(() => {
    let pekare: Synfalt['pekare'] = null;
    let rummet: Salong | null = null;
    const slut = new AbortController();
    const val = { signal: slut.signal, passive: true };
    const har = ({ clientX, clientY }: PointerEvent): void => {
      pekare = { x: clientX, y: clientY };
    };
    addEventListener('pointerdown', har, val);
    // Ett finger som rör sig rullar sidan.
    addEventListener('pointermove', (h) => h.pointerType !== 'touch' && har(h), val);
    document.documentElement.addEventListener('pointerleave', () => (pekare = null), val);
    const sluta = varden.varjeBild((_, salong) => {
      rummet = salong;
      const { huvud } = salong.dealer;
      const skarm = { bredd: innerWidth, hojd: innerHeight };
      salong.dealer.se(varden.stilla() ? null : blicken({ huvud, ansikte: salong.plats(huvud), pekare, skarm, hemligt: hemligt() }));
    });
    return () => {
      slut.abort();
      sluta();
      rummet?.dealer.se(null);
    };
  }, []);
}
