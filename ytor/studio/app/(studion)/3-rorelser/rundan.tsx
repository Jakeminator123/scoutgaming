import type { Stadium } from '@scout/spel-blackjack/kontrakt/handlingar';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { CSSProperties, ReactNode } from 'react';
import { kartan as ord } from '../../../texter/kartan.ts';
import { type Ruta, type Stadiesumma, summan, summera, type Urval } from './karta.ts';

/** Ett stadium utan krav är inte klart och inte tomt: det krävs inte. */
function radenFor({ finns, av }: Stadiesumma, bara: Urval['bara']) {
  if (av > 0) return { syns: ord.finnsAv(finns, av), lases: ord.finnsAvUpplast(finns, av) };
  const text = bara === 'kravs' ? ord.kravsInte : ord.tomt;
  return { syns: text, lases: text };
}

type Val = { rutor: readonly Ruta[]; urval: Urval; valt: Stadium; onByt: (stadium: Stadium) => void; children: ReactNode };

/**
 * Hela summan överst, och rundan som en tidslinje från vila till avslut, ett stadium i taget. Strecket är fyllt så långt som klippen
 * räcker. På en smal skärm rullar linjen i sidled. Siffrorna kommer bara ur summera. Barnen är valen av vad som räknas.
 */
export function Rundan({ rutor, urval, valt, onByt, children }: Val) {
  const summor = summera(rutor, urval);
  const hela = summan(summor);
  const allt = summan(summera(rutor, { ...urval, bara: 'allt' }));
  return (
    <section className="min-w-0">
      <h2 className="sr-only">{ord.rundan}</h2>
      <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-7">
        <div className="min-w-0">
          <p data-summan data-finns={hela.finns} data-av={hela.av}>
            <span className="block font-rubrik text-nyckeltal font-medium tracking-[-0.02em] whitespace-nowrap">{ord.finnsAv(hela.finns, hela.av)}</span>
            <span className="mt-2 block text-md text-svag">
              {ord.helaRundan}: {ord.bara[urval.bara].toLowerCase()}
            </span>
          </p>
          {urval.bara === 'kravs' ? <p className="mt-1 text-md text-svag">{ord.resten(allt.av - allt.finns - (hela.av - hela.finns))}</p> : null}
        </div>
        {children}
      </div>
      <ol aria-label={ord.rundan} className="-mx-kant mt-10 flex gap-1.5 overflow-x-auto overscroll-x-contain scroll-px-kant px-kant pb-2 [scrollbar-width:none]">
        {summor.map((summa) => {
          const { syns, lases } = radenFor(summa, urval.bara);
          const { stadium, finns, av } = summa;
          const saknas = urval.bara === 'kravs' && finns < av;
          return (
            <li key={stadium} className="streck flex min-w-22 flex-1 shrink-0" style={{ '--andel': av > 0 ? finns / av : 0 } as CSSProperties}>
              <button
                type="button"
                data-stadium={stadium}
                data-finns={finns}
                data-av={av}
                aria-pressed={stadium === valt}
                aria-label={`${ord.stadier[stadium]}, ${lases}`}
                onClick={() => onByt(stadium)}
                className={
                  'group mt-1.5 flex min-h-16 w-full min-w-0 cursor-pointer flex-col gap-1 rounded-sm border border-transparent px-2 py-2.5 text-left text-svag transition-colors duration-200 ' +
                  'hover:text-skrift aria-pressed:bg-skrift/10 aria-pressed:text-skrift'
                }
              >
                <span className="max-w-full text-md leading-snug font-medium wrap-break-word">{ord.stadier[stadium]}</span>
                <span className={klassnamn('text-sm', av > 0 && 'font-tal', saknas ? 'text-varning' : 'text-svag')}>{syns}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-base text-svag">{ord.delas}</p>
    </section>
  );
}
