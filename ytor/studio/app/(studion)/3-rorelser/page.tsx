import { Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Skal } from '../../../delar/skal.tsx';
import { Stegnav } from '../../../delar/stegnav.tsx';
import { skyddadSida } from '../../../sida.ts';
import { studio } from '../../../texter/studio.ts';
import { Kartan } from './kartan.tsx';
import { kartunderlag } from './underlag.ts';

const text = studio.steg['3-rorelser'];

export const metadata: Metadata = { title: text.namn };

export default skyddadSida('/3-rorelser', ({ aktor }) => (
  <Skal aktor={aktor} aktuellt={3}>
    <Sida rubrik={text.namn} ingress={text.ingress} className="gap-8 py-6 sm:py-10">
      <Kartan {...kartunderlag()} />
      <p className="text-base text-svag">{text.byggs}</p>
      <Stegnav id="3-rorelser" />
    </Sida>
  </Skal>
));
