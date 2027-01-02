import type { Metadata } from 'next';
import { lasVem } from '../../delar/spelare.ts';
import { Spelarsida } from '../../delar/spelarsida.tsx';
import { skyddadSida } from '../../sida.ts';
import { profil } from '../../texter/spelare/profil.ts';
import { Formular } from './formular.tsx';
import { lasSpelaruppgifter, type Spelaruppgifter } from './spelaruppgifter.ts';

/** Fliken har samma språk som sidan. */
export async function generateMetadata(): Promise<Metadata> {
  return { title: profil[(await lasVem()).sprak].rubrik };
}

export default skyddadSida<'/profil', Spelaruppgifter>('/profil', ({ data }) => {
  const { namn, sprak } = data.spelare;
  const ord = profil[sprak];
  return (
    <Spelarsida har="/profil" vy="portratt" rubrik={ord.rubrik} ingress={ord.ingress} uppgifter={data}>
      <Formular visningsnamn={namn} sprak={sprak} />
    </Spelarsida>
  );
}, lasSpelaruppgifter);
