'use client';

import type { Scenutkast } from '@scout/innehall-scener/format';
import { useEffect, useRef, useState } from 'react';
import { Utkastbild } from '../../../delar/utkastbild.tsx';
import type { Utbud } from '../../../utbud.ts';
import { garAttVisa, oppnaScenen, type Scenfiler, type Scenlage } from './bild.ts';

type Ytans = { utkast: Scenutkast; utbud: Utbud; filer: Scenfiler; vidLage: (lage: Scenlage | null) => void };

/**
 * Scenen i 3D. Tills allt syns, och när den inte går att visa, ligger den ritade bilden över. Den är bara till för ögat, som
 * Utkastbild. `vidLage` får null när scenen stängs.
 */
export function Scenyta({ utkast, utbud, filer: { bord, docka }, vidLage }: Ytans) {
  const duk = useRef<HTMLCanvasElement>(null);
  const [slag, setSlag] = useState<Scenlage['slag']>('hamtar');
  useEffect(() => {
    const visa = (lage: Scenlage): void => {
      setSlag(lage.slag);
      vidLage(lage);
    };
    let stang = (): void => {};
    if (duk.current && bord !== null && docka !== null && garAttVisa(utkast, utbud)) {
      stang = oppnaScenen(duk.current, { utkast, utbud, filer: { bord, docka } }, visa);
    } else visa({ slag: 'ingen' });
    return () => {
      stang();
      vidLage(null);
    };
  }, [utkast, utbud, bord, docka, vidLage]);
  return (
    <div className="relative">
      <canvas ref={duk} aria-hidden data-scen={slag} className="absolute inset-0 block size-full" />
      <div className={slag === 'klar' ? 'invisible' : undefined}>
        <Utkastbild utkast={utkast} utbud={utbud} />
      </div>
    </div>
  );
}
