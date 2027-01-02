'use client';

import { Knapp, Lankknapp, Marke } from '@scout/visning-utseende';
import { PilNer } from '@scout/visning-utseende/ikoner';
import { useId, useState } from 'react';
import { farValjas } from '../../../delar/klippforsok.ts';
import { Klippval } from '../../../delar/klippval.tsx';
import type { Dealerkarta } from '../../../klippvalsrutter.ts';
import { studioadress } from '../../../steg.ts';
import { graStudio as ord, ledtext, vagtext } from '../../../texter/gra-studio.ts';
import { rutnamn } from '../../../texter/kartan.ts';
import type { Handlage, Handled, Handrad } from './handtyper.ts';
import { vagnamn } from './kortval.ts';
import { ledkorten, type Ledkort, passar, spelarListans } from './ledklipp.ts';

/** Så många rader visas innan man ber om alla. Ett fullt bord har många fler. */
const NYASTE = 6;

type Dealerns = {
  /** Raderna som handen valde bland. */
  rader: readonly Handrad[];
  /** Dealerns sparade val. Null när hon inte är inlagd, och då finns inget att spara på. */
  karta: Dealerkarta | null;
  /** Sant när en filmdealer delar korten. */
  medFilm: boolean;
};

/** Kortets namn, och vilket av ledets kort som spelades. */
const Kortnamn = ({ led, fran, till, anvandes }: { led: Handled; fran: string; till: string; anvandes: boolean }) => (
  <p className="flex min-w-0 flex-wrap items-center gap-2 text-base wrap-break-word">
    {vagtext(vagnamn(led, { fran, till }))}
    {anvandes ? <Marke>{ord.anvandes}</Marke> : null}
  </p>
);

/** Kortets klipp med de tre valen. Ett klipp som inte är godkänt godkänns på kartan, där det också går att se vad det är. */
function Kortets({ dealerId, rader }: { dealerId: string; rader: Ledkort['rader'] }) {
  if (rader.length === 0) return <p className="text-base text-svag">{ord.kortetInteInlagt}</p>;
  return (
    <>
      <Klippval dealerId={dealerId} rader={rader} />
      {rader.every(farValjas) ? null : (
        <Lankknapp className="self-start" href={`${studioadress('/3-rorelser')}?${new URLSearchParams({ dealer: dealerId })}`}>{ord.godkannPaKartan}</Lankknapp>
      )}
      {spelarListans(rader) ? <p className="text-base text-svag">{ord.spelarListans}</p> : null}
    </>
  );
}

/** Ledets klipp. Valet sparas på dealern, samma som på kartan, och ändrar aldrig handen som redan spelas. */
function Klippen({ led, rader, karta, medFilm }: Dealerns & { led: Handled }) {
  const spelat = rader.find(({ fil }) => fil === led.fil);
  const korten = ledkorten(led, spelat, karta?.rader ?? []);
  const medVal = korten.some((kort) => kort.rader.length > 0);
  const underst = karta === null ? ord.inteInlagd : medVal ? (medFilm ? ord.valetFilm : ord.valetGaller) : ord.ledetInteInlagt;
  return (
    <>
      {korten.length > 0 ? (
        <ul className="flex flex-col gap-4">
          {korten.map((kort) => (
            <li key={`${kort.fran} ${kort.till}`} className="flex min-w-0 flex-col gap-2">
              <Kortnamn led={led} fran={kort.fran} till={kort.till} anvandes={spelat?.fran.namn === kort.fran && spelat.till.namn === kort.till} />
              {karta && medVal ? <Kortets dealerId={karta.dealer.id} rader={kort.rader} /> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-base text-svag">{medVal || rader.some(passar(led)) ? underst : ord.ingenRorelse}</p>
    </>
  );
}

function Ledrad({ led, oppen, onOppna, onFokus, ...dealerns }: Dealerns & { led: Handled; oppen: boolean; onOppna: () => void; onFokus: () => void }) {
  const id = useId();
  return (
    <li className="border-b border-linje">
      <button
        type="button"
        aria-expanded={oppen}
        aria-controls={oppen ? id : undefined}
        onClick={onOppna}
        onFocus={onFokus}
        className="group flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-sm border border-transparent py-2 text-left text-base"
      >
        <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-4 wrap-break-word">
          <span>{rutnamn(led)}</span>
          <span className="text-svag">{ledtext(led, dealerns.medFilm)}</span>
        </span>
        <PilNer
          aria-hidden
          className={`size-4 shrink-0 text-svag transition-[rotate,color] duration-300 ease-mjuk group-hover:text-skrift ${oppen ? 'rotate-180' : ''}`}
        />
      </button>
      {oppen ? (
        <div id={id} className="flex animate-upp-in flex-col gap-3 pt-1 pb-5">
          <Klippen led={led} {...dealerns} />
        </div>
      ) : null}
    </li>
  );
}

/** Rundan led för led, det nyaste överst, och sist hur det gick på varje plats. Utfallet är serverns, aldrig ett belopp. */
export function Rundan({ lage: { led, utfall }, ...dealerns }: Dealerns & { lage: Handlage }) {
  const [alla, setAlla] = useState(false);
  /** Ledets nummer från rundans början, så att raden är densamma när nya kommer överst. */
  const [oppen, setOppen] = useState<number | null>(null);
  /** Raden som senast hade fokus. Den och den öppna är kvar när nyare kommer, för annars försvinner de för den som läser dem. */
  const [senast, setSenast] = useState<number | null>(null);
  const raderna = led.map((ett, nr) => ({ ett, nr })).toReversed();
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div>
        <h3 className="text-lg">{ord.rundan.rubrik}</h3>
        <p className="mt-1 text-base text-svag">{led.length === 0 ? ord.rundan.tom : ord.rundan.rad}</p>
      </div>
      {led.length > 0 ? (
        <ol className="border-t border-linje">
          {raderna.filter(({ nr }, plats) => alla || plats < NYASTE || nr === oppen || nr === senast).map(({ ett, nr }) => (
            <Ledrad
              key={nr}
              led={ett}
              oppen={nr === oppen}
              onOppna={() => setOppen(nr === oppen ? null : nr)}
              onFokus={() => setSenast(nr)}
              {...dealerns}
            />
          ))}
        </ol>
      ) : null}
      {led.length > NYASTE ? (
        <Knapp slag="tyst" className="-ml-5 self-start" aria-expanded={alla} onClick={() => setAlla(!alla)}>
          {alla ? ord.farreRader : ord.helaRundan(led.length)}
        </Knapp>
      ) : null}
      {utfall.length > 0 ? (
        <div>
          <h4 className="text-base font-medium">{ord.utfallet}</h4>
          <ul className="mt-1 text-base text-svag">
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
