import type { Metadata } from 'next';
import { Arbetssida } from '../../../../delar/arbetssida.tsx';
import { menyFor } from '../../../../delar/meny.ts';
import { Skal } from '../../../../delar/skal.tsx';
import { publikAdress } from '../../../../miljo.ts';
import { skyddadSida } from '../../../../sida.ts';
import { saknas } from '../../../../texter/chef/bolag.ts';
import { nyttBolag } from '../../../../texter/chef/nytt-bolag.ts';
import { NyttBolag } from './nytt-bolag.tsx';

export const metadata: Metadata = { title: nyttBolag.rubrik };

export default skyddadSida('/chef/bolag/nytt', ({ aktor }) => (
  <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/bolag')}>
    <Arbetssida vy="hem" tillbaka={{ href: '/chef/bolag', namn: saknas.tillbaka }} rubrik={nyttBolag.rubrik} ingress={nyttBolag.ingress}>
      <NyttBolag bas={publikAdress()} />
    </Arbetssida>
  </Skal>
));
