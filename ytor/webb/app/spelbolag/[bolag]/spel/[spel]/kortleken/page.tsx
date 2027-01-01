import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { valdSko } from '../../../../../../delar/kortleken.ts';
import { Kortleksvy } from '../../../../../../delar/kortleksvy.tsx';
import { medBolag } from '../../../../../../delar/med-bolag.ts';
import { hamtaKortlekar } from '../../../../../../delar/spelservern.ts';
import { skyddadSida } from '../../../../../../sida.ts';
import { kortleken } from '../../../../../../texter/kortleken.ts';
import { Bolagsskal } from '../../../../bolagsskal.tsx';
import { bolagetsAdress, kortlekensSida } from '../../../../bolagsval.ts';
import { lasKortlekssidan } from './kortlekssidan.ts';

export const metadata: Metadata = { title: kortleken.rubrik };

export default skyddadSida<'/spelbolag/[bolag]/spel/[spel]/kortleken', Awaited<ReturnType<typeof lasKortlekssidan>>>(
  '/spelbolag/[bolag]/spel/[spel]/kortleken',
  async ({ sok, data }) => {
    if (data === null) notFound();
    const { bolag, harFlera, spel, bordId } = data;
    // Här och inte i läsningen: där är databasens transaktion öppen medan spelservern svarar.
    const svar = bordId === null ? null : await hamtaKortlekar({ yta: 'operator', huvuden: await headers(), bordId, skoId: valdSko(sok) });
    if (svar?.slag === 'saknas') notFound();
    return (
      <Bolagsskal bolag={bolag} harFlera={harFlera} vag="/spelbolag/[bolag]">
        <Kortleksvy
          spel={spel} bordId={bordId} yta="operator" svar={svar}
          vag={kortlekensSida(bolag.slug, spel.adress)} tillbaka={bolagetsAdress(bolag.slug)}
        />
      </Bolagsskal>
    );
  },
  medBolag('skobevis.lasa', lasKortlekssidan),
);
