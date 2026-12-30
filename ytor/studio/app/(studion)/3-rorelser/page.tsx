import type { Metadata } from 'next';
import { Kartbild } from '../../../delar/kartbild.tsx';
import { Stegsida } from '../../../delar/stegsida.tsx';
import { skyddadSida } from '../../../sida.ts';
import { studio } from '../../../texter/studio.ts';

export const metadata: Metadata = { title: studio.steg['3-rorelser'].namn };

export default skyddadSida('/3-rorelser', ({ aktor }) => <Stegsida id="3-rorelser" aktor={aktor} bild={<Kartbild namn={studio.bilder.karta} />} />);
