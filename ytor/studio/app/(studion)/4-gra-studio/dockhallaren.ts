'use client';

import type { Uppspelare } from '@scout/visning-scen3d';
import { useEffect, useRef, useState } from 'react';
import type { Dockscen, Spellage } from '../3-rorelser/dockscen.ts';
import type { Vald } from '../3-rorelser/grannar.ts';
import { skapaDockan } from './dockan.ts';

/** `varv` räknar följderna som har spelats klart. `spela` är null när det inte går att spela: utan scen, utan dockans filer eller under Film. */
export type Dockhallare = { readonly lage: Spellage; readonly varv: number; readonly spela: ((folj: readonly Vald[]) => void) | null };

const TOM: Spellage = { slag: 'tom' };

/** En docka för hela steg 4. Hon skapas vid det första trycket, och tas bort med scenen, när Film väljs och när sidan lämnas. */
export function useDockan(uppspelare: Uppspelare | null, dockfiler: string | null, vald: boolean): Dockhallare {
  const dockan = useRef<Dockscen | null>(null);
  const [{ lage, varv }, setVisat] = useState({ lage: TOM, varv: 0 });

  useEffect(
    () => () => {
      dockan.current?.stang();
      dockan.current = null;
      setVisat((fore) => ({ ...fore, lage: TOM }));
    },
    [uppspelare, dockfiler, vald],
  );

  if (!uppspelare || dockfiler === null || !vald) return { lage, varv, spela: null };
  return {
    lage,
    varv,
    spela(folj) {
      // Läget och varvet skrivs ihop, så att den som läser sidan aldrig ser det ena utan det andra.
      dockan.current ??= skapaDockan(uppspelare, dockfiler, (nytt) => setVisat((fore) => ({ lage: nytt, varv: fore.varv + (nytt.slag === 'klar' ? 1 : 0) })));
      void dockan.current.spela(folj);
    },
  };
}
