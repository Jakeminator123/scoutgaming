'use client';

import { Falt } from '@scout/visning-utseende';
import { graStudio as ord } from '../../../texter/gra-studio.ts';
import { fargkod } from '../../../valen.ts';
import type { Andra } from './gra-studio.tsx';
import { Utfallt } from './utfallt.tsx';

/** Det färgfältet visar innan någon har valt. */
const FORSLAG = '#1a7f4b';

/**
 * En egen färg bakom bordet. En egen bild laddas upp genom en rutt som frågar om en verklig person syns. Den hör till en senare
 * leverans, och tills dess säger sidan det.
 */
export function LaggTill({ farg, andra }: { farg: string | null; andra: Andra }) {
  return (
    <Utfallt namn={ord.laggTill}>
      <Falt
        type="color"
        etikett={ord.egenFarg}
        hjalp={ord.egenFargRad}
        value={farg ?? FORSLAG}
        onChange={(handelse) => andra({ bakgrund: fargkod(handelse.target.value) }, true)}
        className="max-w-60"
      />
      <p className="text-base text-svag">{ord.egenBild}</p>
    </Utfallt>
  );
}
