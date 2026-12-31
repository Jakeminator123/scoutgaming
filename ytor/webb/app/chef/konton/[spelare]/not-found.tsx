import { Lankknapp } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Beskedsida } from '../../../../delar/beskedsida.tsx';
import { saknas, spelaren } from '../../../../texter/chef/konton.ts';

export const metadata: Metadata = { title: saknas.titel };

/** Ett okänt id, ett felskrivet och ett som hör till personalen ser likadana ut. */
export default function SpelarenSaknas() {
  return (
    <Beskedsida sprak="sv" rubrik={saknas.rubrik} ingress={saknas.ingress}>
      <Lankknapp href="/chef/konton" slag="primar" storlek="stor" rund>
        {spelaren.tillbaka}
      </Lankknapp>
    </Beskedsida>
  );
}
