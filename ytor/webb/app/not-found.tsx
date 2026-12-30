import { Lankknapp } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Beskedsida } from '../delar/beskedsida.tsx';
import { saknad } from '../texter/spelare/saknad.ts';
import { valjSprak } from '../texter/sprak.ts';

export async function generateMetadata(): Promise<Metadata> {
  return { title: saknad[valjSprak(await headers())].rubrik.join(' ') };
}

export default async function Saknad() {
  const sprak = valjSprak(await headers());
  const { rubrik, ingress, hem } = saknad[sprak];
  return (
    <Beskedsida sprak={sprak} rubrik={rubrik} ingress={ingress}>
      <Lankknapp href="/" slag="primar" storlek="stor" rund>
        {hem}
      </Lankknapp>
    </Beskedsida>
  );
}
