'use client';

import { Knapp, Snurra, useKvitto } from '@scout/visning-utseende';
import { Bock, Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { studio } from '../../../texter/visning/studio.ts';
import { Dockbild, Nasta, Skarmen } from './dockbild.tsx';
import { TVA_SPALTER } from './meny.tsx';
import { useSkapa } from './minne.tsx';
import { BYGGSTEG, stopp } from './skapa.ts';

const { docka } = studio;
const { bygge: ord } = docka;

/** Hur långt något har kommit. Skärmläsaren läser namn och procent. */
export const Forlopp = ({ andel, namn }: { andel: number; namn: string }) => (
  <progress
    aria-label={namn}
    value={andel}
    className={
      'block h-2 w-full appearance-none overflow-hidden rounded-full border-0 bg-upphojd [&::-moz-progress-bar]:bg-accent ' +
      '[&::-webkit-progress-bar]:bg-upphojd [&::-webkit-progress-value]:bg-accent [&::-webkit-progress-value]:transition-[width] [&::-webkit-progress-value]:duration-200'
    }
  />
);

/** Bygget i fyra steg. Dockan får färg nerifrån och upp, i takt med stegen. */
export function Bygge() {
  const [lage, stega] = useSkapa();
  const visaKvitto = useKvitto();
  const { steg, andel, stannade } = lage;
  const klart = (steg + andel) / BYGGSTEG;
  const lagetFor = (nr: number) => (nr < steg ? 'klar' : nr > steg ? 'vantar' : stannade ? 'stannade' : 'gors');
  return (
    // När steget tas om försvinner knappen, och då får rubriken fokus.
    <Skarmen rubrik={ord.rubrik} rad={ord.nr(steg + 1, BYGGSTEG)} nyckel={`${ord.rubrik} ${lage.harStannat && !stannade}`}>
      <div className={TVA_SPALTER}>
        <div className="relative aspect-4/3 self-start overflow-hidden rounded-xl border border-linje">
          <Dockbild hand={lage.hand} className="absolute inset-0 size-full opacity-35 grayscale" />
          <div className="absolute inset-0 transition-[clip-path] duration-200" style={{ clipPath: `inset(${(1 - klart) * 100}% 0 0 0)` }}>
            <Dockbild hand={lage.hand} className="size-full" />
          </div>
        </div>
        <div className="flex min-w-0 flex-col items-start gap-5">
          <ol className="flex w-full flex-col gap-2">
            {ord.steg.map((namn, nr) => {
              const har = lagetFor(nr);
              return (
                <li
                  key={namn}
                  className={klassnamn(
                    'rounded-lg border border-linje bg-yta px-4 py-3',
                    har === 'gors' && 'border-faltkant bg-dampad',
                    har === 'stannade' && 'border-varning/60 bg-varning/10',
                  )}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={klassnamn(
                        'grid size-8 shrink-0 place-items-center rounded-full border border-faltkant font-tal text-base text-svag [&_svg]:size-4',
                        har === 'klar' && 'border-godkant/40 bg-godkant/10 text-godkant',
                        har === 'gors' && 'border-transparent text-accent [&_svg]:size-6',
                        har === 'stannade' && 'border-transparent text-varning [&_svg]:size-5',
                      )}
                    >
                      {har === 'klar' ? <Bock aria-hidden strokeWidth={3} /> : null}
                      {har === 'gors' ? <Snurra namn={ord.lagen.gors} className="size-6" /> : null}
                      {har === 'stannade' ? <Varningsikon aria-hidden /> : null}
                      {har === 'vantar' ? nr + 1 : null}
                    </span>
                    <span className={klassnamn('min-w-0 flex-1 text-md font-medium', har === 'vantar' && 'text-svag')}>{namn}</span>
                    <span className="text-sm text-svag">{ord.lagen[har]}</span>
                  </div>
                  {har === 'gors' ? (
                    <div className="mt-3">
                      <Forlopp andel={andel} namn={namn} />
                    </div>
                  ) : null}
                  {har === 'stannade' ? (
                    <p role="alert" className="mt-2 text-base text-pretty">
                      {ord.stannade}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ol>
          <div className="flex w-full flex-col items-start gap-x-3 sm:flex-row *:max-sm:w-full">
            {stannade ? (
              <Nasta stoppad={stopp(lage)} onTryck={() => stega({ gor: 'ta-om-steget' })}>
                {ord.taOm}
              </Nasta>
            ) : null}
            <Knapp
              className="min-h-13"
              onClick={() => {
                stega({ gor: 'avbryt' });
                visaKvitto({ sak: 'arbete', text: ord.avbrutet });
              }}
            >
              {docka.avbryt}
            </Knapp>
          </div>
        </div>
      </div>
    </Skarmen>
  );
}
