import type { AktorFor } from '@scout/grund-konton';
import { Kort, Lankknapp, Sida } from '@scout/visning-utseende';
import { PilHoger } from '@scout/visning-utseende/ikoner';
import type { ReactNode } from 'react';
import { STEG, type Stegid, studioadress } from '../steg.ts';
import { studio } from '../texter/studio.ts';
import { Skal } from './skal.tsx';

type Val = {
  id: Stegid;
  aktor: AktorFor<'scout'>;
  /** En bild överst till vänster, av hur steget ska se ut. */
  bild?: ReactNode;
  /** En ikon per del, i samma ordning som i texten. */
  ikoner?: readonly ReactNode[];
};

/**
 * Mallen för ett steg som inte är byggt: vad steget består av till vänster, och vad man gör, lämnar in och får till höger.
 * Bara menyn, förra och nästa steg går att trycka på. Leveransen som bygger steget byter ut hela sidan.
 */
export function Stegsida({ id, aktor, bild, ikoner = [] }: Val) {
  const text = studio.steg[id];
  const plats = STEG.findIndex((ett) => ett.id === id);
  const forra = STEG[plats - 1];
  const nasta = STEG[plats + 1];
  return (
    <Skal aktor={aktor} aktuellt={plats + 1}>
      <Sida rubrik={text.namn} ingress={text.ingress} className="gap-8 py-6 sm:py-10">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-10">
          <div className="flex min-w-0 flex-col gap-6">
            {bild ? (
              <figure>
                <div className="overflow-hidden rounded-xl border border-linje [&>svg]:block [&>svg]:h-auto [&>svg]:w-full">{bild}</div>
                <figcaption className="mt-2 text-sm text-svag">{studio.bildtext}</figcaption>
              </figure>
            ) : null}
            {/* Utan ram och fyllning: Listrad ser ut som raderna på första sidan, som går att trycka på. */}
            <ul className="divide-y divide-linje">
              {text.delar.map(({ namn, rad, tips }, nr) => (
                <li key={namn} className="flex gap-4 py-4 first:pt-0 last:pb-0">
                  {ikoner[nr] ? <span className="mt-0.5 shrink-0 text-svag [&_svg]:size-5">{ikoner[nr]}</span> : null}
                  <div className="min-w-0 wrap-break-word">
                    <p className="text-md font-medium">{namn}</p>
                    <p className="mt-0.5 text-base text-svag">{rad}</p>
                    {tips ? (
                      <ol className="mt-3 flex flex-col gap-1.5">
                        {tips.map((ett, ordning) => (
                          <li key={ett} className="flex gap-3 text-base">
                            <span className="font-tal text-svag">{ordning + 1}</span>
                            <span className="min-w-0">{ett}</span>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <Kort className="self-start">
            {(['gor', 'lamnar', 'ut'] as const).map((del) => (
              <section key={del} className="mb-5">
                <h2 className="text-lg">{studio[del]}</h2>
                <p className="mt-1 text-md text-pretty text-svag">{text[del]}</p>
              </section>
            ))}
            <div className="border-t border-linje pt-5">
              <p className="text-md font-medium">{studio.inteByggt}</p>
              <p className="mt-1 text-md text-pretty text-svag">{text.byggs}</p>
              <Lankknapp kommer className="mt-4 w-full">
                {text.knapp}
              </Lankknapp>
            </div>
          </Kort>
        </div>
        <nav aria-label={studio.bladdra} className="flex flex-wrap items-center gap-3 max-sm:flex-col max-sm:items-stretch">
          {forra ? (
            <Lankknapp href={studioadress(`/${forra.id}`)} storlek="stor">
              {studio.forra(studio.steg[forra.id].namn)}
            </Lankknapp>
          ) : null}
          {nasta ? (
            <Lankknapp href={studioadress(`/${nasta.id}`)} slag="primar" storlek="stor" ikonEfter={<PilHoger aria-hidden />}>
              {studio.nasta(studio.steg[nasta.id].namn)}
            </Lankknapp>
          ) : null}
        </nav>
      </Sida>
    </Skal>
  );
}
