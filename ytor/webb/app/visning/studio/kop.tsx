'use client';

import { Knapp, Kort, useKvitto } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { studio } from '../../../texter/visning/studio.ts';
import { Bockruta } from './bockruta.tsx';
import { Forlopp } from './bygge.tsx';
import { Dockbild, Nasta, Skarmen } from './dockbild.tsx';
import { TVA_SPALTER } from './meny.tsx';
import { useSkapa } from './minne.tsx';
import { priser } from './pahittat.ts';
import { stopp, VINKLAR } from './skapa.ts';
import { Vinkelbild } from './underlag.tsx';

const { docka } = studio;
const { kop: ord } = docka;
const BILD = 'block aspect-4/3 w-full rounded-lg border border-linje';
const NYA_SIDOR = ['langt-hoger', 'bak', 'langt-vanster'] as const;

/** Ett köp: först bilderna, sedan figuren. Priset och ett ja, väntan, och frågan om det blev rätt. Inget köps på riktigt. */
export function Kop({ vad }: { vad: keyof typeof priser }) {
  const [lage, stega] = useSkapa();
  const visaKvitto = useKvitto();
  const pris = priser[vad];
  const tillbaka = () => stega({ gor: 'tillbaka' });
  const nya = (
    <div className="grid grid-cols-3 gap-2">
      {NYA_SIDOR.map((vinkel) => (
        <Dockbild key={vinkel} utsnitt="portratt" vinkel={vinkel} className="block aspect-3/4 w-full rounded-md border border-linje" />
      ))}
    </div>
  );

  if (lage.bestallt && lage.andel < 1) {
    return (
      <Skarmen rubrik={ord.gors[vad]}>
        <div className={TVA_SPALTER}>
          <Dockbild className={klassnamn(BILD, 'opacity-60 grayscale')} />
          <div className="flex min-w-0 flex-col items-start gap-5">
            <Forlopp andel={lage.andel} namn={ord.gors[vad]} />
            <Knapp
              onClick={() => {
                stega({ gor: 'avbryt' });
                visaKvitto({ sak: 'arbete', text: ord.avbrutet });
              }}
            >
              {docka.avbryt}
            </Knapp>
          </div>
        </div>
      </Skarmen>
    );
  }

  if (lage.bestallt) {
    return (
      <Skarmen rubrik={ord.fraga} nyckel={`${ord.fraga} ${vad}`} onTillbaka={tillbaka}>
        <div className={klassnamn('grid items-start gap-4', vad === 'kop-bilder' ? 'sm:grid-cols-4 sm:gap-2' : 'sm:grid-cols-2')}>
          <figure className="min-w-0">
            <Dockbild utsnitt="portratt" className={klassnamn(BILD, vad === 'kop-bilder' && 'sm:aspect-3/4')} />
            <figcaption className="mt-2 text-base text-svag">{ord.fore}</figcaption>
          </figure>
          <figure className={klassnamn('min-w-0', vad === 'kop-bilder' && 'sm:col-span-3')}>
            {vad === 'kop-bilder' ? nya : <Dockbild utsnitt="portratt" vinkel="hoger" className={klassnamn(BILD, 'grayscale')} />}
            <figcaption className="mt-2 text-base text-svag">{ord.efter}</figcaption>
          </figure>
        </div>
        <div className="flex flex-col items-start gap-x-3 sm:flex-row *:max-sm:w-full">
          <Nasta stoppad={stopp(lage)} onTryck={() => stega({ gor: 'vidare' })}>
            {ord.fortsatt}
          </Nasta>
          <div>
            <Knapp className="min-h-13 w-full" onClick={() => stega({ gor: 'ta-om' })}>
              {ord.taOm}
            </Knapp>
            <p className="mt-2 text-sm text-svag">{ord.taOmRad}</p>
          </div>
        </div>
      </Skarmen>
    );
  }

  const rader = [
    [ord.skickas, ord.vad[vad]],
    [ord.till, ord.mottagare],
    [ord.kvar, ord.usd(pris.kvar)],
  ];
  return (
    <Skarmen rubrik={ord.rubrik[vad]} rad={ord.rad[vad]} onTillbaka={tillbaka}>
      <div className={TVA_SPALTER}>
        <div className="min-w-0 self-start">
          {vad === 'kop-bilder' ? (
            <div className="grid grid-cols-4 gap-2">
              {VINKLAR.map((vinkel) => (
                <div key={vinkel} className="overflow-hidden rounded-md border border-linje first:col-span-2 first:row-span-2">
                  <Vinkelbild vinkel={vinkel} bild={lage.bilder[vinkel] ?? 1} className="block aspect-square size-full" />
                </div>
              ))}
            </div>
          ) : (
            nya
          )}
        </div>
        <Kort className="flex flex-col gap-5 self-start">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div>
              <p className="text-sm text-svag">{ord.vantat}</p>
              <p className="font-rubrik text-nyckeltal font-medium tracking-[-0.035em] whitespace-nowrap">{ord.usd(pris.vantat)}</p>
              <p className="mt-1 text-xs text-svag">{ord.krediter(pris.krediter)}</p>
            </div>
            <div>
              <p className="text-sm text-svag">{ord.hogst}</p>
              <p className="font-rubrik text-xl font-medium whitespace-nowrap">{ord.usd(pris.hogst)}</p>
            </div>
          </div>
          <dl className="divide-y divide-linje border-y border-linje text-md">
            {rader.map(([namn, varde]) => (
              <div key={namn} className="flex flex-wrap justify-between gap-x-4 py-2.5">
                <dt className="text-svag">{namn}</dt>
                <dd>{varde}</dd>
              </div>
            ))}
          </dl>
          <Bockruta namn={ord.ja} vald={lage.ja} onByt={(ja) => stega({ gor: 'ja', ja })} />
          <Nasta stoppad={stopp(lage)} onTryck={() => stega({ gor: 'bestall' })}>
            {ord.bestall(pris.hogst)}
          </Nasta>
        </Kort>
      </div>
    </Skarmen>
  );
}
