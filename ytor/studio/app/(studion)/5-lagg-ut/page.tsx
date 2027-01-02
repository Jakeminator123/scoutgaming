import type { Metadata } from 'next';
import { Arbetssida, Exempel } from '../../../delar/arbetssida.tsx';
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
      <Arbetssida steg={5} rubrik={text.namn} ingress={text.ingress}>
        <LaggUt
          utbud={byggUtbud(rum)}
          filer={{ bord, docka }}
          bildGarAttSpara={lasBildlager() !== null}
          exempel={<Exempel bildtext={studio.bildtext}><Scenbild namn={studio.bilder.scen} /></Exempel>}
        />
        <Stegnav id="5-lagg-ut" />
      </Arbetssida>
    </Skal>
  );
});
