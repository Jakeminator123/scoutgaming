import { scoutHarRatt } from '@scout/grund-konton/regler';
import { Kort, Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { lasKalla } from '../../../../delar/las.ts';
import { menyFor } from '../../../../delar/meny.ts';
import { Skal } from '../../../../delar/skal.tsx';
import { mejl } from '../../../../miljo.ts';
import { skyddadSida } from '../../../../sida.ts';
import { meny } from '../../../../texter/chef/meny.ts';
import { personal } from '../../../../texter/chef/personal.ts';
import { Kontoflikar } from '../flikar.tsx';
import { Personal } from './personal.tsx';
import { lasPersonalen } from './personalen.ts';

export const metadata: Metadata = { title: personal.titel };

export default skyddadSida('/chef/konton/personal', async ({ aktor }) => {
  const personer = await lasKalla('Personalen', (tx) => lasPersonalen(tx, aktor));
  return (
    <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/konton')}>
      <Sida rubrik={meny.konton} ingress={personal.ingress}>
        <Kontoflikar vald="personal" />
        {personer === null ? (
          <Kort>{personal.olast}</Kort>
        ) : (
          <Personal personer={personer} farBjudaIn={scoutHarRatt(aktor.roll, aktor.vy, 'konto.bjud_in')} mejlPa={mejl() !== null} />
        )}
      </Sida>
    </Skal>
  );
});
