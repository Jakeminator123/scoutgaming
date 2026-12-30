'use client';

import { Falt, Knapp, Segment } from '@scout/visning-utseende';
import { PilNer } from '@scout/visning-utseende/ikoner';
import { useId } from 'react';
import { studio } from '../../../texter/visning/studio.ts';
import { Bockruta } from './bockruta.tsx';
import type { Direktiv } from './hogerruta.ts';

const { karta } = studio;
const { direktiv: ord } = karta;
const STAMNINGAR = ['lugn', 'glad', 'spand'] as const;
const OFTA = ['sallan', 'ibland', 'ofta'] as const;

/** Ett fält med flera rader. Utseendet har bara fält med en rad. */
export function Textfalt({ etikett, text, onByt, exempel }: { etikett: string; text: string; onByt: (text: string) => void; exempel?: string }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-base font-medium">
        {etikett}
      </label>
      <textarea
        id={id}
        rows={3}
        value={text}
        placeholder={exempel}
        onChange={(handelse) => onByt(handelse.target.value)}
        className="w-full min-w-0 resize-y rounded-md border border-faltkant bg-dampad px-3 py-2 text-lg text-skrift transition-[border-color] duration-150 hover:border-svag focus:border-accent sm:text-md"
      />
    </div>
  );
}

/** Direktivet: vad dealern ska göra i rutan. Tre val syns direkt, resten ligger under Fler val. */
export function Direktivet({
  direktiv,
  onByt,
  onSpara,
  onAvbryt,
}: {
  direktiv: Direktiv;
  onByt: (direktiv: Direktiv) => void;
  onSpara: (direktiv: Direktiv) => void;
  onAvbryt: () => void;
}) {
  const andra = (andring: Partial<Direktiv>) => onByt({ ...direktiv, ...andring });
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(handelse) => {
        handelse.preventDefault();
        onSpara(direktiv);
      }}
    >
      <Textfalt etikett={ord.text} text={direktiv.text} exempel={ord.exempel} onByt={(text) => andra({ text })} />
      <fieldset className="min-w-0">
        <legend className="mb-2 text-base font-medium">{ord.stamning}</legend>
        {/* Ett tryck till på den valda tar bort den: en stämning är inget krav. */}
        <div className="grid grid-cols-3 gap-1.5">
          {STAMNINGAR.map((stamning) => {
            const vald = direktiv.stamning === stamning;
            return (
              <Knapp key={stamning} aria-pressed={vald} className="px-2" onClick={() => andra({ stamning: vald ? null : stamning })}>
                {ord.stamningar[stamning]}
              </Knapp>
            );
          })}
        </div>
      </fieldset>
      <Segment etikett={ord.ofta} val={OFTA.map((varde) => ({ varde, namn: ord.oftaVal[varde] }))} valt={direktiv.ofta} onByt={(ofta) => andra({ ofta })} />
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-md font-medium text-svag hover:text-skrift [&::-webkit-details-marker]:hidden">
          <PilNer aria-hidden className="size-4 transition-transform duration-150 group-open:rotate-180" />
          {ord.flerVal}
        </summary>
        <div className="mt-2 flex flex-col gap-3">
          <Bockruta namn={ord.lugn} rad={ord.lugnRad} vald={direktiv.lugn} onByt={(lugn) => andra({ lugn })} />
          <Bockruta namn={ord.styras} rad={ord.styrasRad} vald={direktiv.styras} onByt={(styras) => andra({ styras })} />
          <Falt etikett={ord.slutord} hjalp={ord.slutordRad} value={direktiv.slutord} onChange={(handelse) => andra({ slutord: handelse.target.value })} />
        </div>
      </details>
      <div className="flex gap-2">
        <Knapp type="submit" slag="primar" className="flex-1">
          {karta.knappar.spara}
        </Knapp>
        <Knapp slag="tyst" onClick={onAvbryt}>
          {karta.knappar.avbryt}
        </Knapp>
      </div>
    </form>
  );
}
