import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { medBolag } from '../../../../../delar/med-bolag.ts';
import { skyddadSida } from '../../../../../sida.ts';
import { andra } from '../../../../../texter/spelbolag/andra.ts';
import { start } from '../../../../../texter/spelbolag/start.ts';
import { Bolagsskal } from '../../../bolagsskal.tsx';
import { bolagetsAdress } from '../../../bolagsval.ts';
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
        <Andringsformular
          ram={{ rubrik: andra.rubrik, ingress: andra.ingress[spel.lage], tillbaka: { href: bolagetsAdress(bolag.slug), namn: start.rubrik } }}
          bolag={bolag.slug}
          valuta={bolag.valuta}
          valen={valen}
          spel={spel}
          nu={nu}
        />
      </Bolagsskal>
    );
  },
  medBolag('spel.publicera', lasSpeletssida),
);
