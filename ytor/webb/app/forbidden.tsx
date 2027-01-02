import { knappklass } from '@scout/visning-utseende';
import { headers } from 'next/headers';
import Link from 'next/link';
import { hittaSida } from '../adress.ts';
import { Beskedsida } from '../delar/beskedsida.tsx';
import { Utloggning } from '../delar/utloggning.tsx';
import { nekad } from '../texter/spelare/fel.ts';
import { VAGHUVUD, valjSprak } from '../texter/sprak.ts';

/** Fliken behåller sidans eget namn: Next läser inget namn härifrån. */
export default async function Nekad() {
  const huvuden = await headers();
  const sprak = valjSprak(huvuden);
  const { rubrik, ingress, hem } = nekad[sprak];
  // På en skyddad sida kan kontot vara fel. Utan knappen går det inte att byta: inloggningen skickar tillbaka hit.
  const skydd = hittaSida(huvuden.get(VAGHUVUD) ?? '')?.rad.skydd ?? 'oppen';
  return (
    <Beskedsida sprak={sprak} rubrik={rubrik} ingress={ingress} nekar>
      <Link href="/" transitionTypes={['bakat']} className={knappklass({ slag: 'primar', storlek: 'stor' })}>
        {hem}
      </Link>
      {skydd === 'oppen' ? null : <Utloggning yta={skydd.yta} sprak={sprak} stor />}
    </Beskedsida>
  );
}
