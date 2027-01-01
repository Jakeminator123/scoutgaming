import type { AktorFor } from '@scout/grund-konton';
import { vyerFor } from '@scout/grund-konton/regler';
import { Lankknapp, Sidhuvud, Stegrad } from '@scout/visning-utseende';
import type { ReactNode } from 'react';
import { studioadress } from '../steg.ts';
import { studio } from '../texter/studio.ts';
import { type Menylage, menyFor } from './meny.ts';
import { Utloggning } from './utloggning.tsx';

type Val = {
  aktor: AktorFor<'scout'>;
  /** Stegets nummer, eller 'scener' och 'dealrar' på bibliotekets sidor. Utan det är det studions första sida: inget är markerat, och inga steg visas. */
  aktuellt?: Menylage;
  children: ReactNode;
};

/** Sidhuvudet på varje sida i studion, med menyn, och under den stegen i avdelningen där man är. På telefon står namnet och vägen till chefen på en egen rad. */
export function Skal({ aktor, aktuellt, children }: Val) {
  // Den som inte har vyn hade fått ett nej på chefens sidor.
  const tillChefen = vyerFor(aktor.roll).includes('chef') ? <Lankknapp href="/chef">{studio.tillChefen}</Lankknapp> : null;
  const { rader, steg } = menyFor(aktuellt);
  return (
    <>
      <Sidhuvud
        hem={studioadress('/')}
        meny={rader}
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
      {steg === null ? null : (
        <div className="mx-auto w-full max-w-7xl px-4 pt-4 sm:px-6 sm:pt-6">
          <div className="max-w-xl">
            <Stegrad namn={studio.meny} aktuellt={typeof aktuellt === 'number' ? aktuellt : undefined} avdelningar={[steg]} />
          </div>
        </div>
      )}
      {children}
    </>
  );
}
