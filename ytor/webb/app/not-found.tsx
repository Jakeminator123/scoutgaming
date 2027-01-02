import { knappklass } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { Beskedsida } from '../delar/beskedsida.tsx';
import { saknad } from '../texter/spelare/saknad.ts';
import { valjSprak } from '../texter/sprak.ts';

export async function generateMetadata(): Promise<Metadata> {
  return { title: saknad[valjSprak(await headers())].rubrik };
}

export default async function Saknad() {
  const sprak = valjSprak(await headers());
  const { rubrik, ingress, hem } = saknad[sprak];
  return (
    <Beskedsida sprak={sprak} rubrik={rubrik} ingress={ingress} nekar>
      <Link href="/" transitionTypes={['bakat']} className={knappklass({ slag: 'primar', storlek: 'stor' })}>
        {hem}
      </Link>
    </Beskedsida>
  );
}
