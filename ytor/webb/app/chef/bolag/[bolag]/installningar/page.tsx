import { type Bolag, hittaBolag } from '@scout/grund-bolag';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Arbetsrad, Radlista } from '../../../../../delar/arbetsrad.tsx';
import { Arbetsuppslag, SIST, Tillbaka } from '../../../../../delar/arbetssida.tsx';
import { lasKalla } from '../../../../../delar/las.ts';
import { menyFor } from '../../../../../delar/meny.ts';
import { Skal } from '../../../../../delar/skal.tsx';
import { skyddadSida } from '../../../../../sida.ts';
import { journal } from '../../../../../texter/chef/journal.ts';
import { installningar as ord } from '../../../../../texter/chef/kontroll.ts';
import { TaBort } from '../../../ta-bort.tsx';
import { bolagsknappar } from '../../atgarder.ts';
import { Journal } from '../../journal.tsx';
import { JOURNALENS_PLATS, lasFore, lasHandelser } from '../../journalen.ts';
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
        <main className="flex flex-1 flex-col">
          <Arbetsuppslag
            vy="portratt"
            ovan={<Tillbaka href={vag} namn={bolag.namn} />}
            rubrik={ord.titel}
            ingress={bolag.lage === 'active' ? ord.oppet : ord.avstangt}
          >
            <Knapplas>
              <Namnbyte slug={bolag.slug} namn={bolag.namn} revision={bolag.revision} />
              <Bolagsknappar bolag={bolag} />
            </Knapplas>
          </Arbetsuppslag>
          <Arbetsuppslag niva={2} id={JOURNALENS_PLATS} vy="trekort" rubrik={journal.rubrik} ingress={journal.rad} className={SIST}>
            <Journal las={las} vag={`${vag}/installningar`} />
          </Arbetsuppslag>
        </main>
      </Skal>
    );
  },
  (tx, _aktor, { delar }) => hittaBolag(tx, { slug: delar.bolag ?? '' }),
);

/** En rad per knapp. Scouts eget bolag har ingen. */
function Bolagsknappar({ bolag }: { bolag: Bolag }) {
  const knappar = bolagsknappar(bolag);
  if (knappar.length === 0) return <p className="text-md text-skrift/75">{ord.scouts}</p>;
  return (
    <Radlista namn={ord.rubrik}>
      {knappar.map((knapp) =>
        knapp === 'ta-bort' ? (
          <Arbetsrad key={knapp} liten namn={ord.taBort.rubrik} fakta={ord.taBort.rad} knapp={<TaBort bolag={bolag.slug} namn={bolag.namn} />} />
        ) : (
          <Arbetsrad
            key={knapp}
            liten
            namn={ord[knapp].rubrik}
            fakta={ord[knapp].rad}
            knapp={
              <Lageknapp
                bolag={bolag.slug}
                revision={bolag.revision}
                lage={knapp === 'oppna' ? 'active' : 'suspended'}
                fraga={ord[knapp].fraga}
              />
            }
          />
        ))}
    </Radlista>
  );
}
