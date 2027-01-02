'use client';

import { Knapp, Lankknapp } from '@scout/visning-utseende';
import { Beskedsida } from '../../delar/beskedsida.tsx';
import { fel } from '../../texter/chef/bolag.ts';

/** Visar aldrig felets egen text: den kan komma från servern. Länkarna är hela sidladdningar, så att inget av det som gick fel är kvar. */
export default function Chefsfel({ retry }: { retry: () => void }) {
  return (
    <Beskedsida sprak="sv" rubrik={fel.rubrik} ingress={fel.ingress} larm hel>
      <Knapp slag="primar" storlek="stor" onClick={retry}>
        {fel.igen}
      </Knapp>
      <Lankknapp href="/" storlek="stor">
        {fel.hem}
      </Lankknapp>
    </Beskedsida>
  );
}
