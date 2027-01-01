import { Lankknapp, Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Skal } from '../../../delar/skal.tsx';
import { Stegnav } from '../../../delar/stegnav.tsx';
import { lasFiler, lasSparen } from '../../../filer.ts';
import { skyddadSida } from '../../../sida.ts';
import { studioadress } from '../../../steg.ts';
import { studio } from '../../../texter/studio.ts';
import { tagning } from '../../../texter/tagning.ts';
import { byggUtbud } from '../../../utbud.ts';
import type { Spelunderlag } from './dockscen.ts';
import { Kartan } from './kartan.tsx';
import { kartunderlag } from './underlag.ts';

const text = studio.steg['3-rorelser'];

export const metadata: Metadata = { title: text.namn };

/** Förvalen ur steg 4: det första bordet, den första skon och slasken. Null när bordet eller dockan saknar adress. */
function spelunderlag(): Spelunderlag | null {
  const { bord: bordsfil, docka: dockfiler } = lasFiler();
  const { bord: [bord], skor: [sko], slaskar: [slask] } = byggUtbud(null);
  return bordsfil && dockfiler && bord && sko && slask ? { bordsfil, dockfiler, bord, sko, slask } : null;
}

export default skyddadSida('/3-rorelser', ({ aktor }) => (
  <Skal aktor={aktor} aktuellt={3}>
    <Sida rubrik={text.namn} ingress={text.ingress} className="gap-8 py-6 sm:py-10">
      <Lankknapp href={studioadress('/3-rorelser/tagning')} className="self-start">{tagning.rubrik}</Lankknapp>
      <Kartan {...kartunderlag()} spelas={spelunderlag()} medSpar={lasSparen()} />
      <p className="text-base text-svag">{text.byggs}</p>
      <Stegnav id="3-rorelser" />
    </Sida>
  </Skal>
));
