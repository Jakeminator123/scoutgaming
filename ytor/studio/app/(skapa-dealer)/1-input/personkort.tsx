'use client';

import type { Personkort as Person } from '@scout/innehall-personer/format';
import { SAMTYCKESTEXT } from '@scout/innehall-personer/samtyckestext';
import { Dialog, Knapp, Kort, Marke } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { useEffect, useId, useRef, useState } from 'react';
import { personer as ord } from '../../../texter/personer.ts';
import { type Personfel, skapaSamtycke } from './personforsok.ts';
import { arUtkast, kortvisning } from './personlage.ts';

/**
 * Ett kort per person, i ett enda läge. levande är falskt tills sidans kod är igång, och då är knapparna låsta. onLamnat läser om
 * listan när samtycket är sparat.
 */
export function Personkort({ person, levande, onLamnat }: { person: Person; levande: boolean; onLamnat(): void }) {
  const id = useId();
  const [sparat, setSparat] = useState(false);
  const besked = useRef<HTMLOutputElement>(null);
  const { ton, ord: laget, lasTexten, last, rad } = kortvisning(person.lage);

  // Läs texten försvinner när kortet byter läge, och fokus med den.
  useEffect(() => {
    if (sparat && document.activeElement === document.body) besked.current?.focus();
  }, [sparat, person.lage]);

  return (
    <Kort className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <h3 id={`${id}-namn`} className="min-w-0 text-lg wrap-anywhere">
          {person.namn ?? ord.utanNamn}
        </h3>
        <Marke ton={ton}>{laget}</Marke>
      </div>
      {/* Ovanför knapparna, så att det syns där man tryckte. Finns från början, så att skärmläsaren läser det som kommer. */}
      <output ref={besked} tabIndex={-1} className="text-base text-pretty text-godkant empty:absolute">
        {sparat ? (arUtkast ? ord.texten.sparatUtkast : ord.texten.sparat) : null}
      </output>
      {last === null ? (
        <p className="text-base text-pretty text-svag">{rad}</p>
      ) : (
        <div className="mt-auto flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {lasTexten ? (
              <Lastext
                person={person.id}
                beskrivs={`${id}-namn`}
                levande={levande}
                onOppna={() => setSparat(false)}
                onLamnat={() => {
                  setSparat(true);
                  onLamnat();
                }}
              />
            ) : null}
            <Knapp disabled aria-describedby={`${id}-namn ${id}-last`}>
              {ord.taEmot.knapp}
            </Knapp>
          </div>
          <p id={`${id}-last`} className="text-sm text-pretty text-svag">
            {last}
          </p>
        </div>
      )}
    </Kort>
  );
}

/** Knappen Läs texten, och rutan där personen läser och samtycket lämnas. */
function Lastext({ person, beskrivs, levande, onOppna, onLamnat }: {
  person: string;
  beskrivs: string;
  levande: boolean;
  onOppna(): void;
  onLamnat(): void;
}) {
  const [oppen, setOppen] = useState(false);
  const [laddar, setLaddar] = useState(false);
  const [fel, setFel] = useState<Personfel | null>(null);
  const [lamna] = useState(() => skapaSamtycke(person));

  const lamnat = async () => {
    setFel(null);
    setLaddar(true);
    const utfall = await lamna();
    if (utfall.lage === 'pagar') return;
    setLaddar(false);
    if (utfall.lage === 'fel') return setFel(utfall.fel);
    setOppen(false);
    onLamnat();
  };

  return (
    <>
      <Knapp
        disabled={!levande}
        aria-describedby={beskrivs}
        onClick={() => {
          setFel(null);
          setOppen(true);
          onOppna();
        }}
      >
        {ord.texten.knapp}
      </Knapp>
      <Dialog
        oppen={oppen}
        onStang={() => setOppen(false)}
        arbetar={laddar}
        rubrik={ord.texten.rubrik}
        rad={arUtkast ? ord.texten.utkast : undefined}
        knappar={
          <>
            {/* I nederkanten, så att felet syns var man än är i texten. */}
            <Felrad fel={fel} className="basis-full!" />
            {/* Först, så att rutan inte öppnas med fokus på ett ja. */}
            <Knapp aria-disabled={laddar || undefined} className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60" onClick={() => laddar || setOppen(false)}>
              {ord.avbryt}
            </Knapp>
            <Knapp slag="primar" laddar={laddar} onClick={() => void lamnat()}>
              {ord.texten.lamnat}
            </Knapp>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-md text-pretty">
          {SAMTYCKESTEXT.stycken.map((stycke) => (
            <p key={stycke}>{stycke}</p>
          ))}
        </div>
      </Dialog>
    </>
  );
}

export function Felrad({ fel, className }: { fel: Personfel | null; className?: string }) {
  if (fel === null) return null;
  return (
    <p role="alert" className={klassnamn('flex min-w-0 items-start gap-2 text-base text-pretty text-fel', className)}>
      <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0">{ord.fel[fel]}</span>
    </p>
  );
}
