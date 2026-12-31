import { type Bolag, hittaBolag } from '@scout/grund-bolag';
import { Kort, Lankknapp, Listrad, Sektion, Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { lasKalla } from '../../../../../delar/las.ts';
import { menyFor } from '../../../../../delar/meny.ts';
import { Skal } from '../../../../../delar/skal.tsx';
import { skyddadSida } from '../../../../../sida.ts';
import { journal } from '../../../../../texter/chef/journal.ts';
import { bolagsnamn, installningar as ord } from '../../../../../texter/chef/kontroll.ts';
import { TaBort } from '../../../ta-bort.tsx';
import { bolagsknappar } from '../../atgarder.ts';
import { Journal } from '../../journal.tsx';
import { lasFore, lasHandelser } from '../../journalen.ts';
import { Knapplas } from '../knapplas.tsx';
import { Lageknapp } from '../lageknapp.tsx';
import { Namnbyte } from '../namnbyte.tsx';

export const metadata: Metadata = { title: ord.titel };

export default skyddadSida<'/chef/bolag/[bolag]/installningar', Bolag | null>(
  '/chef/bolag/[bolag]/installningar',
  async ({ aktor, sok, data: bolag }) => {
    if (bolag === null || bolag.lage === 'removed') notFound();
    const las = await lasKalla('Bolagets journal', (tx) => lasHandelser(tx, aktor, { bolagId: bolag.id, fore: lasFore(sok) }));
    const vag = `/chef/bolag/${bolag.slug}`;
    return (
      <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/bolag')}>
        <Sida rubrik={ord.titel} ingress={bolag.namn} atgarder={<Lankknapp href={vag}>{ord.tillbaka}</Lankknapp>}>
          <Knapplas>
            <Sektion rubrik={bolagsnamn.rubrik} rad={bolagsnamn.rad}>
              <Namnbyte slug={bolag.slug} namn={bolag.namn} revision={bolag.revision} />
            </Sektion>
            <Sektion rubrik={ord.rubrik} rad={bolag.lage === 'active' ? ord.oppet : ord.avstangt}>
              <Bolagsknappar bolag={bolag} />
            </Sektion>
          </Knapplas>
          <Sektion rubrik={journal.rubrik} rad={journal.rad}>
            <Journal las={las} vag={`${vag}/installningar`} />
          </Sektion>
        </Sida>
      </Skal>
    );
  },
  (tx, _aktor, { delar }) => hittaBolag(tx, { slug: delar.bolag ?? '' }),
);

/** En rad per knapp. Scouts eget bolag har ingen. */
function Bolagsknappar({ bolag }: { bolag: Bolag }) {
  const knappar = bolagsknappar(bolag);
  if (knappar.length === 0) return <Kort>{ord.scouts}</Kort>;
  return (
    <ul className="grid gap-3">
      {knappar.map((knapp) =>
        knapp === 'ta-bort' ? (
          <Listrad key={knapp} rubrik={ord.taBort.rubrik} rad={ord.taBort.rad} atgarder={<TaBort bolag={bolag.slug} namn={bolag.namn} />} />
        ) : (
          <Listrad
            key={knapp}
            rubrik={ord[knapp].rubrik}
            rad={ord[knapp].rad}
            atgarder={
              <Lageknapp
                bolag={bolag.slug}
                revision={bolag.revision}
                lage={knapp === 'oppna' ? 'active' : 'suspended'}
                fraga={ord[knapp].fraga}
              />
            }
          />
        ))}
    </ul>
  );
}
