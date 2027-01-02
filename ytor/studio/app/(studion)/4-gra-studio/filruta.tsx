'use client';

import { Knapp } from '@scout/visning-utseende';
import { Klarikon, Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type ReactNode, useEffect, useId, useRef } from 'react';

type Ord = { readonly [namn in 'rubrik' | 'rad' | 'stannar' | 'valj' | 'vantar' | 'laser' | 'avbryt' | 'taBort']: string };

export type Filval = { harScen: boolean; onValj: (fil: File) => void; onAvbryt: () => void; onTaBort: () => void };

/** Filens namn och beskedet. `ton` säger hur det gick. */
export function Besked({ filnamn, ton, mening, children }: { filnamn: string; ton: 'bra' | 'varning' | 'fel'; mening: string; children: ReactNode }) {
  const Ikon = ton === 'bra' ? Klarikon : Varningsikon;
  return (
    <div className="flex min-w-0 flex-col gap-2 text-base text-pretty">
      <p className="text-svag wrap-anywhere">{filnamn}</p>
      <p className="flex min-w-0 items-start gap-2 text-md font-medium">
        <Ikon aria-hidden className={klassnamn('mt-0.5 size-5 shrink-0', { bra: 'text-godkant', varning: 'text-varning', fel: 'text-fel' }[ton])} />
        <span className="min-w-0">{mening}</span>
      </p>
      {children}
    </div>
  );
}

export function Brister({ rubrik, rader }: { rubrik: string; rader: readonly string[] }) {
  if (rader.length === 0) return null;
  return (
    <div>
      <p>{rubrik}</p>
      <ul className="mt-1 list-disc pl-5">
        {rader.map((rad) => (
          <li key={rad}>{rad}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Rutan där en egen fil väljs, för dockan och för bordet: knapparna, och `svar` i ytan som läses upp. Filen läses bara här i fliken.
 * Allt läge kommer utifrån, så att proven kan rita varje besked. `data` är det som klickprovet läser.
 */
export function Filruta(
  { ord, data, laser, framme, svar, harScen, onValj, onAvbryt, onTaBort, children }: Filval & {
    ord: Ord; data: Readonly<Record<`data-${string}`, string>>; laser: boolean; framme: boolean; svar: ReactNode; children?: ReactNode;
  },
) {
  const rubrik = useId();
  const valjare = useRef<HTMLInputElement>(null);
  const knappen = useRef<HTMLButtonElement>(null);
  /** Avbryt eller Ta bort, när den har haft fokus. */
  const senast = useRef<Element | null>(null);
  const minnsFokus = ({ target }: { target: Element }) => {
    senast.current = target;
  };
  useEffect(() => {
    // Knappen försvinner när den har gjort sitt, och fokus hade annars gått till sidans början.
    if (!senast.current || senast.current.isConnected) return;
    senast.current = null;
    if (document.activeElement === document.body) knappen.current?.focus({ preventScroll: true });
  });
  return (
    // Allt läge skrivs i samma rendering, så att den som läser sidan aldrig ser det ena utan det andra.
    <section
      aria-labelledby={rubrik}
      {...data}
      data-laser={laser}
      className="flex min-w-0 flex-col gap-4"
    >
      <div>
        <h3 id={rubrik} className="text-lg">
          {ord.rubrik}
        </h3>
        <p className="mt-1 text-base text-svag">{ord.rad}</p>
        <p className="mt-1 text-sm text-svag">{ord.stannar}</p>
      </div>
      <input
        ref={valjare}
        type="file"
        hidden
        accept=".glb,model/gltf-binary"
        onChange={({ target }) => {
          const fil = target.files?.[0];
          // Annars går samma fil inte att välja igen.
          target.value = '';
          if (fil) onValj(fil);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Knapp ref={knappen} disabled={!harScen} onClick={() => valjare.current?.click()}>
          {ord.valj}
        </Knapp>
        {laser ? (
          <Knapp onFocus={minnsFokus} onClick={onAvbryt}>
            {ord.avbryt}
          </Knapp>
        ) : null}
        {framme && !laser ? (
          <Knapp slag="tyst" onFocus={minnsFokus} onClick={onTaBort}>
            {ord.taBort}
          </Knapp>
        ) : null}
      </div>
      {/* Finns från början, så att skärmläsaren läser det som kommer. */}
      <div aria-live="polite" className="min-w-0 empty:absolute">
        {laser ? <p className="text-base text-svag">{ord.laser}</p> : svar ? svar : harScen ? null : <p className="text-base text-svag">{ord.vantar}</p>}
      </div>
      {laser ? null : children}
    </section>
  );
}
