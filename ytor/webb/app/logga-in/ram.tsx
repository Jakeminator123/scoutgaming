'use client';

import { VYER, type Vy } from '@scout/visning-salong/vyer';
import { ENSKARM, Uppslag } from '@scout/visning-uppslag';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { ReactNode } from 'react';
import { Markesram } from '../../delar/markesram.tsx';
import type { Sprak } from '../../texter/sprak.ts';
import { useBlicken } from './dealern.ts';

type Val = {
  sprak: Sprak;
  rubrik: string;
  ingress: string;
  /** Vägen tillbaka, över rubriken. */
  ovan?: ReactNode;
  /** Sidans länkar är hela sidladdningar: adressen bär en hemlig kod. */
  hel?: boolean;
  /** Formuläret i sin ruta, och det som står under. */
  children: ReactNode;
};

/** Platsen `ansikte`, men med ansiktet mitt i sökaren. */
const ANSIKTET: Vy = { ...VYER.ansikte, mot: [0, 0.5, -1.6] };
const ansiktet = (): Vy => ANSIKTET;

const PLATS =
  // Uppifrån, inte mitt på: då flyttar sig inte fälten när ett fel visas under dem.
  'justify-start pt-[max(6.5rem,18svh)] ' +
  // På en telefon på tvären står fälten bredvid varandra, och knappen syns utan att man rullar.
  'liggande:pt-17 liggande:[--text:min(58vw,30rem)]';

/** Uppslaget runt varje formulär under /logga-in: rubriken och fälten till vänster, och dealerns ansikte i sökaren till höger. */
export function Ram({ sprak, rubrik, ingress, ovan, hel, children }: Val) {
  useBlicken();
  return (
    <Markesram sprak={sprak} hel={hel}>
      <Uppslag {...ENSKARM} className={klassnamn(ENSKARM.className, PLATS)} vy={ansiktet} sokare="kvar" lag rubrik={rubrik} ingress={ingress} ovan={ovan}>
        {children}
      </Uppslag>
    </Markesram>
  );
}
