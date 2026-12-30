'use client';

import { Bildkort, Bildval, Dialog, Knapp } from '@scout/visning-utseende';
import { Skanna } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { useState } from 'react';
import { studio } from '../../../texter/visning/studio.ts';
import { Dockbild, Nasta, Skarmen } from './dockbild.tsx';
import { TVA_SPALTER } from './meny.tsx';
import { useSkapa } from './minne.tsx';
import { bildforslag } from './pahittat.ts';
import { stopp, VINKLAR, type Vinkel } from './skapa.ts';

const { input: ord } = studio;
const radFor = (vinkel: Vinkel, bild: number) => bildforslag[vinkel].find(({ nr }) => nr === bild)?.rad ?? '';

/** En bild från en vinkel. Bilden är ritad efter det som står om den, så att en suddig bild också ser suddig ut. */
export function Vinkelbild({ vinkel, bild, className }: { vinkel: Vinkel; bild: number; className?: string }) {
  const rad = radFor(vinkel, bild);
  return (
    <Dockbild
      utsnitt="portratt"
      vinkel={vinkel}
      blundar={/blundar/i.test(rad)}
      mork={/mörk/i.test(rad)}
      className={klassnamn(/suddig/i.test(rad) && 'blur-[3px]', className)}
    />
  );
}

/** Kameran som en ritad bild. Ingen riktig kamera startas. */
export function Kamera() {
  const [lage, stega] = useSkapa();
  const vinkel = VINKLAR[lage.vinkel] ?? 'fram';
  const alla = stopp(lage) === null;
  const tagna = VINKLAR.filter((ett) => lage.bilder[ett] !== null).length;
  return (
    <Skarmen rubrik={ord.kamera.rubrik} onTillbaka={() => stega({ gor: 'tillbaka' })}>
      <div className={TVA_SPALTER}>
        <div className="relative self-start overflow-hidden rounded-xl border border-linje">
          <Dockbild utsnitt="portratt" vinkel={vinkel} namn={ord.kamera.bild} className="block aspect-4/3 w-full" />
          <svg aria-hidden viewBox="0 0 400 300" fill="none" className="absolute inset-0 size-full stroke-skrift">
            <path d="M24 60V24H60M340 24H376V60M376 240V276H340M60 276H24V240" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
            <ellipse cx={200} cy={143} rx={82} ry={106} strokeWidth={2} strokeDasharray="5 7" className={alla ? 'stroke-accent' : undefined} />
          </svg>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <div aria-live="polite">
            <p className="font-tal text-sm text-svag">{ord.kamera.nr(lage.vinkel + 1, VINKLAR.length)}</p>
            <p className="mt-1 font-rubrik text-xl font-medium text-balance sm:text-2xl">{alla ? ord.kamera.klart : ord.kamera.gor[vinkel]}</p>
          </div>
          <ol className="grid grid-cols-5 gap-2">
            {VINKLAR.map((ett) => {
              const bild = lage.bilder[ett];
              return (
                <li key={ett} className="min-w-0 text-center text-2xs text-svag sm:text-xs">
                  <div
                    className={klassnamn(
                      'mb-1.5 grid aspect-square place-items-center overflow-hidden rounded-md border border-faltkant',
                      bild === null && 'border-dashed',
                      ett === vinkel && !alla && 'border-accent text-accent',
                    )}
                  >
                    {bild === null ? <Skanna aria-hidden className="size-5" /> : <Vinkelbild vinkel={ett} bild={bild} className="size-full animate-tona-in" />}
                  </div>
                  {ord.vinklar[ett]}
                  {bild === null ? null : <span className="sr-only">, {ord.kamera.tagen}</span>}
                </li>
              );
            })}
          </ol>
          <div className="flex flex-col items-start gap-x-3 gap-y-1 sm:flex-row *:max-sm:w-full">
            <Nasta stoppad={null} onTryck={() => stega({ gor: alla ? 'vidare' : 'ta-bilden' })}>
              {alla ? ord.fortsatt : ord.kamera.ta}
            </Nasta>
            {/* Inte disabled: då tappar knappen fokus när den sista bilden tas om. */}
            <Knapp aria-disabled={tagna === 0} className="min-h-13 aria-disabled:cursor-not-allowed aria-disabled:opacity-60" onClick={() => tagna > 0 && stega({ gor: 'ta-om' })}>
              {ord.kamera.taOm}
            </Knapp>
          </div>
        </div>
      </div>
    </Skarmen>
  );
}

/** Bästa bilden per vinkel, redan vald. Rött bara där en saknas. */
export function Underlag() {
  const [lage, stega] = useSkapa();
  const [vinkel, byt] = useState<Vinkel>('fram');
  const [oppen, oppna] = useState(false);
  return (
    <Skarmen rubrik={ord.underlag.rubrik} rad={ord.underlag.rad} onTillbaka={() => stega({ gor: 'tillbaka' })}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {VINKLAR.map((ett) => {
          const bild = lage.bilder[ett];
          return (
            <li key={ett} className="min-w-0 [&>article>div]:content-between">
              <Bildkort
                bild={
                  bild === null ? (
                    <div className="grid place-items-center rounded-t-xl border border-dashed border-fel bg-fel/10 text-fel">
                      <Skanna aria-hidden className="size-8" />
                    </div>
                  ) : (
                    <Vinkelbild vinkel={ett} bild={bild} />
                  )
                }
                rubrik={ord.vinklar[ett]}
                rad={bild === null ? undefined : radFor(ett, bild)}
                lage={bild === null ? { ord: ord.underlag.saknas, ton: 'fel' } : undefined}
                atgard={
                  <Knapp
                    className="w-full self-end"
                    aria-label={`${bild === null ? ord.underlag.valj : ord.underlag.byt}, ${ord.vinklar[ett]}`}
                    onClick={() => {
                      byt(ett);
                      oppna(true);
                    }}
                  >
                    {bild === null ? ord.underlag.valj : ord.underlag.byt}
                  </Knapp>
                }
              />
            </li>
          );
        })}
      </ul>
      <Nasta stoppad={stopp(lage)} onTryck={() => stega({ gor: 'vidare' })}>
        {ord.fortsatt}
      </Nasta>
      <Dialog oppen={oppen} onStang={() => oppna(false)} rubrik={ord.vinklar[vinkel]} knappar={<Knapp onClick={() => oppna(false)}>{ord.underlag.stang}</Knapp>}>
        <fieldset aria-label={ord.underlag.valj} className="grid min-w-0 grid-cols-2 gap-3">
          {bildforslag[vinkel].map(({ nr, rad }) => (
            <Bildval
              key={nr}
              grupp={vinkel}
              bild={<Vinkelbild vinkel={vinkel} bild={nr} />}
              rubrik={ord.underlag.bild(nr)}
              rad={rad}
              vald={lage.bilder[vinkel] === nr}
              onVal={() => stega({ gor: 'bild', vinkel, bild: nr })}
            />
          ))}
        </fieldset>
      </Dialog>
    </Skarmen>
  );
}
