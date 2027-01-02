import { type Bolag, hittaBolag } from '@scout/grund-bolag';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Listbesked } from '../../../../../delar/arbetsrad.tsx';
import { Arbetsuppslag, SIST, Tillbaka } from '../../../../../delar/arbetssida.tsx';
import { lasTeamet } from '../../../../../delar/inbjudan.ts';
import { lasKalla } from '../../../../../delar/las.ts';
import { menyFor } from '../../../../../delar/meny.ts';
import { Skal } from '../../../../../delar/skal.tsx';
import { forvaldRoll, teamrader } from '../../../../../delar/team.ts';
import { Teamvy } from '../../../../../delar/teamvy.tsx';
import { mejl } from '../../../../../miljo.ts';
import { skyddadSida } from '../../../../../sida.ts';
import { team } from '../../../../../texter/team.ts';

export const metadata: Metadata = { title: team.titel };

export default skyddadSida<'/chef/bolag/[bolag]/team', Bolag | null>(
  '/chef/bolag/[bolag]/team',
  async ({ aktor, data: bolag }) => {
    if (bolag === null || bolag.lage === 'removed') notFound();
    const teamet = await lasKalla('Bolagets team', (tx) => lasTeamet(tx, aktor, bolag.id, true));
    const aktivt = bolag.lage === 'active';
    const ingress = aktivt ? team.ingress(bolag.namn) : team.avstangt(bolag.namn);
    const ovan = <Tillbaka href={`/chef/bolag/${bolag.slug}`} namn={team.tillbaka} />;
    return (
      <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/bolag')}>
        <main className="flex flex-1 flex-col">
          {teamet === null ? (
            <Arbetsuppslag vy="plats" ovan={ovan} rubrik={team.rubrik} ingress={ingress} className={SIST}>
              <Listbesked rubrik={team.olast} />
            </Arbetsuppslag>
          ) : (
            <Teamvy
              ingress={ingress}
              ovan={ovan}
              rader={teamrader(teamet.team, aktor.kontoId)}
              vag={`/api/chef/bolag/${bolag.slug}/team`}
              farBjudaIn={aktivt}
              forvald={forvaldRoll(teamet.team)}
              sedd={teamet.sedd}
              mejlPa={mejl() !== null}
            />
          )}
        </main>
      </Skal>
    );
  },
  (tx, _aktor, { delar }) => hittaBolag(tx, { slug: delar.bolag ?? '' }),
);
