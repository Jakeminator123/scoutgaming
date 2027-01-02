import { Lankknapp } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Beskedsida } from '../../../../delar/beskedsida.tsx';
import { bordet } from '../../../../texter/spelare/bordet.ts';
import { VAGHUVUD, valjSprak } from '../../../../texter/sprak.ts';
import { lobbynUr } from '../../../lobby/lobbyval.ts';

export async function generateMetadata(): Promise<Metadata> {
  return { title: bordet[valjSprak(await headers())].saknas.rubrik };
}

/** Samma sida för ett okänt, ett pausat och ett borttaget spelbord, och för en adress med fel form. */
export default async function BordetSaknas() {
  const huvuden = await headers();
  const sprak = valjSprak(huvuden);
  const { saknas, lobby } = bordet[sprak];
  return (
    <Beskedsida sprak={sprak} rubrik={saknas.rubrik} ingress={saknas.ingress} nekar>
      {/* En hel sidladdning: lobbyn har egna säkerhetsregler för sina bilder. */}
      <Lankknapp href={lobbynUr(huvuden.get(VAGHUVUD) ?? '')} slag="primar" storlek="stor">
        {lobby}
      </Lankknapp>
    </Beskedsida>
  );
}
