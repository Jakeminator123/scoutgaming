import { type Bolag, hittaBolag } from '@scout/grund-bolag';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { lasSpelbordet, type Spelbordet, valdSko } from '../../../../../../../delar/kortleken.ts';
import { Kortleksvy } from '../../../../../../../delar/kortleksvy.tsx';
import { menyFor } from '../../../../../../../delar/meny.ts';
import { Skal } from '../../../../../../../delar/skal.tsx';
import { hamtaKortlekar } from '../../../../../../../delar/spelservern.ts';
import { skyddadSida } from '../../../../../../../sida.ts';
import { kortleken } from '../../../../../../../texter/kortleken.ts';
import { kortlekensSida } from '../../../../bolaget.ts';

export const metadata: Metadata = { title: kortleken.rubrik };

type Kortlekssidan = Spelbordet & { bolag: Bolag };

/** null för ett okänt och ett borttaget bolag, och för ett spel som inte är bolagets. Ett avstängt bolag går att läsa. */
export default skyddadSida<'/chef/bolag/[bolag]/spel/[spel]/kortleken', Kortlekssidan | null>(
  '/chef/bolag/[bolag]/spel/[spel]/kortleken',
  async ({ aktor, sok, data }) => {
    if (data === null) notFound();
    const { bolag, spel, bordId } = data;
    // Här och inte i läsningen: där är databasens transaktion öppen medan spelservern svarar.
    const svar = bordId === null ? null : await hamtaKortlekar({ yta: 'scout', huvuden: await headers(), bordId, skoId: valdSko(sok) });
    if (svar?.slag === 'saknas') notFound();
    return (
      <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/bolag')}>
        <Kortleksvy
          spel={spel} bordId={bordId} yta="scout" svar={svar}
          vag={kortlekensSida(bolag.slug, spel.adress)} tillbaka={`/chef/bolag/${bolag.slug}`}
        />
      </Skal>
    );
  },
  async (tx, aktor, { delar }) => {
    const bolag = await hittaBolag(tx, { slug: delar.bolag ?? '' });
    if (!bolag || bolag.lage === 'removed') return null;
    const bordet = await lasSpelbordet(tx, aktor, bolag.id, delar.spel ?? '');
    return bordet && { ...bordet, bolag };
  },
);
