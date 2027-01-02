'use client';

// Roulettebordet på startsidan. Markerna går att lägga på duken i rummet eller med knapparna, och hjulet går att dra i.
import { farg, type Satsning } from '@scout/visning-ovningsspel/roulette';
import { vyFor } from '@scout/visning-salong/vyer';
import { Uppslag, varden } from '@scout/visning-uppslag';
import { type PointerEvent, useRef, useState, useSyncExternalStore } from 'react';
import { Dragrad, Markerna, Spelruta, Utfallet } from '../ovning/delar.tsx';
import { antal, hjulraden, pengarna } from '../ovning/orden.ts';
import { skapaRoulettebord } from '../ovning/roulettebord.ts';
import { entre } from '../texter/spelare/entre.ts';
import { ovning } from '../texter/spelare/ovning.ts';
import type { Sprak } from '../texter/sprak.ts';

const FALT = ['rod', 'svart', 'udda', 'jamnt'] as const;
const NUMMER = Array.from({ length: 37 }, (_, nr) => nr);

/** Medan man satsar syns duken, och när kulan rullar går kameran nära hjulet. På en smal skärm är hjulet alltid nära. */
function vyn(snurrar: boolean) {
  const smal = innerWidth < innerHeight;
  return vyFor(smal || snurrar ? 'hjul' : 'roulette', smal);
}

export function Roulettedel({ sprak }: { sprak: Sprak }) {
  const ord = ovning[sprak];
  const [bord] = useState(() => skapaRoulettebord());
  const lage = useSyncExternalStore(bord.prenumerera, bord.las, bord.las);
  /** Den som drar i hjulet: vinkeln sist och farten, i varv per sekund. */
  const drag = useRef<{ vinkel: number; tid: number; fart: number } | null>(null);
  const las = lage.fas === 'snurrar';

  const vinkeln = (h: PointerEvent): number => {
    const rum = varden.salong();
    const mitt = rum?.plats(rum.hjul.mitt);
    return mitt ? Math.atan2((h.clientY - mitt.y) * 1.7, h.clientX - mitt.x) : 0;
  };
  const pekar = (h: PointerEvent): void => {
    const rum = varden.salong();
    if (!rum || las) return;
    varden.vack();
    if (drag.current) {
      const vinkel = vinkeln(h);
      // Kortaste vägen runt, så att ett varv inte blir ett hopp.
      const steg = Math.atan2(Math.sin(vinkel - drag.current.vinkel), Math.cos(vinkel - drag.current.vinkel));
      const tid = Math.max(1, h.timeStamp - drag.current.tid);
      const fart = -(steg / (2 * Math.PI)) / (tid / 1000);
      drag.current = { vinkel, tid: h.timeStamp, fart: drag.current.fart * 0.6 + fart * 0.4 };
      rum.hjul.knuffa(drag.current.fart);
      return;
    }
    const strale = rum.strale(h.clientX, h.clientY);
    const falt = rum.hjul.traff(strale);
    rum.hjul.peka(falt);
    (h.currentTarget as HTMLElement).style.cursor = falt ? 'pointer' : rum.hjul.traffarHjulet(strale) ? 'grab' : '';
  };
  const slapp = (): void => {
    const fart = Math.abs(drag.current?.fart ?? 0);
    drag.current = null;
    if (fart > 0.12) void bord.snurra();
  };

  return (
    <Uppslag
      niva={2}
      id="roulette"
      spelas
      kort
      rubrik={entre[sprak].roulette.rubrik}
      ingress={entre[sprak].roulette.ingress}
      vy={() => vyn(las)}
      framme={bord.framme}
      motiv={
        lage.netto === null ? null : (
          <div className="absolute inset-x-0 bottom-[7%] flex justify-center">
            <Utfallet vinst={lage.netto > 0}>{pengarna(lage.netto, sprak)}</Utfallet>
          </div>
        )
      }
      motivval={{
        onPointerMove: pekar,
        onPointerDown: (h) => {
          const rum = varden.salong();
          if (!rum || las) return;
          const strale = rum.strale(h.clientX, h.clientY);
          const falt = rum.hjul.traff(strale);
          if (falt) bord.satsa(falt);
          else if (rum.hjul.traffarHjulet(strale)) {
            h.currentTarget.setPointerCapture(h.pointerId);
            drag.current = { vinkel: vinkeln(h), tid: h.timeStamp, fart: 0 };
          }
        },
        onPointerUp: slapp,
        onPointerCancel: slapp,
        onPointerLeave: () => varden.salong()?.hjul.peka(null),
      }}
    >
      <Spelruta sprak={sprak} marker={lage.pase.marker} insats={lage.pase.insats} rad={hjulraden(lage, sprak)} angra={lage.fas === 'satsa' && lage.staplar.length ? bord.angra : undefined}>
        <fieldset aria-label={ord.baccarat.falt} className="grid min-w-0 grid-cols-4 gap-2 sm:grid-cols-[repeat(4,minmax(0,1fr))_minmax(max-content,1.3fr)]">
          {FALT.map((slag) => {
            const lagt = lage.staplar.find(({ satsning }) => satsning.slag === slag)?.belopp;
            return (
              <button key={slag} type="button" disabled={las || lage.marker > lage.pase.marker} data-lagt={lagt ? '' : undefined} onClick={() => bord.satsa({ slag })} className="valfalt">
                {ord.roulette.falt[slag]}
                {lagt ? <small>{antal(lagt, sprak)}</small> : null}
              </button>
            );
          })}
          <select
            aria-label={ord.roulette.nummer}
            disabled={las || lage.marker > lage.pase.marker}
            value=""
            onChange={(h) => bord.satsa({ slag: 'nummer', tal: Number(h.target.value) } satisfies Satsning)}
            className="valfalt col-span-4 sm:col-span-1"
          >
            <option value="">{ord.roulette.nummer}</option>
            {NUMMER.map((nr) => (
              <option key={nr}>{nr}</option>
            ))}
          </select>
        </fieldset>
        <Dragrad las={las} primar={lage.fas === 'slut' ? ord.roulette.igen : ord.roulette.snurra} onPrimar={() => void bord.snurra()}>
          <Markerna sprak={sprak} kvar={Infinity} las={las} vald={lage.marker} onTryck={bord.valj} />
        </Dragrad>
      </Spelruta>
      {lage.senaste.length ? (
        <div>
          <h3 className="mb-2.5 text-base">{ord.roulette.senaste}</h3>
          <ol className="flex flex-wrap gap-1.5">
            {lage.senaste.map((nr, plats) => (
              <li key={`${lage.senaste.length}-${plats}`} data-farg={farg(nr)} className={plats ? 'nummer' : 'nummer animate-landa'}>
                {nr}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </Uppslag>
  );
}
