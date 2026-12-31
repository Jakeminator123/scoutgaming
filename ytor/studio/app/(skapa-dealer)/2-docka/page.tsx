import type { Metadata } from 'next';
import { Dockbild } from '../../../delar/dockbild.tsx';
import { Stegsida } from '../../../delar/stegsida.tsx';
import { lagret } from '../../../lager.ts';
import { skyddadSida } from '../../../sida.ts';
import { studio } from '../../../texter/studio.ts';
import { EgenDocka } from './egen-docka.tsx';

export const metadata: Metadata = { title: studio.steg['2-docka'].namn };

export default skyddadSida('/2-docka', ({ aktor }) => (
  <Stegsida id="2-docka" aktor={aktor} bild={<Dockbild namn={studio.bilder.docka} />}>
    {/* Utan fillager går inget att ladda upp, och då visas ingen ruta. */}
    {lagret() === null ? null : <EgenDocka />}
  </Stegsida>
));
