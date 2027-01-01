import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { saknade } from '../../../miljo.ts';
import { oppenSida } from '../../../sida.ts';
import { glomt } from '../../../texter/spelare/nytt-losenord.ts';
import { valjSprak } from '../../../texter/sprak.ts';
import { Ram } from '../ram.tsx';
import { Stangt } from '../stangt.tsx';
import { Formular } from './formular.tsx';

export async function generateMetadata(): Promise<Metadata> {
  return { title: glomt[valjSprak(await headers())].rubrik.join(' ') };
}

/** Här ber man om en länk till ett nytt lösenord, för spelbolag och Scout. Den frågar aldrig vem som är inne. */
export default oppenSida('/logga-in/glomt', ({ sprak, sok }) => {
  if (saknade().length > 0) return <Stangt sprak={sprak} />;
  const { rubrik, ingress } = glomt[sprak];
  return (
    <Ram sprak={sprak} rubrik={rubrik} ingress={ingress}>
      <Formular sprak={sprak} till={sok.get('till')} />
    </Ram>
  );
});
