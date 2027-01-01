'use client';

import { Knapp } from '@scout/visning-utseende';
import { Klarikon, Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { useEffect, useId, useRef } from 'react';
import { egenDocka as ord } from '../../../texter/gra-studio.ts';
import type { Egenlage, Egetsvar } from './egen-docka.ts';
import { Utfallt } from './utfallt.tsx';

/** Vad dockan gör vid bordet, eller varför filen inte gick att öppna. */
function forklaring({ besked, skal, still }: Egetsvar): string | null {
  if (besked === 'oppnas-inte') return skal && ord.skal[skal];
  return besked === 'delar' && still ? ord.still[still] : ord.gor[besked];
}

function Svaret({ svar, framme }: { svar: Egetsvar; framme: boolean }) {
  const { filnamn, besked, saknas } = svar;
  const nekad = besked === 'oppnas-inte';
  const Ikon = besked === 'delar' ? Klarikon : Varningsikon;
  return (
    <div className="flex min-w-0 flex-col gap-2 text-base text-pretty">
      <p className="text-svag wrap-anywhere">{filnamn}</p>
      <p className="flex min-w-0 items-start gap-2 text-md font-medium">
        <Ikon aria-hidden className={klassnamn('mt-0.5 size-5 shrink-0', besked === 'delar' ? 'text-godkant' : nekad ? 'text-fel' : 'text-varning')} />
        <span className="min-w-0">{ord.besked[besked]}</span>
      </p>
      <p>{forklaring(svar)}</p>
      {saknas.length > 0 ? (
        <div>
          <p>{ord.saknas}</p>
          <ul className="mt-1 list-disc pl-5">
            {saknas.map((del) => (
              <li key={del}>{ord.delar[del]}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {nekad ? <p>{framme ? ord.kvar : ord.vanligKvar}</p> : null}
    </div>
  );
}

function Matten({ svar: { matt, hojd }, bilderPerSekund }: { svar: Egetsvar; bilderPerSekund: number | null }) {
  if (!matt) return null;
  const rader: readonly (readonly [string, string])[] = [
    [ord.matten.storlek, ord.mb(matt.byte)],
    [ord.matten.trianglar, ord.antal(matt.trianglar)],
    ...(hojd === null ? [] : [[ord.matten.hojd, ord.meter(hojd)] as const]),
    [ord.matten.leder, ord.antal(matt.leder)],
    [ord.matten.rorelser, ord.antal(matt.rorelser)],
    [ord.matten.takt, bilderPerSekund === null ? ord.ingenTakt : ord.antal(bilderPerSekund)],
  ];
  return (
    <Utfallt namn={ord.mer}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-base">
        {rader.map(([namn, varde]) => (
          <div key={namn} className="contents">
            <dt className="text-svag">{namn}</dt>
            <dd className="tabular-nums">{varde}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-svag">{ord.tung}</p>
    </Utfallt>
  );
}

type Provas = {
  lage: Egenlage;
  /** Null tills något har rört sig. */
  bilderPerSekund: number | null;
  harScen: boolean;
  onValj: (fil: File) => void;
  onAvbryt: () => void;
  onTaBort: () => void;
};

/** Rutan för en egen docka. Filen läses bara här i fliken. Allt läge kommer utifrån, så att proven kan rita varje besked. */
export function ProvaDocka({ lage: { laser, svar, framme }, bilderPerSekund, harScen, onValj, onAvbryt, onTaBort }: Provas) {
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
      data-egen={svar?.besked ?? ''}
      data-framme={framme ? 'egen' : 'vanlig'}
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
        {laser ? <p className="text-base text-svag">{ord.laser}</p> : svar ? <Svaret svar={svar} framme={framme} /> : harScen ? null : <p className="text-base text-svag">{ord.vantar}</p>}
      </div>
      {svar && !laser ? <Matten svar={svar} bilderPerSekund={bilderPerSekund} /> : null}
    </section>
  );
}
