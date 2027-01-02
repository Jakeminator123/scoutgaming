'use client';

import { Knapp, Lankknapp } from '@scout/visning-utseende';
import { useSyncExternalStore } from 'react';
import { Beskedsida } from '../delar/beskedsida.tsx';
import { fel } from '../texter/spelare/fel.ts';

// Språket står redan på sidan, satt av layouten och delar/sidsprak.tsx.
const lyssna = () => () => {};
const lasSprak = () => (document.documentElement.lang === 'en' ? 'en' : 'sv');

/** Visar aldrig felets egen text: den kan komma från servern. Länkarna är hela sidladdningar, så att inget av det som gick fel är kvar. */
export default function Felsida({ retry }: { retry: () => void }) {
  const sprak = useSyncExternalStore(lyssna, lasSprak, () => 'sv' as const);
  const { rubrik, ingress, igen, hem } = fel[sprak];
  return (
    <Beskedsida sprak={sprak} rubrik={rubrik} ingress={ingress} larm hel>
      <Knapp slag="primar" storlek="stor" onClick={retry}>
        {igen}
      </Knapp>
      <Lankknapp href="/" storlek="stor">
        {hem}
      </Lankknapp>
    </Beskedsida>
  );
}
