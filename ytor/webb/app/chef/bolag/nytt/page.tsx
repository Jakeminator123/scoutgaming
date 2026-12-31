import { Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { menyFor } from '../../../../delar/meny.ts';
import { Skal } from '../../../../delar/skal.tsx';
import { publikAdress } from '../../../../miljo.ts';
import { skyddadSida } from '../../../../sida.ts';
import { nyttBolag } from '../../../../texter/chef/nytt-bolag.ts';
import { NyttBolag } from './nytt-bolag.tsx';

export const metadata: Metadata = { title: nyttBolag.rubrik };

export default skyddadSida('/chef/bolag/nytt', ({ aktor }) => (
  <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/bolag')}>
    <Sida rubrik={nyttBolag.rubrik} ingress={nyttBolag.ingress} className="gap-8">
      <NyttBolag bas={publikAdress()} />
    </Sida>
  </Skal>
));
