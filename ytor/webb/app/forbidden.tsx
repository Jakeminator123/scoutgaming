import { Lankknapp } from '@scout/visning-utseende';
import { headers } from 'next/headers';
import { Beskedsida } from '../delar/beskedsida.tsx';
import { nekad } from '../texter/spelare/fel.ts';
import { valjSprak } from '../texter/sprak.ts';

/** Fliken behåller sidans eget namn: Next läser inget namn härifrån. */
export default async function Nekad() {
  const sprak = valjSprak(await headers());
  const { rubrik, ingress, hem } = nekad[sprak];
  return (
    <Beskedsida sprak={sprak} rubrik={rubrik} ingress={ingress}>
      <Lankknapp href="/" slag="primar" storlek="stor" rund>
        {hem}
      </Lankknapp>
    </Beskedsida>
  );
}
