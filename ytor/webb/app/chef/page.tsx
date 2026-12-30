import { Sida, Sidhuvud, Tomt } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { skyddadSida } from '../../sida.ts';
import { oversikt } from '../../texter/chef/oversikt.ts';

export const metadata: Metadata = { title: oversikt.rubrik };

export default skyddadSida('/chef', () => (
  <>
    <Sidhuvud hem="/" />
    <Sida rubrik={oversikt.rubrik}>
      <Tomt rubrik={oversikt.kommer}>{oversikt.rad}</Tomt>
    </Sida>
  </>
));
