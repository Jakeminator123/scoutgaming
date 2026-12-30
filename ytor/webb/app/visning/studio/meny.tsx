'use client';

import { Lankknapp, Stegrad } from '@scout/visning-utseende';
import { PilHoger } from '@scout/visning-utseende/ikoner';
import { useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { studio } from '../../../texter/visning/studio.ts';
import { type Scenval, scenUrAdress } from '../scen.ts';
import { avdelningar, type Stegid, stegadress } from './steg.ts';

/** Bilden till vänster och valen till höger. På telefon ligger bilden överst. */
export const TVA_SPALTER = 'grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-10';

/** Scenen bor i adressen, så att menyn, steg 4 och steg 5 alltid visar samma. */
export const useScen = (): Scenval => scenUrAdress(new URLSearchParams(useSearchParams()));

export function Stegmeny({ aktuellt }: { aktuellt: number }) {
  const scen = useScen();
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-4 sm:px-6 sm:pt-6">
      <Stegrad
        namn={studio.meny}
        aktuellt={aktuellt}
        avdelningar={avdelningar.map(({ id, steg }) => ({
          namn: studio.avdelningar[id].namn,
          steg: steg.map((ett) => ({ nr: ett.nr, namn: studio.steg[ett.id].namn, href: stegadress(ett.id, scen) })),
        }))}
      />
    </div>
  );
}

/** Den fyllda knappen till nästa steg. */
export function Vidare({ till, children }: { till: Stegid; children: ReactNode }) {
  const scen = useScen();
  return (
    <Lankknapp href={stegadress(till, scen)} slag="primar" storlek="stor" ikonEfter={<PilHoger aria-hidden />} className="w-full sm:w-auto">
      {children}
    </Lankknapp>
  );
}
