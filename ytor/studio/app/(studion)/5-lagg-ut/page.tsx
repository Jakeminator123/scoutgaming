import type { Metadata } from 'next';
import { Scenbild } from '../../../delar/scenbild.tsx';
import { Stegsida } from '../../../delar/stegsida.tsx';
import { skyddadSida } from '../../../sida.ts';
import { studio } from '../../../texter/studio.ts';

export const metadata: Metadata = { title: studio.steg['5-lagg-ut'].namn };

export default skyddadSida('/5-lagg-ut', ({ aktor }) => <Stegsida id="5-lagg-ut" aktor={aktor} bild={<Scenbild namn={studio.bilder.scen} />} />);
