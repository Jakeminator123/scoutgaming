'use client';

import { Knapp, Marke } from '@scout/visning-utseende';
import { PilNer } from '@scout/visning-utseende/ikoner';
import { useId, useState } from 'react';
import { graStudio as ord, ledtext, vagtext } from '../../../texter/gra-studio.ts';
import { rutnamn } from '../../../texter/kartan.ts';
import type { Handlage, Handled, Handrad, Handval } from './handtyper.ts';
import { vagnamn } from './kortval.ts';

/** Så många rader visas innan man ber om alla. Ett fullt bord har många fler. */
const NYASTE = 6;

/** Samma handling och samma mål som i valet: ett fält som saknas är inte samma sak som hand 1. */
const passar = ({ handling, mal }: Handled) => (rad: Handrad): boolean =>
  rad.handling === handling && (['plats', 'hand', 'kort', 'riktning'] as const).every((falt) => rad.mal[falt] === mal[falt]);

type Bortval = { rader: readonly Handrad[]; bort: Handval['bort']; onBort: (bort: Handval['bort']) => void };
/** Sant när en filmdealer delar korten. */
type Film = { medFilm: boolean };

/** Rörelserna som passar ledet. Ett bortval gäller nästa gång och bara i fliken. */
function Rorelserna({ led, rader, bort, onBort }: Bortval & { led: Handled }) {
  const valbara = rader.filter(passar(led));
  if (valbara.length === 0) return <p className="text-base text-svag">{ord.ingenRorelse}</p>;
  const byt = (fil: string): void => {
    const nya = new Set(bort);
    if (!nya.delete(fil)) nya.add(fil);
    onBort(nya);
  };
  return (
    <>
      <ul className="flex flex-col gap-2">
        {valbara.map(({ fil, fran, till }) => {
          const namn = vagtext(vagnamn(led, { fran: fran.namn, till: till.namn }));
          const atgard = bort.has(fil) ? ord.taMed : ord.valjBort;
          return (
            <li key={fil} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="flex min-w-0 flex-wrap items-center gap-2 text-base wrap-break-word">
                <span className={bort.has(fil) ? 'text-svag line-through' : undefined}>{namn}</span>
                {fil === led.fil ? <Marke>{ord.anvandes}</Marke> : null}
              </span>
              <Knapp aria-label={`${atgard}: ${namn}`} onClick={() => byt(fil)}>
                {atgard}
              </Knapp>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-svag">{ord.bortRad}</p>
    </>
  );
}

function Ledrad({ led, medFilm, oppen, onOppna, onFokus, ...bortval }: Bortval & Film & { led: Handled; oppen: boolean; onOppna: () => void; onFokus: () => void }) {
  const id = useId();
  return (
    <li className="rounded-lg border border-linje bg-yta">
      <button
        type="button"
        aria-expanded={oppen}
        aria-controls={oppen ? id : undefined}
        onClick={onOppna}
        onFocus={onFokus}
        className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left text-base transition-colors duration-150 hover:bg-upphojd"
      >
        <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-4 wrap-break-word">
          <span>{rutnamn(led)}</span>
          <span className="text-svag">{ledtext(led, medFilm)}</span>
        </span>
        <PilNer aria-hidden className={`size-4 shrink-0 text-svag ${oppen ? 'rotate-180' : ''}`} />
      </button>
      {oppen ? (
        <div id={id} className="flex flex-col gap-3 border-t border-linje p-3">
          <Rorelserna led={led} {...bortval} />
        </div>
      ) : null}
    </li>
  );
}

/** Rundan led för led, det nyaste överst, och sist hur det gick på varje plats. Utfallet är serverns, aldrig ett belopp. */
export function Rundan({ lage: { led, utfall }, ...bortval }: Bortval & Film & { lage: Handlage }) {
  const [alla, setAlla] = useState(false);
  /** Ledets nummer från rundans början, så att raden är densamma när nya kommer överst. */
  const [oppen, setOppen] = useState<number | null>(null);
  /** Raden som senast hade fokus. Den och den öppna är kvar när nyare kommer, för annars försvinner de för den som läser dem. */
  const [senast, setSenast] = useState<number | null>(null);
  const raderna = led.map((ett, nr) => ({ ett, nr })).toReversed();
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div>
        <h2 className="text-lg">{ord.rundan.rubrik}</h2>
        <p className="mt-1 text-base text-svag">{led.length === 0 ? ord.rundan.tom : ord.rundan.rad}</p>
      </div>
      {led.length > 0 ? (
        <ol className="flex flex-col gap-2">
          {raderna.filter(({ nr }, plats) => alla || plats < NYASTE || nr === oppen || nr === senast).map(({ ett, nr }) => (
            <Ledrad
              key={nr}
              led={ett}
              oppen={nr === oppen}
              onOppna={() => setOppen(nr === oppen ? null : nr)}
              onFokus={() => setSenast(nr)}
              {...bortval}
            />
          ))}
        </ol>
      ) : null}
      {led.length > NYASTE ? (
        <Knapp className="self-start" aria-expanded={alla} onClick={() => setAlla(!alla)}>
          {alla ? ord.farreRader : ord.helaRundan(led.length)}
        </Knapp>
      ) : null}
      {utfall.length > 0 ? (
        <div>
          <h3 className="text-base font-medium">{ord.utfallet}</h3>
          <ul className="mt-1 text-base">
            {utfall.map(({ plats, utfall: hur }, nr) => (
              // En plats som har delat sin hand har flera.
              <li key={nr}>{ord.platsensUtfall(plats, hur)}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
