import { Marke, Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { medBolag } from '../../../../../delar/med-bolag.ts';
import { skyddadSida } from '../../../../../sida.ts';
import { andra } from '../../../../../texter/spelbolag/andra.ts';
import { nytt } from '../../../../../texter/spelbolag/nytt.ts';
import { Bolagsskal } from '../../../bolagsskal.tsx';
import { Andringsformular } from '../../../spelval.tsx';
import { lasSpeletssida, type Speletssida } from './spelet.ts';

export const metadata: Metadata = { title: andra.rubrik };

export default skyddadSida<'/spelbolag/[bolag]/spel/[spel]', Speletssida | null>(
  '/spelbolag/[bolag]/spel/[spel]',
  ({ data }) => {
    if (data === null) notFound();
    const { bolag, harFlera, spel, valen, nu } = data;
    return (
      <Bolagsskal bolag={bolag} harFlera={harFlera} vag="/spelbolag/[bolag]">
        <Sida rubrik={andra.rubrik} ingress={andra.ingress[spel.lage]} atgarder={<Marke>{nytt.demo}</Marke>} className="gap-8">
          <Andringsformular bolag={bolag.slug} valuta={bolag.valuta} valen={valen} spel={spel} nu={nu} />
        </Sida>
      </Bolagsskal>
    );
  },
  medBolag('spel.publicera', lasSpeletssida),
);
