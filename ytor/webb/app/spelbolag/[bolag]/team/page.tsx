import { Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { medBolag } from '../../../../delar/med-bolag.ts';
import { Teamvy } from '../../../../delar/teamvy.tsx';
import { mejl } from '../../../../miljo.ts';
import { skyddadSida } from '../../../../sida.ts';
import { team } from '../../../../texter/team.ts';
import { Bolagsskal } from '../../bolagsskal.tsx';
import { lasTeamsidan, type Teamsidan } from './teamet.ts';

export const metadata: Metadata = { title: team.rubrik };

export default skyddadSida<'/spelbolag/[bolag]/team', Teamsidan>(
  '/spelbolag/[bolag]/team',
  ({ data: { bolag, harFlera, rader, farBjudaIn, sedd } }) => (
    <Bolagsskal bolag={bolag} harFlera={harFlera} vag="/spelbolag/[bolag]/team">
      <Sida rubrik={team.rubrik} ingress={team.egen}>
        <Teamvy
          rader={rader}
          vag={`/api/spelbolag/${bolag.slug}/team`}
          farBjudaIn={farBjudaIn}
          forvald={null}
          sedd={sedd}
          mejlPa={mejl() !== null}
        />
      </Sida>
    </Bolagsskal>
  ),
  medBolag('team.lasa', lasTeamsidan),
);
