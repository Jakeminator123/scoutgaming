import { knappklass } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Arbetsrad, Avvikelse, Radlista } from '../../../delar/arbetsrad.tsx';
import { Arbetssida } from '../../../delar/arbetssida.tsx';
import { dukningen } from '../../../delar/dukning.ts';
import { lasKalla } from '../../../delar/las.ts';
import { menyFor } from '../../../delar/meny.ts';
import { Skal } from '../../../delar/skal.tsx';
import { skyddadSida } from '../../../sida.ts';
import { lista, olast } from '../../../texter/chef/bolag.ts';
import { journal } from '../../../texter/chef/journal.ts';
import { bolagsrader, type Listat, lasBolagslistan, lasResultaten } from './bolagslista.ts';

export const metadata: Metadata = { title: lista.rubrik };

export default skyddadSida<'/chef/bolag', readonly Listat[]>(
  '/chef/bolag',
  async ({ aktor, data }) => {
    const resultaten = await lasKalla('Bolagens resultat', (tx) => lasResultaten(tx, aktor, new Date()));
    const rader = Object.fromEntries(data.map(({ bolag: { slug } }) => [slug, { ...dukningen(slug), bild: null }]));
    return (
      <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/bolag')}>
        <Arbetssida vy="sida" rader={rader} rubrik={lista.rubrik} ingress={lista.ingress}>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/chef/bolag/nytt" prefetch={false} transitionTypes={['framat']} className={knappklass({ slag: 'primar', storlek: 'stor' })}>
              {lista.nytt}
            </Link>
            <Link href="/chef/bolag/journal" prefetch={false} transitionTypes={['framat']} className={knappklass({ slag: 'tyst', storlek: 'stor' })}>
              {journal.rubrik}
            </Link>
          </div>
          <Radlista namn={lista.rubrik}>
            {bolagsrader(data, resultaten).map(({ id, slug, namn, href, avstangt, oppna, resultat }) => (
              <Arbetsrad
                key={id}
                rum={slug}
                namn={namn}
                href={href}
                fakta={`${lista.oppna(oppna)} · ${lista.resultat(resultat === null ? olast : resultat.join(', '))}`}
                lage={avstangt ? <Avvikelse>{lista.lage.avstangt}</Avvikelse> : lista.lage.aktivt}
              />
            ))}
          </Radlista>
        </Arbetssida>
      </Skal>
    );
  },
  (tx, aktor) => lasBolagslistan(tx, aktor),
);
