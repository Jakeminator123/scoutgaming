'use client';

import { Bekrafta, Knapp } from '@scout/visning-utseende';
import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore, useTransition } from 'react';
import { type Andringslage, skapaAndring } from '../../delar/andring.ts';
import { RADORD } from '../../delar/arbetsrad.tsx';
import { felmening } from '../../delar/felmening.ts';
import { lasJa } from '../../delar/utloggning.ts';
import { publiceringsfel } from '../../texter/fel/publicering.ts';
import { lagesbyte as ord } from '../../texter/spelbolag/start.ts';
import type { Spelknappar } from './[bolag]/spelen.ts';

type Val = {
  /** Rutten för spelets läge. */
  vag: `/api/spelbolag/${string}/lage`;
  namn: string;
  /** Rubriken på kortet, så att en skärmläsare säger vilket spel knappen gäller. */
  beskrivs: string;
  lage: NonNullable<Spelknappar['lage']>;
};

const REDO: Andringslage = { laddar: false, last: false, fel: null };
const mening = felmening({ ...publiceringsfel, ...ord.fel });
/** Efter de här nejen är kortet på skärmen gammalt. */
const GAMMALT: ReadonlySet<string> = new Set(['inaktuell', 'saknas', 'borttaget', 'nekad', 'scout_paus', 'radering_paus', 'opublicerat']);
/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};

/** Pausa frågar först, och Öppna är ett tryck. Efteråt läses listan om, så att kortet visar det som servern har sparat. */
export function Lagesknapp({ vag, namn, beskrivs, lage: { till, revision } }: Val) {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const router = useRouter();
  const [hamtar, hamta] = useTransition();
  const [lage, setLage] = useState(REDO);
  const [fragar, setFragar] = useState(false);
  const lasOm = () => hamta(() => router.refresh());
  const [andring] = useState(() => skapaAndring<true>({
    visa(nytt) {
      setLage(nytt);
      if (!nytt.laddar) setFragar(false);
      if (nytt.fel && GAMMALT.has(nytt.fel.kod)) lasOm();
    },
    klar: lasOm,
    las: lasJa,
  }));

  const pausar = till === 'paused';
  const byt = () => void andring.gor(vag, { revision, lage: till });
  const fel = lage.last ? ord.oklart.besked : lage.fel && mening(lage.fel);
  return (
    <>
      {fel ? <p role="alert" className="order-first basis-full pl-3 text-base text-pretty text-fel">{fel}</p> : null}
      {/* Efter ett oklart svar blir samma knapp Läs in igen, så att den som använder tangentbord är kvar på den. */}
      <Knapp
        slag="tyst"
        className={RADORD}
        disabled={!levande}
        aria-describedby={beskrivs}
        laddar={(lage.laddar && !fragar) || hamtar}
        onClick={lage.last ? () => location.reload() : pausar ? () => setFragar(true) : byt}
      >
        {lage.last ? ord.oklart.knapp : pausar ? ord.pausa.knapp : ord.oppna}
      </Knapp>
      <Bekrafta
        oppen={fragar}
        rubrik={ord.pausa.fraga(namn)}
        foljder={ord.pausa.foljder}
        knapp={ord.pausa.knapp}
        arbetar={lage.laddar}
        onJa={byt}
        onAvbryt={() => setFragar(false)}
      />
    </>
  );
}
