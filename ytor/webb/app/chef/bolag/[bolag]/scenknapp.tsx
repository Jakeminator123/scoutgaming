'use client';

import { Bekrafta, Knapp } from '@scout/visning-utseende';
import { useState } from 'react';
import { type Andringslage, skapaAndring } from '../../../../delar/andring.ts';
import { felmening } from '../../../../delar/felmening.ts';
import { lasJa } from '../../../../delar/utloggning.ts';
import { oklart, scenfel } from '../../../../texter/chef/bolag.ts';
import { lasOm, useKnapplas } from './knapplas.tsx';

type Val = {
  /** Bolagets adress. */
  bolag: string;
  scen: { id: string; namn: string };
  /** Läget efteråt: sant lägger till scenen, falskt tar bort den. */
  far: boolean;
  knapp: string;
  /** Utan fråga händer det med ett tryck. */
  fraga?: { rubrik: string; foljder: readonly string[] };
};

const REDO: Andringslage = { laddar: false, last: false, fel: null };
const mening = felmening(scenfel);

/** Ändrar en scen i bolagets lista och läser sedan om sidan, så att den alltid visar det som servern har sparat. */
export function Scenknapp({ bolag, scen, far, knapp, fraga }: Val) {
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
  // Utan fråga står beskedet i raden, och då bara vid knappen som fick det oklara svaret.
  const fel = (fraga ? last : lage.last) ? oklart.besked : lage.fel ? mening(lage.fel) : undefined;
  // Efter ett oklart svar blir samma knapp Läs in igen, så att den som använder tangentbord är kvar på den.
  const ord = last ? oklart.knapp : knapp;
  const gor = last ? lasOm : () => void andring.gor(`/api/chef/bolag/${bolag}/scener`, { scen: scen.id, far });
  const namn = `${knapp} ${scen.namn}`;

  if (!fraga) {
    return (
      <>
        {fel ? <p role="alert" className="max-w-64 text-base text-pretty text-fel">{fel}</p> : null}
        <Knapp aria-label={last ? undefined : namn} laddar={arbetar} onClick={gor}>
          {ord}
        </Knapp>
      </>
    );
  }
  return (
    <>
      <Knapp
        aria-label={namn}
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
