import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { saknade } from '../../../miljo.ts';
import { oppenSida } from '../../../sida.ts';
import { valj } from '../../../texter/spelare/nytt-losenord.ts';
import { valjSprak } from '../../../texter/sprak.ts';
import { Ram } from '../ram.tsx';
import { Stangt } from '../stangt.tsx';
import { Formular } from './formular.tsx';
import { Lankslut } from './lankslut.tsx';

export async function generateMetadata(): Promise<Metadata> {
  return { title: valj[valjSprak(await headers())].rubrik.join(' ') };
}

/** Sidan dit länken i mejlet går. Den prövar aldrig länken själv: det gör bara valet, och ett nej säger inte varför. */
export default oppenSida('/logga-in/valj-losenord', ({ sprak, sok }) => {
  if (saknade().length > 0) return <Stangt sprak={sprak} />;
  const { rubrik, ingress } = valj[sprak];
  const nyckel = sok.get('t');
  return (
    <Ram sprak={sprak} rubrik={rubrik} ingress={ingress}>
      {nyckel ? <Formular sprak={sprak} nyckel={nyckel} /> : <Lankslut sprak={sprak} />}
    </Ram>
  );
});
