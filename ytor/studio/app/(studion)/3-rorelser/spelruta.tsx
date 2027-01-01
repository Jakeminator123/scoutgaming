'use client';

import { Fel, Knapp, Vantar } from '@scout/visning-utseende';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { kartan as ord } from '../../../texter/kartan.ts';
import { type Dockscen, skapaDockscen, type Spellage, type Spelunderlag } from './dockscen.ts';
import { grannarna, type Vald } from './grannar.ts';
import type { Ruta, Urval } from './karta.ts';

/** Det som skrivs ut på en gång. `varv` räknar följderna som har spelats klart, och `framme` är om scenen syns. */
type Visat = { readonly lage: Spellage; readonly framme: boolean; readonly varv: number };

const nasta = ({ framme, varv }: Visat, lage: Spellage): Visat => ({
  lage,
  framme: lage.slag === 'spelar' || lage.slag === 'klar' || (lage.slag === 'hamtar' && framme),
  varv: varv + (lage.slag === 'klar' ? 1 : 0),
});

/**
 * Spelar det valda klippet med dockan, för sig eller med klippet före och efter. Scenen byggs vid det första trycket och är kvar
 * tills rutan tas bort. Bilden och raden syns bara så länge klippet man tryckte på är valt. `vald` är null när rutan inte har
 * något klipp som går att spela: då finns ingen knapp, men scenen är kvar. `fylld` är om Spela är kortets fyllda knapp, och `namn`
 * vilket av kortets klipp som spelas när det har flera, båda enligt hogerruta.ts.
 */
export function Spelruta({ vald, rutor, urval, spelas, fylld, namn }: {
  vald: Vald | null; rutor: readonly Ruta[]; urval: Urval; spelas: Spelunderlag | null; fylld: boolean; namn: string | null;
}): ReactNode {
  const figur = useRef<HTMLElement>(null);
  const duk = useRef<HTMLCanvasElement>(null);
  const scen = useRef<Dockscen | null>(null);
  const [visat, setVisat] = useState<Visat>({ lage: { slag: 'tom' }, framme: false, varv: 0 });
  /** Varje tryck är ett nytt objekt, så att samma klipp går att spela igen. `for` är klippet som var valt, och `yta` ytans nummer. */
  const [tryck, setTryck] = useState<{ for: Vald; folj: readonly Vald[]; spelas: Spelunderlag; yta: number } | null>(null);
  const { lage, framme, varv } = visat;

  useEffect(() => {
    if (!tryck || !duk.current) return;
    scen.current ??= skapaDockscen(duk.current, tryck.spelas, (nytt) => setVisat((fore) => nasta(fore, nytt)));
    void scen.current.spela(tryck.folj);
    // Knapparna ligger still ovanför bilden, så den kan hamna under skärmens kant. Marginalen i klassen ger plats för raden under.
    const lugnt = matchMedia('(prefers-reduced-motion: reduce)').matches;
    figur.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: lugnt ? 'auto' : 'smooth' });
  }, [tryck]);
  useEffect(() => () => {
    scen.current?.stang();
    scen.current = null;
  }, []);

  if (!spelas) return vald ? <p className="text-base text-pretty text-svag">{ord.dockanInteHar}</p> : null;

  const spela = (valt: Vald, folj: readonly Vald[]): void => {
    const yta = tryck?.yta ?? 0;
    // Redan här, så att bilden har sin fulla höjd när den rullas fram.
    setVisat((fore) => nasta(fore, { slag: 'hamtar' }));
    if (lage.slag !== 'fel') return setTryck({ for: valt, folj, spelas, yta });
    // En yta som har tappat grafiken går inte att rita på igen, så ett nytt försök får en ny.
    scen.current?.stang();
    scen.current = null;
    setTryck({ for: valt, folj, spelas, yta: yta + 1 });
  };

  const { fore, efter } = vald ? grannarna(rutor, vald, urval) : { fore: null, efter: null };
  const syns = tryck !== null && vald?.ruta.id === tryck.for.ruta.id && vald.vag.id === tryck.for.vag.id;
  const gick = !syns ? null : lage.slag === 'spelar' || lage.slag === 'klar' ? lage : null;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {vald ? (
        <div className="flex flex-wrap gap-2">
          <Knapp slag={fylld ? 'primar' : 'sekundar'} onClick={() => spela(vald, [vald])}>
            {namn === null ? ord.spela : ord.spelaKlippet(namn)}
          </Knapp>
          {fore || efter ? (
            <Knapp onClick={() => spela(vald, [fore, vald, efter].filter((ett) => ett !== null))}>{ord.spelaMedGrannarna}</Knapp>
          ) : null}
        </div>
      ) : null}
      <figure
        ref={figur}
        aria-label={ord.scenen}
        hidden={!syns}
        className={`relative w-full scroll-mb-20 overflow-hidden rounded-lg border border-linje bg-yta ${lage.slag === 'fel' ? '' : 'aspect-4/3'}`}
      >
        <canvas
          key={tryck?.yta ?? 0}
          ref={duk}
          data-scen={framme ? 'klar' : lage.slag === 'fel' ? 'fel' : 'laddar'}
          data-spelning={lage.slag}
          data-spelade={gick?.spelade.join(' ') ?? ''}
          data-varv={varv}
          className="absolute inset-0 block size-full"
        />
        {framme ? null : (
          // Ett fel får den höjd det behöver, så att knappen alltid syns. Rutan är för låg för det på en telefon.
          <div className={`grid place-items-center bg-yta ${lage.slag === 'fel' ? 'relative' : 'absolute inset-0'}`}>
            {lage.slag === 'fel' ? (
              <Fel rubrik={lage.mening} atgard={<Knapp onClick={() => tryck && spela(tryck.for, tryck.folj)}>{ord.forsokIgen}</Knapp>} />
            ) : (
              <Vantar namn={ord.hamtar} />
            )}
          </div>
        )}
      </figure>
      <output className="flex flex-col gap-1 text-base text-pretty text-svag">
        {gick && gick.namn.length > 0 ? <span>{gick.slag === 'spelar' ? ord.spelar(gick.namn) : ord.spelat(gick.namn)}</span> : null}
        {gick?.utanDocka ? <span>{ord.utanDocka}</span> : null}
        {gick && gick.saknas.length > 0 ? <span>{ord.rorelseSaknas(gick.saknas)}</span> : null}
      </output>
    </div>
  );
}
