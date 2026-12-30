import type { Metadata } from 'next';
import { Scenbild } from '../../../delar/scenbild.tsx';
import { Stegsida } from '../../../delar/stegsida.tsx';
import { skyddadSida } from '../../../sida.ts';
import { studio } from '../../../texter/studio.ts';

export const metadata: Metadata = { title: studio.steg['4-gra-studio'].namn };

export default skyddadSida('/4-gra-studio', ({ aktor }) => <Stegsida id="4-gra-studio" aktor={aktor} bild={<Scenbild namn={studio.bilder.scen} />} />);
