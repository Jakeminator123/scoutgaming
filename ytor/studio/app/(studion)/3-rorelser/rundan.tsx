import type { Stadium } from '@scout/spel-blackjack/kontrakt/handlingar';
import { Sektion } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { kartan as ord } from '../../../texter/kartan.ts';
import { type Ruta, type Stadiesumma, summan, summera, type Urval } from './karta.ts';

/** Ett stadium utan krav är inte klart och inte tomt: det krävs inte. */
function radenFor({ finns, av }: Stadiesumma, bara: Urval['bara']) {
  if (av > 0) return { syns: ord.finnsAv(finns, av), lases: ord.finnsAvUpplast(finns, av) };
  const text = bara === 'kravs' ? ord.kravsInte : ord.tomt;
  return { syns: text, lases: text };
}

type Val = { rutor: readonly Ruta[]; urval: Urval; valt: Stadium; onByt: (stadium: Stadium) => void };

/** Hela summan överst, och en knapp för varje stadium från vila till avslut. Siffrorna kommer bara ur summera. */
export function Rundan({ rutor, urval, valt, onByt }: Val) {
  const summor = summera(rutor, urval);
  const hela = summan(summor);
  const allt = summan(summera(rutor, { ...urval, bara: 'allt' }));
  return (
    <Sektion rubrik={ord.rundan} rad={ord.delas}>
      <div className="mb-5 flex flex-wrap items-end gap-x-6 gap-y-2">
        <p data-summan data-finns={hela.finns} data-av={hela.av}>
          <span className="block font-rubrik text-nyckeltal font-medium tracking-[-0.02em] whitespace-nowrap">{ord.finnsAv(hela.finns, hela.av)}</span>
          <span className="mt-1.5 block text-base text-svag">
            {ord.helaRundan}: {ord.bara[urval.bara].toLowerCase()}
          </span>
        </p>
        {urval.bara === 'kravs' ? <p className="text-base text-svag">{ord.resten(allt.av - allt.finns - (hela.av - hela.finns))}</p> : null}
      </div>
      <ol aria-label={ord.rundan} className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,5.5rem),1fr))] gap-1.5">
        {summor.map((summa) => {
          const { syns, lases } = radenFor(summa, urval.bara);
          const { stadium, finns, av } = summa;
          return (
            <li key={stadium} className="grid min-w-0">
              <button
                type="button"
                data-stadium={stadium}
                data-finns={finns}
                data-av={av}
                aria-pressed={stadium === valt}
                aria-label={`${ord.stadier[stadium]}, ${lases}`}
                onClick={() => onByt(stadium)}
                className={
                  'flex min-h-16 min-w-0 flex-col justify-between gap-1 rounded-md border border-faltkant bg-dampad p-2 text-left ' +
                  'transition-colors duration-150 hover:bg-upphojd aria-pressed:border-accent aria-pressed:bg-accent/10'
                }
              >
                <span className="max-w-full text-sm leading-tight font-medium wrap-break-word">{ord.stadier[stadium]}</span>
                <span className={klassnamn('text-xs', av > 0 && 'font-tal', urval.bara === 'kravs' && finns < av ? 'text-varning' : 'text-svag')}>{syns}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </Sektion>
  );
}
