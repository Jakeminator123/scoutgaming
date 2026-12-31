import type { Personkort } from '@scout/innehall-personer/format';
import { lasPersoner } from '@scout/innehall-personer/lagring';
import { Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Skal } from '../../../delar/skal.tsx';
import { Stegnav } from '../../../delar/stegnav.tsx';
import { skyddadSida } from '../../../sida.ts';
import { studio } from '../../../texter/studio.ts';
import { NyDealer } from './ny-dealer.tsx';
import { Personer } from './personer.tsx';

const text = studio.steg['1-input'];

export const metadata: Metadata = { title: text.namn };

export default skyddadSida<readonly Personkort[]>(
  '/1-input',
  ({ aktor, data }) => (
    <Skal aktor={aktor} aktuellt={1}>
      <Sida rubrik={text.namn} ingress={text.ingress} className="py-6 sm:py-10">
        <Personer personer={data} />
        <NyDealer personer={data} />
        <Stegnav id="1-input" />
      </Sida>
    </Skal>
  ),
  (tx) => lasPersoner(tx, new Date()),
);
