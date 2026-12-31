import { Lankknapp, Sektion, Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { lasKalla } from '../../../../delar/las.ts';
import { lobbylank } from '../../../../delar/lobbylank.ts';
import { Lobbyrad } from '../../../../delar/lobbyrad.tsx';
import { menyFor } from '../../../../delar/meny.ts';
import { lasVal } from '../../../../delar/rapport.ts';
import { Skal } from '../../../../delar/skal.tsx';
import { skyddadSida } from '../../../../sida.ts';
import { bolaget } from '../../../../texter/chef/bolag.ts';
import { installningar } from '../../../../texter/chef/kontroll.ts';
import { lasBolaget, lasBolagetsRapport, lasScener } from '../bolaget.ts';
import { Knapplas } from './knapplas.tsx';
import { LaggTill } from './lagg-till.tsx';
import { Resultat } from './resultat.tsx';
import { Scener } from './scener.tsx';
import { Spel } from './spel.tsx';

export const metadata: Metadata = { title: bolaget.titel };

export default skyddadSida<'/chef/bolag/[bolag]', Awaited<ReturnType<typeof lasBolaget>>>(
  '/chef/bolag/[bolag]',
  async ({ aktor, sok, data }) => {
    if (data === null) notFound();
    const { bolag, spelen } = data;
    const [rapport, scenerna] = await Promise.all([
      lasKalla('Bolagets rapport', (tx) => lasBolagetsRapport(tx, aktor, bolag, { val: lasVal(sok), nu: new Date() })),
      lasKalla('Bolagets scener', (tx) => lasScener(tx, aktor, bolag.id)),
    ]);
    const aktivt = bolag.lage === 'active';
    return (
      <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/bolag')}>
        <Sida
          rubrik={bolag.namn}
          ingress={aktivt ? undefined : bolaget.avstangt}
          atgarder={
            <>
              <Lankknapp href={`/chef/bolag/${bolag.slug}/team`}>{bolaget.team}</Lankknapp>
              <Lankknapp href={`/chef/bolag/${bolag.slug}/installningar`}>{installningar.titel}</Lankknapp>
            </>
          }
        >
          <Knapplas>
            {aktivt ? (
              <Sektion rubrik={bolaget.lobbyn}>
                <Lobbyrad adress={lobbylank(bolag)} />
              </Sektion>
            ) : null}
            <Spel bolag={bolag} spelen={spelen} />
            <Resultat rapport={rapport} slug={bolag.slug} />
            <Scener scenerna={scenerna} bolag={aktivt ? bolag.slug : null} />
            {aktivt ? <LaggTill aktor={aktor} bolag={bolag} /> : null}
          </Knapplas>
        </Sida>
      </Skal>
    );
  },
  (tx, aktor, { delar }) => lasBolaget(tx, aktor, delar.bolag ?? ''),
);
