'use client';

import { Bekrafta, Knapp } from '@scout/visning-utseende';
import { useState } from 'react';
import { type Andringslage, skapaAndring } from '../../../../delar/andring.ts';
import { RADORD } from '../../../../delar/arbetsrad.tsx';
import { felmening } from '../../../../delar/felmening.ts';
import { lasJa } from '../../../../delar/utloggning.ts';
import { oklart, scenfel } from '../../../../texter/chef/bolag.ts';
import { lasOm, useKnapplas } from './knapplas.tsx';

type Val = {
  /** Bolagets adress. */
  bolag: string;
  scen: { id: string; namn: string };
  knapp: string;
  fraga: { rubrik: string; foljder: readonly string[] };
};

const REDO: Andringslage = { laddar: false, last: false, fel: null };
const mening = felmening(scenfel);

/** Tar bort en scen ur bolagets lista och läser sedan om sidan, så att den alltid visar det som servern har sparat. */
export function Scenknapp({ bolag, scen, knapp, fraga }: Val) {
  const { last, lasAlla } = useKnapplas();
  const [lage, setLage] = useState(REDO);
  const [klart, setKlart] = useState(false);
  const [oppen, setOppen] = useState(false);
  const [andring] = useState(() => skapaAndring<true>({
    visa: (nu) => {
      setLage(nu);
      if (nu.last) lasAlla();
    },
    klar: () => {
      setKlart(true);
      lasOm();
    },
    las: lasJa,
  }));

  // Knappen laddar tills den nya sidan är framme.
  const arbetar = lage.laddar || klart;
  const fel = last ? oklart.besked : lage.fel ? mening(lage.fel) : undefined;
  // Efter ett oklart svar blir samma knapp Läs in igen, så att den som använder tangentbord är kvar på den.
  const ord = last ? oklart.knapp : knapp;
  const gor = last ? lasOm : () => void andring.gor(`/api/chef/bolag/${bolag}/scener`, { scen: scen.id });

  return (
    <>
      <Knapp
        slag="tyst"
        className={RADORD}
        aria-label={`${knapp} ${scen.namn}`}
        onClick={() => {
          setLage(REDO);
          setOppen(true);
        }}
      >
        {knapp}
      </Knapp>
      <Bekrafta
        oppen={oppen}
        rubrik={fraga.rubrik}
        foljder={fraga.foljder}
        knapp={ord}
        arbetar={arbetar}
        fel={fel}
        onJa={gor}
        onAvbryt={() => setOppen(false)}
      />
    </>
  );
}
