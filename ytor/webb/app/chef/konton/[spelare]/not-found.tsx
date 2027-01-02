import { knappklass } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Beskedsida } from '../../../../delar/beskedsida.tsx';
import { saknas, spelaren } from '../../../../texter/chef/konton.ts';

export const metadata: Metadata = { title: saknas.rubrik };

/** Ett okänt id, ett felskrivet och ett som hör till personalen ser likadana ut. */
export default function SpelarenSaknas() {
  return (
    <Beskedsida sprak="sv" rubrik={saknas.rubrik} ingress={saknas.ingress} nekar>
      <Link href="/chef/konton" transitionTypes={['bakat']} className={knappklass({ slag: 'primar', storlek: 'stor' })}>
        {spelaren.tillbaka}
      </Link>
    </Beskedsida>
  );
}
