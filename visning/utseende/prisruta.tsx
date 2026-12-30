'use client';

import { type ReactNode, useId, useState } from 'react';
import { usd } from './belopp.ts';
import { Varningsikon } from './ikoner.ts';
import { Knapp } from './knapp.tsx';
import { Kort } from './kort.tsx';
import { avtryck, koplage, type Kopval, type Prisuppgifter } from './prisrutelage.ts';

/**
 * Vad ett köp kostar, ett ja och en knapp. Samma ruta för alla köp, och utan kop bara priset.
 * Ett ja gäller exakt den plan och det som visas, och ett köp: ändras något av det faller krysset, och efter ett tryck på knappen krävs ett nytt.
 */
export function Prisruta({ pris, kop, className }: { pris: Prisuppgifter; kop?: Kopval; className?: string }) {
  const { vantat, hogst, kvar, rader, prislista } = pris;
  return (
    <Kort className={className}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <p className="text-sm text-svag">{vantat.namn}</p>
            <p className="font-rubrik text-nyckeltal font-medium tracking-[-0.035em] wrap-break-word">{usd(vantat.cent)}</p>
            <Liten>{vantat.liten}</Liten>
          </div>
          <div className="min-w-0">
            <p className="text-sm text-svag">{hogst.namn}</p>
            <p className="font-rubrik text-xl font-medium wrap-break-word">{usd(hogst.cent)}</p>
            <Liten>{hogst.liten}</Liten>
          </div>
        </div>
        <div>
          <dl className="divide-y divide-linje border-y border-linje text-md">
            {rader.map(({ namn, varde }) => (
              <Rad key={namn} namn={namn}>
                {varde}
              </Rad>
            ))}
            <Rad namn={kvar.namn}>
              {usd(kvar.cent)}
              <Liten>{kvar.liten}</Liten>
            </Rad>
          </dl>
          <p className="mt-2 text-xs text-svag">{prislista}</p>
        </div>
        {kop ? <Kopdel pris={pris} kop={kop} /> : null}
      </div>
    </Kort>
  );
}

function Liten({ children }: { children?: string }) {
  return children ? <span className="mt-1 block text-xs text-svag">{children}</span> : null;
}

function Rad({ namn, children }: { namn: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 py-2.5">
      <dt className="text-svag">{namn}</dt>
      <dd className="min-w-0 wrap-break-word">{children}</dd>
    </div>
  );
}

function Kopdel({ pris, kop }: { pris: Prisuppgifter; kop: Kopval }) {
  const skal = useId();
  const [jaFor, godkann] = useState<string | null>(null);
  const visas = avtryck(pris, kop);
  // Ett ja som har fallit kommer inte tillbaka, inte ens om priset gör det.
  if (jaFor !== null && jaFor !== visas) godkann(null);
  if ('avstangt' in kop) return <p className="text-md text-svag">{kop.avstangt}</p>;

  const lage = koplage(pris, kop, jaFor);
  return (
    <>
      <label
        className={
          'flex min-h-14 cursor-pointer items-center gap-4 rounded-lg border border-faltkant bg-dampad px-4 py-3 transition-colors duration-150 ' +
          'not-has-disabled:hover:bg-upphojd has-checked:border-accent has-disabled:cursor-not-allowed has-disabled:opacity-60'
        }
      >
        <input
          type="checkbox"
          checked={lage.kryssat}
          disabled={lage.kryssLast}
          onChange={(handelse) => godkann(handelse.target.checked ? visas : null)}
          className="size-6 shrink-0 cursor-[inherit] accent-accent"
        />
        <span className="min-w-0 text-md font-medium wrap-break-word">{kop.ja}</span>
      </label>
      {kop.last ? (
        <p id={skal} className="flex items-start gap-1.5 text-base text-varning">
          <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 wrap-break-word">{kop.last}</span>
        </p>
      ) : null}
      <Knapp
        slag="primar"
        storlek="stor"
        className="w-full"
        laddar={kop.laddar}
        disabled={lage.knappLast}
        aria-describedby={kop.last ? skal : undefined}
        onClick={() => {
          // Först, så att nästa köp kräver ett nytt ja också om det här går fel.
          godkann(null);
          kop.onKop();
        }}
      >
        {kop.knapp}
      </Knapp>
    </>
  );
}
