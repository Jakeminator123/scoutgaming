'use client';

import { Knapp, Lankknapp } from '@scout/visning-utseende';
import { Beskedsida } from '../../delar/beskedsida.tsx';
import { fel } from '../../texter/chef/bolag.ts';

/** Visar aldrig felets egen text: den kan komma från servern. */
export default function Chefsfel({ retry }: { retry: () => void }) {
  return (
    <Beskedsida sprak="sv" rubrik={fel.rubrik} ingress={fel.ingress} larm>
      <Knapp slag="primar" storlek="stor" rund onClick={retry}>
        {fel.igen}
      </Knapp>
      <Lankknapp href="/" storlek="stor" rund>
        {fel.hem}
      </Lankknapp>
    </Beskedsida>
  );
}
