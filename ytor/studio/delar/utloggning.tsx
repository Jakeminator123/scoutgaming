'use client';

import { Knapp } from '@scout/visning-utseende';
import { useEffect, useState } from 'react';
import { studio } from '../texter/studio.ts';
import { skapaUtloggning, type Utloggningslage } from './utloggning.ts';

const BESKED =
  'absolute top-full right-0 z-10 mt-3 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-fel/50 bg-upphojd p-4 text-base text-pretty text-fel';

/** Logga ut, som ett ord i menyn. stor är för en sida med bara ett besked, där knappen står i innehållet och inte i sidhuvudet. */
export function Utloggning({ stor = false }: { stor?: boolean }) {
  const [lage, setLage] = useState<Utloggningslage>('redo');
  // En hel sidladdning, så att inget av det inloggade ligger kvar i minnet.
  const [loggaUt] = useState(() => skapaUtloggning({ visa: setLage, gaTill: (adress) => location.assign(adress) }));

  // Bakåtknappen kan visa sidan som den var före utloggningen. Då läses den om, och servern avgör.
  useEffect(() => {
    const visad = (handelse: PageTransitionEvent) => {
      if (handelse.persisted) location.reload();
    };
    window.addEventListener('pageshow', visad);
    return () => window.removeEventListener('pageshow', visad);
  }, []);

  return (
    <div className="relative">
      <Knapp
        slag={stor ? 'sekundar' : 'tyst'}
        storlek={stor ? 'stor' : 'mellan'}
        laddar={lage === 'arbetar'}
        onClick={() => void loggaUt()}
        className={stor ? undefined : 'px-3.5 text-skrift/80 max-lg:w-full max-lg:justify-start'}
      >
        {studio.loggaUt}
      </Knapp>
      {lage === 'fel' ? (
        // I sidhuvudet ligger beskedet ovanpå sidan, så att inget flyttar sig.
        <p role="alert" className={stor ? 'mt-3 max-w-64 text-base text-pretty text-fel' : BESKED}>
          {studio.gickInte}
        </p>
      ) : null}
    </div>
  );
}
