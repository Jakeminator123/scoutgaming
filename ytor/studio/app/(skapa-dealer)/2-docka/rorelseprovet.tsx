'use client';

import { DOCKDELAR, type Dockdel, type Granskning } from '@scout/innehall-dockor/format';
import { Fel, Knapp, Snurra, Tomt } from '@scout/visning-utseende';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { dockan as bordsord } from '../../../texter/docka.ts';
import { rorelseprovet as ord } from '../../../texter/granska.ts';
import type { Bordet } from './dockan.tsx';
import { type Provlage, type Provscen, type Provunderlag, skapaProvscen } from './provscen.ts';

type Val = {
  /** Den lätta filens id. */
  docka: string;
  rorelser: NonNullable<Granskning['rorelser']>;
  bordet: Bordet;
  under(del: Dockdel, syns: boolean): ReactNode;
};

/**
 * Dockan vilar, ger ett kort och går hem, i tre närbilder. `under` ritas under varje närbild. `syns`: dockan har visats i provet.
 * Ansiktet är stort, och de andra två ligger bredvid varandra under det när de ryms. Provet sparar inget och frågar aldrig servern om något annat än filerna.
 */
export function Rorelseprovet(val: Val): ReactNode {
  // En annan docka eller andra rörelser är ett nytt prov. Samma igen, när sidan har lästs om, stör inte det som spelas.
  return <Provet key={[val.docka, ...val.rorelser.map(({ fil }) => fil)].join(' ')} {...val} />;
}

function Provet({ docka, rorelser, bordet, under }: Val): ReactNode {
  const duk = useRef<HTMLCanvasElement>(null);
  const rutorna = useRef<Partial<Record<Dockdel, HTMLElement | null>>>({});
  const scen = useRef<Provscen | null>(null);
  const [underlag] = useState({ docka, rorelser, bordet });
  const [forsok, setForsok] = useState(0);
  const [lage, setLage] = useState<Provlage>({ slag: 'laddar' });
  const [syns, setSyns] = useState(false);
  const { bordsfil } = underlag.bordet;

  useEffect(() => {
    const yta = duk.current;
    if (!yta || bordsfil === null) return;
    const rutor: Provunderlag['rutor'] = () => {
      const { left, top } = yta.getBoundingClientRect();
      return DOCKDELAR.flatMap((del) => {
        const ruta = rutorna.current[del];
        if (!ruta) return [];
        // Innanför ramen, så att den täcker kanten när bilden avrundas till hela bildpunkter.
        const { left: x, top: y } = ruta.getBoundingClientRect();
        return { del, ruta: { x: x + ruta.clientLeft - left, y: y + ruta.clientTop - top, bredd: ruta.clientWidth, hojd: ruta.clientHeight } };
      });
    };
    const lugnt = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const egen = skapaProvscen(yta, { ...underlag, bordet: { ...underlag.bordet, bordsfil }, rutor }, !lugnt, (nytt) => {
      setLage(nytt);
      if (nytt.slag === 'klar') setSyns(true);
    });
    scen.current = egen;
    return () => {
      egen.stang();
      scen.current = null;
    };
  }, [underlag, bordsfil, forsok]);

  // En yta som har tappat grafiken går inte att rita på igen, så ett nytt försök får en ny.
  const borjaOm = (): void => {
    setLage({ slag: 'laddar' });
    setForsok(forsok + 1);
  };

  const framme = lage.slag === 'klar';
  const gickInte = bordsfil === null || lage.slag === 'fel';
  return (
    <div className="@container min-w-0">
      {bordsfil === null ? (
        <div className="rounded-lg bg-dampad">
          <Tomt rubrik={bordsord.ingetBord}>{bordsord.ingetBordRad}</Tomt>
        </div>
      ) : lage.slag === 'fel' ? (
        <div className="rounded-lg bg-dampad">
          <Fel rubrik={lage.mening} atgard={<Knapp onClick={borjaOm}>{ord.igen}</Knapp>} />
        </div>
      ) : (
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <Knapp disabled={!framme} onClick={() => scen.current?.spela()}>
            {lage.slag === 'klar' && lage.prov === 'vilar' ? ord.spela : ord.spelaIgen}
          </Knapp>
          {framme ? null : (
            // Snurran säger samma ord för skärmläsaren.
            <span className="inline-flex items-center gap-2 text-base text-svag">
              <Snurra namn={ord.laddar} />
              <span aria-hidden>{ord.laddar}</span>
            </span>
          )}
          <output className="text-base text-svag">{lage.slag === 'klar' ? ord[lage.prov] : null}</output>
        </div>
      )}
      {/* Ytan ligger bakom hela provet och är genomskinlig mellan rutorna. */}
      <div className="relative isolate mt-5">
        <canvas
          key={forsok}
          ref={duk}
          data-docka={gickInte ? 'fel' : lage.slag}
          data-prov={lage.slag === 'klar' ? lage.prov : undefined}
          className="absolute inset-0 -z-10 block size-full"
        >
          {ord.bilden}
        </canvas>
        <div className="grid gap-x-5 gap-y-9 @min-[36rem]:grid-cols-2">
          {DOCKDELAR.map((del) => (
            <div key={del} className="min-w-0 @min-[36rem]:first:col-span-2">
              <h3 className="text-xl">{ord.delar[del]}</h3>
              <div
                ref={(ruta) => {
                  rutorna.current[del] = ruta;
                }}
                hidden={gickInte}
                className={`mt-3 aspect-4/3 border border-linje ${framme ? '' : 'bg-yta'}`}
              />
              <div className="mt-3 min-w-0">{under(del, syns)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
