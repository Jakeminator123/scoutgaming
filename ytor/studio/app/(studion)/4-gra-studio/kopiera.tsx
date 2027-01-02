'use client';

import { Falt, Knapp } from '@scout/visning-utseende';
import { useState } from 'react';
import { graStudio as ord } from '../../../texter/gra-studio.ts';
import { type Scenval, skrivValen } from '../../../valen.ts';
import { kopieraLanken, type Kopieringssvar } from './kopiera.ts';

/** Länken till just den här scenen. Får sidan inte kopiera visas den i ett fält i stället. */
export function Kopiera({ val }: { val: Scenval }) {
  const [svar, setSvar] = useState<Kopieringssvar | null>(null);
  const kopiera = async () => setSvar(await kopieraLanken(new URL(skrivValen(val), window.location.href).href, navigator));
  // Ett svar om en tidigare scen gäller inte längre.
  const gallande = svar?.lank.endsWith(skrivValen(val)) ? svar : null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="-ml-5 flex flex-wrap items-center gap-x-1 gap-y-2">
        <Knapp slag="tyst" onClick={() => void kopiera()}>
          {ord.kopiera}
        </Knapp>
        <output className={gallande?.falt ? 'text-base text-fel' : 'text-base text-godkant'}>{gallande?.besked}</output>
      </div>
      {gallande?.falt ? <Falt etikett={ord.kopieraSjalv} readOnly value={gallande.falt} onFocus={(handelse) => handelse.target.select()} /> : null}
      <p className="text-sm text-svag">{ord.loggaInForst}</p>
    </div>
  );
}
