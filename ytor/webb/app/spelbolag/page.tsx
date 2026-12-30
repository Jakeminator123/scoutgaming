import { Sida, Sidhuvud, Tomt } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { skyddadSida } from '../../sida.ts';
import { start } from '../../texter/spelbolag/start.ts';

export const metadata: Metadata = { title: start.rubrik };

export default skyddadSida('/spelbolag', () => (
  <>
    <Sidhuvud hem="/" />
    <Sida rubrik={start.rubrik}>
      <Tomt rubrik={start.kommer}>{start.rad}</Tomt>
    </Sida>
  </>
));
