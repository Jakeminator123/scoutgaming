import { Lankknapp } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Beskedsida } from '../../../../../../../delar/beskedsida.tsx';
import { kortlekenSaknas as ord } from '../../../../../../../texter/chef/bolag.ts';

export const metadata: Metadata = { title: ord.titel };

/** Ett okänt bolag, ett spel som hör till ett annat och en okänd kortlek ser likadana ut. */
export default function KortlekenSaknas() {
  return (
    <Beskedsida sprak="sv" rubrik={ord.rubrik} ingress={ord.ingress}>
      <Lankknapp href="/chef/bolag" slag="primar" storlek="stor" rund>
        {ord.tillbaka}
      </Lankknapp>
    </Beskedsida>
  );
}
