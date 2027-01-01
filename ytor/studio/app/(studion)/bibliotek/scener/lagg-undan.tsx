'use client';

import { Bekrafta, Knapp } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { useRouter } from 'next/navigation';
import { createContext, type ReactNode, useContext, useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { scener as ord } from '../../../../texter/scener.ts';
import { bytLage, type Lagesfel } from './lagesbyte.ts';

/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};

const Beratta = createContext<(besked: string | null) => void>(() => {});

/**
 * Runt korten: raden som säger vad som hände. Kortet flyttar till den andra listan, och knappen som hade fokus försvinner. Då får
 * raden fokus. `undanlagda` är antalet, som ändras när sidan är omläst.
 */
export function Beskedet({ undanlagda, children }: { undanlagda: number; children: ReactNode }) {
  const [besked, setBesked] = useState<string | null>(null);
  const rad = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    if (besked !== null && document.activeElement === document.body) rad.current?.focus();
  }, [besked, undanlagda]);
  return (
    <Beratta value={setBesked}>
      {/* Finns från början, så att skärmläsaren läser det som kommer. Tom tar den ingen plats. */}
      <output ref={rad} tabIndex={-1} className="block text-md text-pretty wrap-anywhere text-godkant empty:absolute">
        {besked}
      </output>
      {children}
    </Beratta>
  );
}

/** Lägg undan eller Ta tillbaka. En utlagd scen frågar först, för då försvinner den ur bolagens val. */
export function LaggUndan({ id, namn, undanlagd, utlagd }: { id: string; namn: string; undanlagd: boolean; utlagd: boolean }) {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const router = useRouter();
  const beratta = useContext(Beratta);
  const [fragar, setFragar] = useState(false);
  const [skickar, setSkickar] = useState(false);
  const [laserOm, lasOm] = useTransition();
  const [fel, setFel] = useState<Lagesfel | null>(null);

  const byt = async () => {
    setFel(null);
    beratta(null);
    setSkickar(true);
    const felet = await bytLage(id, !undanlagd);
    setSkickar(false);
    if (felet !== null) return setFel(felet);
    setFragar(false);
    beratta(undanlagd ? ord.tillbaka(namn) : ord.undan(namn));
    lasOm(() => router.refresh());
  };
  const tryck = () => {
    if (undanlagd || !utlagd) return void byt();
    setFel(null);
    setFragar(true);
  };

  return (
    <>
      <Knapp slag="tyst" disabled={!levande} laddar={(skickar && !fragar) || laserOm} onClick={tryck}>
        <span>
          {undanlagd ? ord.taTillbaka : ord.laggUndan}
          <span className="sr-only"> {namn}</span>
        </span>
      </Knapp>
      {fel === null || fragar ? null : (
        <p role="alert" className="flex basis-full items-start gap-2 text-base text-pretty text-fel">
          <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0">{ord.fel[fel]}</span>
        </p>
      )}
      <Bekrafta
        oppen={fragar}
        rubrik={ord.fraga(namn)}
        foljder={ord.foljder}
        knapp={ord.laggUndan}
        arbetar={skickar}
        fel={fel === null ? undefined : ord.fel[fel]}
        onJa={() => void byt()}
        onAvbryt={() => {
          setFel(null);
          setFragar(false);
        }}
      />
    </>
  );
}
