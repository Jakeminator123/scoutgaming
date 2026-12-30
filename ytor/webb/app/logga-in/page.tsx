import { Lankknapp } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Beskedsida } from '../../delar/beskedsida.tsx';
import { oppenSida } from '../../sida.ts';
import { loggaIn } from '../../texter/spelare/logga-in.ts';
import { valjSprak } from '../../texter/sprak.ts';

export async function generateMetadata(): Promise<Metadata> {
  return { title: loggaIn[valjSprak(await headers())].rubrik.join(' ') };
}

// Formuläret kommer hit. Till dess säger sidan bara att det är på väg.
export default oppenSida('/logga-in', ({ sprak }) => {
  const { rubrik, ingress, hem } = loggaIn[sprak];
  return (
    <Beskedsida sprak={sprak} rubrik={rubrik} ingress={ingress} langtOrd>
      <Lankknapp href="/" slag="primar" storlek="stor" rund>
        {hem}
      </Lankknapp>
    </Beskedsida>
  );
});
