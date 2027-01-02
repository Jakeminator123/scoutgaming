import { knappklass } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Beskedsida } from '../../../../../../../delar/beskedsida.tsx';
import { kortlekenSaknas as ord } from '../../../../../../../texter/chef/bolag.ts';

export const metadata: Metadata = { title: ord.rubrik };

/** Ett okänt bolag, ett spel som hör till ett annat och en okänd kortlek ser likadana ut. */
export default function KortlekenSaknas() {
  return (
    <Beskedsida sprak="sv" rubrik={ord.rubrik} ingress={ord.ingress} nekar>
      <Link href="/chef/bolag" transitionTypes={['bakat']} className={knappklass({ slag: 'primar', storlek: 'stor' })}>
        {ord.tillbaka}
      </Link>
    </Beskedsida>
  );
}
