import type { AktorFor } from '@scout/grund-konton';
import { vyerFor } from '@scout/grund-konton/regler';
import { Lankknapp, Sidhuvud, Stegrad } from '@scout/visning-utseende';
import type { ReactNode } from 'react';
import { avdelningar, studioadress } from '../steg.ts';
import { studio } from '../texter/studio.ts';
import { Utloggning } from './utloggning.tsx';

type Val = {
  aktor: AktorFor<'scout'>;
  /** Stegets nummer. Utan det visas ingen stegmeny: studions första sida är själv en lista över stegen. */
  aktuellt?: number;
  children: ReactNode;
};

/** Sidhuvudet på varje sida i studion, och stegmenyn. På telefon står namnet och vägen till chefen på en egen rad. */
export function Skal({ aktor, aktuellt, children }: Val) {
  // Den som inte har vyn hade fått ett nej på chefens sidor.
  const tillChefen = vyerFor(aktor.roll).includes('chef') ? <Lankknapp href="/chef">{studio.tillChefen}</Lankknapp> : null;
  return (
    <>
      <Sidhuvud
        hem={studioadress('/')}
        hoger={
          <>
            <div className="flex items-center gap-2 max-sm:hidden liggande:hidden">
              <p className="max-w-64 truncate px-1 text-md text-svag">{aktor.namn}</p>
              {tillChefen}
            </div>
            <Utloggning />
          </>
        }
      />
      {/* Med stor text får knappen en egen rad, och bryter sin text på den smalaste telefonen. */}
      <div className="hidden min-h-11 flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-4 max-sm:flex sm:px-6 liggande:flex">
        <p className="max-w-full truncate text-md text-svag">{aktor.namn}</p>
        {tillChefen ? <div className="ml-auto min-w-0">{tillChefen}</div> : null}
      </div>
      {aktuellt === undefined ? null : (
        <div className="mx-auto w-full max-w-7xl px-4 pt-4 sm:px-6 sm:pt-6">
          <Stegrad
            namn={studio.meny}
            aktuellt={aktuellt}
            avdelningar={avdelningar.map(({ id, steg }) => ({
              namn: studio.avdelningar[id].namn,
              steg: steg.map((ett) => ({ nr: ett.nr, namn: studio.steg[ett.id].namn, href: studioadress(`/${ett.id}`) })),
            }))}
          />
        </div>
      )}
      {children}
    </>
  );
}
