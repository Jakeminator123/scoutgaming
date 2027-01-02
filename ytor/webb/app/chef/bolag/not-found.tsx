import { knappklass } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Beskedsida } from '../../../delar/beskedsida.tsx';
import { saknas } from '../../../texter/chef/bolag.ts';

export const metadata: Metadata = { title: saknas.rubrik };

/** Ett okänt och ett borttaget bolag ser likadana ut. */
export default function BolagetSaknas() {
  return (
    <Beskedsida sprak="sv" rubrik={saknas.rubrik} ingress={saknas.ingress} nekar>
      <Link href="/chef/bolag" transitionTypes={['bakat']} className={knappklass({ slag: 'primar', storlek: 'stor' })}>
        {saknas.tillbaka}
      </Link>
    </Beskedsida>
  );
}
