'use client';

import { Falt, Knapp } from '@scout/visning-utseende';
import { useState } from 'react';
import { graStudio as ord } from '../../../texter/gra-studio.ts';
import { type Scenval, skrivValen } from '../../../valen.ts';

type Svar = { lank: string; kopierad: boolean };

/** Länken till just den här scenen. Får sidan inte kopiera visas den i ett fält i stället. */
export function Kopiera({ val }: { val: Scenval }) {
  const [svar, setSvar] = useState<Svar | null>(null);
  const kopiera = async () => {
    const lank = new URL(skrivValen(val), window.location.href).href;
    const kopierad = await navigator.clipboard.writeText(lank).then(() => true, () => false);
    setSvar({ lank, kopierad });
  };
  // Ett svar om en tidigare scen gäller inte längre.
  const gallande = svar?.lank.endsWith(skrivValen(val)) ? svar : null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Knapp onClick={() => void kopiera()}>{ord.kopiera}</Knapp>
        <output className="text-base text-godkant">{gallande?.kopierad ? ord.kopierad : null}</output>
      </div>
      {gallande && !gallande.kopierad ? <Falt etikett={ord.kopieraSjalv} readOnly value={gallande.lank} onFocus={(handelse) => handelse.target.select()} /> : null}
      <p className="text-sm text-svag">{ord.loggaInForst}</p>
    </div>
  );
}
