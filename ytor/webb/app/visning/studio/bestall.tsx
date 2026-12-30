'use client';

import { Knapp, Marke } from '@scout/visning-utseende';
import { Bock } from '@scout/visning-utseende/ikoner';
import { useId, useState } from 'react';
import { studio } from '../../../texter/visning/studio.ts';
import { Textfalt } from './direktiv.tsx';
import { bestallvagar, type Kort, type Vag } from './hogerruta.ts';
import { useSkapa } from './minne.tsx';
import { valdDealer } from './skapa.ts';

const { karta } = studio;
const { bestallning: ord } = karta;
const RAD = 'flex min-h-14 items-center gap-3 rounded-lg border px-3 py-2.5';

/** Beställ, och Beställ variant med ett fält till. Bara sätt som ger ett klipp visas, och allt är ifyllt. */
export function Bestall({
  kort,
  variant,
  onBestall,
  onAvbryt,
}: {
  kort: Kort;
  variant: boolean;
  onBestall: (vag: Vag, skilja?: string) => void;
  onAvbryt: () => void;
}) {
  const [skapa] = useSkapa();
  const vagar = bestallvagar(kort);
  const [vald, valj] = useState(vagar[0]);
  const [skilja, bytSkilja] = useState(kort.direktiv.text);
  const [fil, harFil] = useState(false);
  const grupp = useId();
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(handelse) => {
        handelse.preventDefault();
        if (vald) onBestall(vald, variant ? skilja : undefined);
      }}
    >
      {variant ? (
        <Textfalt etikett={ord.skilja} text={skilja} onByt={bytSkilja} />
      ) : (
        <div className="rounded-lg bg-dampad px-3 py-2.5">
          <p className="text-sm text-svag">{ord.ifyllt}</p>
          <p className="mt-0.5 text-md font-medium">
            {valdDealer(skapa).namn} · {kort.namn}
          </p>
          {kort.direktiv.text ? <p className="mt-0.5 text-base text-pretty text-svag">{kort.direktiv.text}</p> : null}
        </div>
      )}
      <fieldset className="min-w-0">
        <legend className="mb-2 text-base font-medium">{ord.hur}</legend>
        <div className="flex flex-col gap-2">
          {vagar.map((vag) => (
            <div key={vag}>
              <label className={`${RAD} cursor-pointer border-faltkant bg-dampad transition-colors duration-150 hover:bg-upphojd has-checked:border-accent has-checked:bg-accent/10`}>
                <input type="radio" name={grupp} checked={vag === vald} onChange={() => valj(vag)} className="size-5 shrink-0 accent-accent" />
                <span className="min-w-0 text-md leading-snug font-medium">
                  {ord.vagar[vag].namn}
                  <span className="block text-sm font-normal text-svag">{ord.vagar[vag].rad}</span>
                </span>
              </label>
              {vag === 'ladda-upp' && vag === vald ? (
                <Knapp aria-pressed={fil} ikon={fil ? <Bock aria-hidden /> : null} className="mt-2 w-full" onClick={() => harFil(!fil)}>
                  {ord.valjFil}
                </Knapp>
              ) : null}
            </div>
          ))}
          <div className={`${RAD} justify-between border-dashed border-linje text-svag`}>
            <span className="min-w-0">
              <span className="block text-md leading-snug font-medium">{ord.kopt.namn}</span>
              <span className="block text-sm">{ord.kopt.rad}</span>
            </span>
            <Marke>{karta.kommer}</Marke>
          </div>
        </div>
      </fieldset>
      <div className="flex gap-2">
        <Knapp type="submit" slag="primar" className="flex-1">
          {karta.knappar[variant ? 'bestall-variant' : 'bestall']}
        </Knapp>
        <Knapp slag="tyst" onClick={onAvbryt}>
          {karta.knappar.avbryt}
        </Knapp>
      </div>
    </form>
  );
}
