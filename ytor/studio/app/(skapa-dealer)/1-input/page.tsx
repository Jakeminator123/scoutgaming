import { Bilder, Film, Skanna } from '@scout/visning-utseende/ikoner';
import type { Metadata } from 'next';
import { Stegsida } from '../../../delar/stegsida.tsx';
import { skyddadSida } from '../../../sida.ts';
import { studio } from '../../../texter/studio.ts';

export const metadata: Metadata = { title: studio.steg['1-input'].namn };

const IKONER = [<Skanna key="skanna" aria-hidden />, <Film key="film" aria-hidden />, <Bilder key="bilder" aria-hidden />];

export default skyddadSida('/1-input', ({ aktor }) => <Stegsida id="1-input" aktor={aktor} ikoner={IKONER} />);
