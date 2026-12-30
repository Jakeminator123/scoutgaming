'use client';

import { Knapp, Lankknapp } from '@scout/visning-utseende';
import { Beskedsida } from '../delar/beskedsida.tsx';
import { Utloggning } from '../delar/utloggning.tsx';
import { studio } from '../texter/studio.ts';

const { rubrik, ingress, igen } = studio.fel;

/** Visar aldrig felets egen text: den kan komma från servern. Logga ut behövs: den som bara har studion skickas tillbaka hit av inloggningen. */
export default function Felsida({ retry }: { retry: () => void }) {
  return (
    <Beskedsida rubrik={rubrik} ingress={ingress} larm>
      <Knapp slag="primar" storlek="stor" rund onClick={retry}>
        {igen}
      </Knapp>
      <Lankknapp href="/" storlek="stor" rund>
        {studio.tillStart}
      </Lankknapp>
      <Utloggning stor />
    </Beskedsida>
  );
}
