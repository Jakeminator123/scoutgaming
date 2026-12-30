import { Lankknapp } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Beskedsida } from '../../../delar/beskedsida.tsx';
import { saknas } from '../../../texter/chef/bolag.ts';

export const metadata: Metadata = { title: saknas.titel };

/** Ett okänt och ett borttaget bolag ser likadana ut. */
export default function BolagetSaknas() {
  return (
    <Beskedsida sprak="sv" rubrik={saknas.rubrik} ingress={saknas.ingress}>
      <Lankknapp href="/chef/bolag" slag="primar" storlek="stor" rund>
        {saknas.tillbaka}
      </Lankknapp>
    </Beskedsida>
  );
}
