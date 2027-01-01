import { Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Scenbild } from '../../../delar/scenbild.tsx';
import { Skal } from '../../../delar/skal.tsx';
import { Stegnav } from '../../../delar/stegnav.tsx';
import { lasFiler } from '../../../filer.ts';
import { lasBildlager } from '../../../lagg-ut/bildlager.ts';
import { skyddadSida } from '../../../sida.ts';
import { studio } from '../../../texter/studio.ts';
import { byggUtbud } from '../../../utbud.ts';
import { LaggUt } from './lagg-ut.tsx';

const text = studio.steg['5-lagg-ut'];

export const metadata: Metadata = { title: text.namn };

/** Scenen visas med dockan, så filmdealrarna behövs inte här. Om lagret får webbläsaren bara veta att det finns. */
export default skyddadSida('/5-lagg-ut', ({ aktor }) => {
  const { bord, rum, docka } = lasFiler();
  return (
    <Skal aktor={aktor} aktuellt={5}>
      <Sida rubrik={text.namn} ingress={text.ingress} className="gap-8 py-6 sm:py-10">
        <LaggUt
          utbud={byggUtbud(rum)}
          filer={{ bord, docka }}
          bildGarAttSpara={lasBildlager() !== null}
          exempel={
            <figure className="min-w-0">
              <div className="overflow-hidden rounded-xl border border-linje [&>svg]:block [&>svg]:h-auto [&>svg]:w-full">
                <Scenbild namn={studio.bilder.scen} />
              </div>
              <figcaption className="mt-2 text-sm text-svag">{studio.bildtext}</figcaption>
            </figure>
          }
        />
        <Stegnav id="5-lagg-ut" />
      </Sida>
    </Skal>
  );
});
