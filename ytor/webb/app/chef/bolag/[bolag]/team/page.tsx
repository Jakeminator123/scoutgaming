import { type Bolag, hittaBolag } from '@scout/grund-bolag';
import { Kort, Lankknapp, Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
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
    return (
      <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/bolag')}>
        <Sida
          rubrik={team.rubrik}
          ingress={aktivt ? team.ingress(bolag.namn) : team.avstangt(bolag.namn)}
          atgarder={<Lankknapp href={`/chef/bolag/${bolag.slug}`}>{team.tillbaka}</Lankknapp>}
        >
          {teamet === null ? (
            <Kort>{team.olast}</Kort>
          ) : (
            <Teamvy
              rader={teamrader(teamet.team, aktor.kontoId, teamet.adresser)}
              vag={`/api/chef/bolag/${bolag.slug}/team`}
              farBjudaIn={aktivt}
              forvald={forvaldRoll(teamet.team)}
              sedd={teamet.sedd}
              mejlPa={mejl() !== null}
            />
          )}
        </Sida>
      </Skal>
    );
  },
  (tx, _aktor, { delar }) => hittaBolag(tx, { slug: delar.bolag ?? '' }),
);
