'use client';

import { Knapp, Lankknapp, Segment } from '@scout/visning-utseende';
import { useState } from 'react';
import { studio } from '../../../texter/visning/studio.ts';
import { Bockruta } from './bockruta.tsx';
import { type Del, Dockbild } from './dockbild.tsx';
import { TVA_SPALTER, Vidare } from './meny.tsx';

const { docka } = studio;
const DELAR: readonly Del[] = ['ansikte', 'ogon', 'hander'];
const INGET = { ansikte: false, ogon: false, hander: false };

/** Steg 2: tre saker bockas av och dockan godkänns, vare sig den kommer från steg 1 eller är färdig sedan tidigare. */
export function Docka() {
  const [kalla, bytKalla] = useState<'ny' | 'egen'>('ny');
  const [klart, bocka] = useState<Record<Del, boolean>>(INGET);
  const [forsokt, forsok] = useState(false);
  const saknas = DELAR.filter((del) => !klart[del]);
  return (
    <div className={TVA_SPALTER}>
      <Dockbild klart={klart} namn={docka.bild} className="h-auto w-full self-start rounded-xl border border-linje" />
      <div className="flex min-w-0 flex-col gap-6">
        <Segment
          etikett={docka.kalla.etikett}
          val={[
            { varde: 'ny', namn: docka.kalla.ny },
            { varde: 'egen', namn: docka.kalla.egen },
          ]}
          valt={kalla}
          onByt={(ny) => {
            // En annan docka ska granskas från början.
            bytKalla(ny);
            bocka(INGET);
            forsok(false);
          }}
        />
        {kalla === 'egen' ? (
          <div className="flex flex-col gap-3">
            <p className="text-base text-svag">{docka.egenRad}</p>
            <Lankknapp kommer>{docka.lamna}</Lankknapp>
          </div>
        ) : null}
        <fieldset className="min-w-0">
          <legend className="mb-2 text-base font-medium">{docka.kontroll}</legend>
          <div className="flex flex-col gap-2">
            {DELAR.map((del) => (
              <Bockruta key={del} vald={klart[del]} onByt={(ja) => bocka({ ...klart, [del]: ja })} namn={docka.delar[del].namn} rad={docka.delar[del].rad} />
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-3">
          {saknas.length === 0 ? (
            <Vidare till="3-rorelser">{docka.vidare}</Vidare>
          ) : (
            <Knapp slag="primar" storlek="stor" className="w-full sm:w-auto" onClick={() => forsok(true)}>
              {docka.vidare}
            </Knapp>
          )}
          <output className="text-base text-varning">
            {forsokt && saknas.length > 0 ? docka.saknas(new Intl.ListFormat('sv').format(saknas.map((del) => docka.delar[del].namn))) : null}
          </output>
        </div>
      </div>
    </div>
  );
}
