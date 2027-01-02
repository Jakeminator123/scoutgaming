'use client';

import { Bekrafta, Knapp } from '@scout/visning-utseende';
import { useState } from 'react';
import { type Andringslage, skapaAndring } from '../../../../delar/andring.ts';
import { RADORD } from '../../../../delar/arbetsrad.tsx';
import { felmening } from '../../../../delar/felmening.ts';
import { lasJa } from '../../../../delar/utloggning.ts';
import { oklart } from '../../../../texter/chef/bolag.ts';
import { bolagsandringsfel, type Fragord, spelfel } from '../../../../texter/chef/kontroll.ts';
import { lasOm, useKnapplas } from './knapplas.tsx';

type Val = {
  /** Bolagets adress. */
  bolag: string;
  /** Spelet som ändras, med namnet till skärmläsaren. Utan det ändras bolaget. */
  spel?: { id: string; namn: string };
  /** Så som sidan läste den. Har någon ändrat sedan dess säger servern nej. */
  revision: number;
  /** Läget efteråt. */
  lage: 'live' | 'paused' | 'active' | 'suspended';
  fraga: Fragord;
};

const REDO: Andringslage = { laddar: false, last: false, fel: null };
const mening = { spel: felmening(spelfel), bolag: felmening(bolagsandringsfel) };

/** Pausar eller öppnar ett spel, och stänger eller öppnar bolaget, efter en fråga. Sedan läses sidan om, så att den visar det som är sparat. */
export function Lageknapp({ bolag, spel, revision, lage: till, fraga }: Val) {
  const { levande, last, lasAlla } = useKnapplas();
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

  const fel = last ? oklart.besked : lage.fel ? mening[spel ? 'spel' : 'bolag'](lage.fel) : undefined;
  const gor = () => {
    // Ett nej betyder att sidan är gammal, så samma tryck en gång till hade fått samma svar.
    if (fel) return lasOm();
    const vag = `/api/chef/bolag/${bolag}${spel ? '/spel' : ''}/lage` as const;
    void andring.gor(vag, { ...(spel && { spel: spel.id }), revision, lage: till });
  };

  return (
    <>
      <Knapp
        slag="tyst"
        className={RADORD}
        aria-label={spel && `${fraga.knapp} ${spel.namn}`}
        disabled={!levande}
        onClick={() => {
          setLage(REDO);
          setOppen(true);
        }}
      >
        {fraga.knapp}
      </Knapp>
      <Bekrafta
        oppen={oppen}
        rubrik={fraga.rubrik}
        foljder={fraga.foljder}
        // Samma knapp blir Läs in igen, så att den som använder tangentbord är kvar på den.
        knapp={fel ? oklart.knapp : fraga.knapp}
        // Knappen laddar tills den nya sidan är framme.
        arbetar={lage.laddar || klart}
        fel={fel}
        onJa={gor}
        onAvbryt={() => setOppen(false)}
      />
    </>
  );
}
