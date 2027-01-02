'use client';

import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Sprak } from './belopp.ts';
import { Klarikon, Kryss, Varningsikon } from './ikoner.ts';
import { klassnamn } from './klassnamn.ts';
import { Ikonknapp } from './knapp.tsx';
import { type Kvittorad, type Kvittoval, laggTill } from './kvittolista.ts';
import { ord } from './ord.ts';

const Visa = createContext<((kvitto: Kvittoval) => void) | null>(null);

/** Ger funktionen som visar ett kvitto: const visaKvitto = useKvitto(). */
export function useKvitto(): (kvitto: Kvittoval) => void {
  const visa = useContext(Visa);
  if (!visa) throw new Error('useKvitto behöver en Kvittoplats högre upp, i appens layout.');
  return visa;
}

function Kvitto({
  kvitto,
  onSlut,
  onKryss,
  sprak,
}: {
  kvitto: Kvittorad;
  /** När tiden är ute. Samma funktion varje gång, annars börjar tiden om. */
  onSlut: (id: number) => void;
  onKryss: () => void;
  sprak: Sprak;
}) {
  const [pekare, setPekare] = useState(false);
  const [fokus, setFokus] = useState(false);
  const { id, tid, ton, text, rad } = kvitto;
  const vantar = pekare || fokus;
  // Tiden börjar om när man släpper kvittot, så att man hinner läsa klart.
  useEffect(() => {
    if (tid === null || vantar) return undefined;
    const klocka = setTimeout(() => onSlut(id), tid);
    return () => clearTimeout(klocka);
  }, [id, tid, vantar, onSlut]);
  const Ikon = ton === 'fel' ? Varningsikon : Klarikon;
  return (
    <div
      onPointerEnter={() => setPekare(true)}
      onPointerLeave={() => setPekare(false)}
      onPointerCancel={() => setPekare(false)}
      onFocus={() => setFokus(true)}
      onBlur={() => setFokus(false)}
      // Måtten i vw gör att texten får plats på en smal telefon med dubbel textstorlek.
      className={
        'pointer-events-auto flex w-full max-w-md animate-upp-in items-start gap-[min(0.75rem,2.5vw)] rounded-lg border border-skrift/15 ' +
        'py-1 pr-1 pl-[min(1rem,4vw)] shadow-djup glas'
      }
    >
      <span className={klassnamn('mt-3 shrink-0', ton === 'fel' ? 'text-fel' : 'text-godkant')}>
        <Ikon aria-hidden className="size-[min(1.25rem,6vw)]" />
      </span>
      <div className="min-w-0 flex-1 py-2.5 wrap-break-word">
        <p className="text-md font-medium">{text}</p>
        {rad ? <p className="mt-0.5 text-sm text-svag">{rad}</p> : null}
      </div>
      <Ikonknapp namn={ord[sprak].stang} ikon={<Kryss aria-hidden />} onClick={onKryss} className="size-[min(2.75rem,16vw)] min-h-11 min-w-11" />
    </div>
  );
}

/**
 * Platsen för kvitton, en per app och runt sidorna i layouten.
 * Kvittona ligger nederst på skärmen men har sin egen plats sist på sidan, så det går alltid att rulla fram det som ligger bakom dem.
 */
export function Kvittoplats({ children, sprak = 'sv' }: { children: ReactNode; sprak?: Sprak }) {
  const [rader, setRader] = useState<readonly Kvittorad[]>([]);
  const nummer = useRef(0);
  const innan = useRef<EventTarget | null>(null);
  const visa = useCallback((nytt: Kvittoval) => {
    nummer.current += 1;
    const id = nummer.current;
    setRader((lista) => laggTill(lista, nytt, id));
  }, []);
  const taBort = useCallback((id: number) => setRader((lista) => lista.filter((rad) => rad.id !== id)), []);
  return (
    <Visa value={visa}>
      {children}
      {/* Rutan finns alltid, annars läser skärmläsaren inte det första kvittot. Kvittona har ingen egen roll: då skulle de läsas två gånger. */}
      <div
        aria-live="polite"
        onFocus={(handelse) => {
          if (!handelse.currentTarget.contains(handelse.relatedTarget)) innan.current = handelse.relatedTarget;
        }}
        className={
          'pointer-events-none sticky bottom-0 z-30 flex flex-col items-center gap-2 px-[min(1rem,4vw)] pt-2 ' +
          'pb-[max(1rem,env(safe-area-inset-bottom))] empty:p-0'
        }
      >
        {rader.map((kvitto) => (
          <Kvitto
            key={kvitto.id}
            kvitto={kvitto}
            sprak={sprak}
            onSlut={taBort}
            onKryss={() => {
              // Krysset försvinner, så fokus går tillbaka dit det var innan.
              if (innan.current instanceof HTMLElement && innan.current.isConnected) innan.current.focus();
              taBort(kvitto.id);
            }}
          />
        ))}
      </div>
    </Visa>
  );
}
