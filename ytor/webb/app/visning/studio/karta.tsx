'use client';

import { Kort, Lankknapp, Tipstext } from '@scout/visning-utseende';
import { Bock } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { Fragment, type ReactNode, useState } from 'react';
import { studio } from '../../../texter/visning/studio.ts';
import { exempelkort, type Klippkort, klipprad, rutnat, type Stadium, summera } from './karta.ts';
import { Vidare } from './meny.tsx';

const { karta: ord } = studio;
const summor = summera(exempelkort);
const finns = summor.reduce((summa, rad) => summa + rad.finns, 0);
const rader = rutnat(exempelkort);
const START = exempelkort.find((kort) => kort.plats === 2 && kort.kort === 1) ?? exempelkort[0];

// Finns: fylld med bock. Saknas: ihålig med streckad kant. Vald: en ring utanför rutan, och lime. Fylld eller ihålig är den som förut.
const RING = 'relative z-10 ring-2 ring-accent ring-offset-2 ring-offset-bakgrund';
function utseende(finnsDen: boolean, vald: boolean) {
  if (finnsDen) return vald ? `${RING} border-accent bg-accent text-pa-accent` : 'border-skrift bg-skrift/75 text-bakgrund';
  return vald ? `${RING} border-dashed border-accent bg-bakgrund text-accent` : 'border-dashed border-faltkant text-svag';
}

function Ruta({ kort, vald, onVal, children }: { kort: Klippkort; vald: boolean; onVal: () => void; children?: ReactNode }) {
  const namn = [kort.namn, kort.finns ? ord.finns : ord.saknas, kort.varianter > 0 ? ord.varianter(kort.varianter) : null].filter(Boolean).join(', ');
  const knapp = (
    <button
      type="button"
      aria-label={namn}
      aria-pressed={vald}
      onClick={onVal}
      className={klassnamn(
        'flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-md border text-base font-medium transition-colors duration-150 hover:border-accent',
        utseende(kort.finns, vald),
      )}
    >
      {children}
      {kort.varianter > 0 ? <span className="font-tal">+{kort.varianter}</span> : kort.finns ? <Bock aria-hidden strokeWidth={3} className="size-4 shrink-0" /> : null}
    </button>
  );
  // Utanför given står namnet redan i rutan.
  return children ? knapp : <Tipstext text={kort.namn}>{knapp}</Tipstext>;
}

function Forklaring() {
  const prov = 'grid size-5 place-items-center rounded-sm border [&_svg]:size-3';
  return (
    <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm text-svag">
      <li className="flex items-center gap-2">
        <span className={klassnamn(prov, utseende(true, false))}>
          <Bock aria-hidden strokeWidth={3} />
        </span>
        {ord.finns}
      </li>
      <li className="flex items-center gap-2">
        <span className={klassnamn(prov, utseende(false, false))} />
        {ord.saknas}
      </li>
      <li className="flex items-center gap-2">
        <span className={klassnamn(prov, utseende(true, true))} />
        {ord.vald}
      </li>
      <li className="flex items-center gap-2">
        <span className="font-tal text-skrift">+2</span>
        {ord.flera}
      </li>
    </ul>
  );
}

function Valt({ kort }: { kort: Klippkort }) {
  const falt = [
    [ord.borjar, ord.stallen[kort.fran]],
    [ord.slutar, ord.stallen[kort.till]],
  ];
  return (
    <Kort className="self-start lg:sticky lg:top-6">
      <div aria-live="polite">
        <p className="text-sm text-svag">
          {ord.valt} · {kort.finns ? ord.finns : ord.saknas}
        </p>
        <h2 className="mt-1 text-2xl">{kort.namn}</h2>
        <p className="mt-2 font-tal text-base wrap-break-word text-accent">{klipprad(kort)}</p>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-linje pt-4">
        {falt.map(([vad, varde]) => (
          <div key={vad} className="min-w-0">
            <dt className="text-sm text-svag">{vad}</dt>
            <dd className="mt-0.5 text-md">{varde}</dd>
          </div>
        ))}
      </dl>
      {kort.finns ? (
        <ul className="mt-4 divide-y divide-linje border-y border-linje">
          {[ord.forval, ...Array.from({ length: kort.varianter }, (_, nr) => ord.variant(nr + 1))].map((namn, nr) => (
            <li key={namn} className="flex flex-wrap justify-between gap-x-4 py-2.5 text-md">
              {namn} <span className="text-svag">{nr === 0 ? ord.forvalRad : ord.variantRad}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-base text-svag">{kort.stadium === 'GIV' ? ord.inget : ord.ingetAnnat}</p>
      )}
      <Lankknapp kommer className="mt-4 w-full">
        {kort.finns ? ord.spela : ord.bestall}
      </Lankknapp>
    </Kort>
  );
}

/** Steg 3: kartan. Stadierna överst, rutorna i det valda stadiet, och klippkortet man har tryckt på. */
export function Karta() {
  const [valt, valj] = useState<Klippkort>(START as Klippkort);
  const bytStadium = (stadium: Stadium) => {
    const forsta = exempelkort.find((kort) => kort.stadium === stadium);
    if (forsta) valj(forsta);
  };
  return (
    <>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <p className="flex flex-wrap items-baseline gap-x-3">
          <span className="font-rubrik text-nyckeltal font-medium tracking-[-0.035em] whitespace-nowrap">{ord.summa(finns, exempelkort.length)}</span>
          <span className="text-md text-svag">{ord.summaRad}</span>
        </p>
        <p className="text-base text-varning">{ord.obestamt}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10">
        <div className="min-w-0">
          <fieldset aria-label={ord.valjStadium} className="grid min-w-0 grid-cols-3 gap-1.5 sm:grid-cols-6">
            {summor.map((rad) => (
              <button
                key={rad.stadium}
                type="button"
                aria-pressed={rad.stadium === valt.stadium}
                onClick={() => bytStadium(rad.stadium)}
                className="flex min-h-16 min-w-0 flex-col justify-between gap-1 rounded-md border border-faltkant bg-dampad px-2 py-2 text-left transition-colors duration-150 hover:bg-upphojd aria-pressed:border-accent aria-pressed:bg-accent/10"
              >
                <span className="text-sm leading-tight font-medium wrap-break-word">{ord.stadier[rad.stadium]}</span>
                <span className="font-tal text-xs text-svag">{ord.summa(rad.finns, rad.av)}</span>
              </button>
            ))}
          </fieldset>

          {/* På telefon ligger klippkortet under rutorna, så namnet på det valda står också här. */}
          <p aria-hidden className="mt-6 text-lg font-medium lg:hidden">
            {valt.namn} <span className="font-normal text-svag">· {valt.finns ? ord.finns : ord.saknas}</span>
          </p>
          {valt.stadium === 'GIV' ? (
            <div className="mt-3 grid grid-cols-[3rem_repeat(5,minmax(0,1fr))] gap-1 sm:gap-1.5">
              <span aria-hidden className="self-end text-xs text-svag">
                {ord.plats}
              </span>
              {rader[0]?.rutor.map((ruta) => (
                <span key={ruta.kort} aria-hidden className="pb-1 text-center text-xs text-svag">
                  {ruta.kort === 1 ? `${ord.kort} 1` : ruta.kort}
                </span>
              ))}
              {rader.map(({ plats, rutor }) => (
                <Fragment key={plats}>
                  <span aria-hidden className={klassnamn('self-center font-medium', plats === 'dealer' ? 'text-xs' : 'font-tal text-md')}>
                    {plats === 'dealer' ? ord.dealern : plats}
                  </span>
                  {rutor.map((ruta) => (
                    <Ruta key={ruta.kort} kort={ruta} vald={ruta === valt} onVal={() => valj(ruta)} />
                  ))}
                </Fragment>
              ))}
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {exempelkort
                .filter((kort) => kort.stadium === valt.stadium)
                .map((kort) => (
                  <Ruta key={kort.namn} kort={kort} vald={kort === valt} onVal={() => valj(kort)}>
                    <span className="min-w-0 py-2 pl-1 wrap-break-word">{kort.namn}</span>
                  </Ruta>
                ))}
            </div>
          )}
          <Forklaring />
        </div>
        <Valt kort={valt} />
      </div>
      <div>
        <Vidare till="4-gra-studio">{ord.vidare}</Vidare>
      </div>
    </>
  );
}
