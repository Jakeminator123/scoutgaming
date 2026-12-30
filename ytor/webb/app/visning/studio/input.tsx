'use client';

import { Knapp, Kort, Segment } from '@scout/visning-utseende';
import { Bilder, Film, PilHoger, Skanna } from '@scout/visning-utseende/ikoner';
import type { ReactNode } from 'react';
import { studio } from '../../../texter/visning/studio.ts';
import { Dealrar } from './dealrar.tsx';
import { Nasta, Skarmen } from './dockbild.tsx';
import { useSkapa } from './minne.tsx';
import { FORSTA_PERSON, personer } from './pahittat.ts';
import { type Satt, stopp } from './skapa.ts';
import { Kamera, Underlag } from './underlag.tsx';

const { input: ord } = studio;

/** En figur i linjer. En färdig docka har leder, en färdig figur har inga. */
const Figur = ({ leder = false }: { leder?: boolean }) => (
  <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <circle cx={12} cy={5} r={3} />
    <path d="M12 8v7M5 12l7-2 7 2M8 22l4-7 4 7" />
    {leder ? [[5, 12], [19, 12], [12, 15], [8, 22], [16, 22]].map(([x, y]) => <circle key={`${x} ${y}`} cx={x} cy={y} r={1.4} fill="currentColor" />) : null}
  </svg>
);
const IKON: Record<Satt, ReactNode> = { kamera: <Skanna aria-hidden />, film: <Film aria-hidden />, bilder: <Bilder aria-hidden />, figur: <Figur />, docka: <Figur leder /> };
const RUND = 'grid size-12 shrink-0 place-items-center rounded-full bg-accent/10 text-accent [&_svg]:size-6!';

function Satten({ satten }: { satten: readonly Satt[] }) {
  const [, stega] = useSkapa();
  return (
    <ul className="grid gap-3 lg:grid-cols-3">
      {satten.map((satt) => (
        <li key={satt} className="min-w-0">
          <Knapp
            className="w-full justify-start gap-4 rounded-xl p-4 text-left whitespace-normal not-disabled:hover:border-accent sm:p-5"
            ikon={<span className={RUND}>{IKON[satt]}</span>}
            ikonEfter={<PilHoger aria-hidden className="size-5! text-accent" />}
            onClick={() => stega({ gor: 'ny', satt })}
          >
            <span className="min-w-0 flex-1">
              <span className="block font-rubrik text-xl">{ord.ny.satt[satt].namn}</span>
              <span className="mt-0.5 block text-base font-normal text-svag">{ord.ny.satt[satt].rad}</span>
            </span>
          </Knapp>
        </li>
      ))}
    </ul>
  );
}

function Ny() {
  const [, stega] = useSkapa();
  return (
    <Skarmen rubrik={ord.ny.rubrik} rad={ord.ny.rad} onTillbaka={() => stega({ gor: 'tillbaka' })}>
      <Satten satten={['kamera', 'film', 'bilder']} />
      <h3 className="mt-2 text-xl">{ord.ny.fardigt}</h3>
      <Satten satten={['figur', 'docka']} />
    </Skarmen>
  );
}

/** Frågan om en verklig person ställs där filen lämnas. Här öppnas ingen filruta och ingen fil läses. */
function Fil() {
  const [lage, stega] = useSkapa();
  const { satt, verklig, person } = lage;
  const stoppad = stopp(lage);
  const vidare = () => stega({ gor: 'vidare' });
  return (
    <Skarmen rubrik={ord.fil.rubrik[satt]} onTillbaka={() => stega({ gor: 'tillbaka' })}>
      <div className="grid gap-6 lg:grid-cols-2 lg:gap-10">
        <div className="flex min-w-0 flex-col gap-5">
          <Segment
            etikett={ord.fil.verklig}
            val={[
              { varde: 'ja', namn: ord.fil.ja },
              { varde: 'nej', namn: ord.fil.nej },
            ]}
            valt={verklig ? 'ja' : 'nej'}
            onByt={(svar) => stega({ gor: 'person', verklig: svar === 'ja', person: FORSTA_PERSON })}
          />
          {verklig ? (
            <Segment
              etikett={ord.fil.person}
              val={personer.map(({ id, namn, samtycke }) => ({ varde: id, namn, rad: samtycke ? ord.fil.samtycke : ord.fil.utanSamtycke }))}
              valt={person ?? ''}
              onByt={(id) => stega({ gor: 'person', verklig: true, person: id })}
            />
          ) : (
            <p className="text-base text-svag">{ord.fil.nejRad}</p>
          )}
        </div>
        <Kort
          className="flex flex-col items-start gap-5 rounded-xl border-dashed border-faltkant bg-dampad"
          onDragOver={(handelse) => handelse.preventDefault()}
          onDrop={(handelse) => {
            // Annars öppnar webbläsaren filen i stället för sidan.
            handelse.preventDefault();
            if (!stoppad) vidare();
          }}
        >
          <div className="flex items-center gap-4">
            <span className={RUND}>{IKON[satt]}</span>
            <p className="text-lg text-pretty">{satt === 'kamera' ? ord.sa : ord.fil.slapp}</p>
          </div>
          {ord.gor[satt].length > 0 ? (
            <ol className="flex flex-col gap-2">
              {ord.gor[satt].map((rad, nr) => (
                <li key={rad} className="flex gap-3 text-md">
                  <span className="font-tal text-accent">{nr + 1}</span>
                  {rad}
                </li>
              ))}
            </ol>
          ) : null}
          <div className="w-full">
            <Nasta stoppad={stoppad} onTryck={vidare}>
              {satt === 'kamera' ? ord.startaKamera : ord.valjFil}
            </Nasta>
          </div>
        </Kort>
      </div>
    </Skarmen>
  );
}

/** Steg 1: från dealrarna till underlaget för en ny. */
export function Input() {
  const [{ skarm }] = useSkapa();
  if (skarm === 'ny') return <Ny />;
  if (skarm === 'fil') return <Fil />;
  if (skarm === 'kamera') return <Kamera />;
  if (skarm === 'underlag') return <Underlag />;
  return <Dealrar />;
}
