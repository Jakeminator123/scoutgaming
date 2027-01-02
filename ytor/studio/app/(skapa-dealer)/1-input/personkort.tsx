'use client';

import type { Personkort as Person } from '@scout/innehall-personer/format';
import { SAMTYCKESTEXT } from '@scout/innehall-personer/samtyckestext';
import { Dialog, Knapp, Marke } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { useEffect, useId, useRef, useState } from 'react';
import type { Jobbuppgift } from '../../../delar/jobblage.ts';
import { personer as ord } from '../../../texter/personer.ts';
import { Bevis } from './bevis.tsx';
import { type Dealerutanperson, Knyt } from './knyt.tsx';
import { type Personfel, skapaSamtycke } from './personforsok.ts';
import { arUtkast, beteckning, kortvisning } from './personlage.ts';
import { Radering } from './radera.tsx';

/**
 * En rad per person, i ett enda läge. jobb är det senaste försöket att radera personen, och dealrar de som går att knyta.
 * levande är falskt tills sidans kod är igång, och då är knapparna låsta. onAndrat läser om listan när något är sparat.
 */
export function Personkort({ person, jobb, dealrar, levande, onAndrat }: {
  person: Person;
  jobb: Jobbuppgift | null;
  dealrar: readonly Dealerutanperson[];
  levande: boolean;
  onAndrat(): void;
}) {
  const id = useId();
  /** Det som just blev sparat, tills nästa ruta öppnas. */
  const [sparat, setSparat] = useState<string | null>(null);
  const [borjat, setBorjat] = useState<Jobbuppgift | null>(null);
  /** Personen som den var när svaret om raderingen tappades. En omläst lista har ett nytt objekt, och då har servern svarat. */
  const [okandVid, setOkandVid] = useState<Person | null>(null);
  const okand = okandVid === person;
  const besked = useRef<HTMLOutputElement>(null);
  // Servern har sagt ja till raderingen, men listan är inte omläst än.
  const lage = borjat !== null && person.lage !== 'raderad' ? 'raderas' : person.lage;
  const { ton, ord: laget, lasTexten, lamnaBevis, knytDealer, last, rad, taTillbaka } = kortvisning(lage, okand);

  // En person på väg bort, eller kanske på väg bort, har bara sin egen rad.
  const nytt = okand || lage === 'raderas' || lage === 'raderad' ? null : sparat;

  // Knappen som hade fokus försvinner när kortet byter läge, och fokus med den.
  useEffect(() => {
    if ((sparat !== null || borjat !== null) && document.activeElement === document.body) besked.current?.focus();
  }, [sparat, borjat, lage]);

  const sparade = (vad: string) => () => {
    setSparat(vad);
    onAndrat();
  };
  const beskrivs = `${id}-namn ${id}-beteckning`;
  const gemensamt = { person: person.id, beskrivs, levande, onOppna: () => setSparat(null) };

  return (
    <article className="flex min-w-0 flex-col gap-4 border-b border-linje py-6">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h3 id={`${id}-namn`} className="text-2xl wrap-anywhere">
            {person.namn ?? ord.utanNamn}
          </h3>
          {lage === 'raderad' ? null : (
            <p id={`${id}-beteckning`} className="text-sm text-svag">
              {ord.beteckning(beteckning(person.id))}
            </p>
          )}
        </div>
        <Marke ton={ton}>{laget}</Marke>
      </div>
      {/* Ovanför knapparna, så att det syns där man tryckte. Finns från början, så att skärmläsaren läser det som kommer. */}
      <output ref={besked} tabIndex={-1} className={klassnamn('text-base text-pretty empty:absolute', nytt === null ? 'text-svag' : 'text-godkant')}>
        {nytt ?? rad}
      </output>
      {last === null && !knytDealer ? null : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {lasTexten ? <Lastext {...gemensamt} onLamnat={sparade(arUtkast ? ord.texten.sparatUtkast : ord.texten.sparat)} /> : null}
            {lamnaBevis ? <Bevis {...gemensamt} onLamnat={sparade(ord.bevis.sparat)} /> : null}
            {knytDealer ? <Knyt {...gemensamt} dealrar={dealrar} onKnuten={sparade(ord.knyt.knuten)} /> : null}
            {last === null ? null : (
              <Knapp disabled aria-describedby={`${beskrivs} ${id}-last`}>
                {ord.taEmot.knapp}
              </Knapp>
            )}
          </div>
          {last === null ? null : (
            <p id={`${id}-last`} className="text-sm text-pretty text-svag">
              {last}
            </p>
          )}
        </div>
      )}
      {lage === 'raderad' ? null : (
        <Radering
          person={person}
          lage={lage}
          jobb={borjat !== null && jobb?.id !== borjat.id ? borjat : jobb}
          taTillbaka={taTillbaka}
          beskrivs={beskrivs}
          levande={levande}
          okand={okand}
          onOkand={() => setOkandVid(person)}
          onBorjat={(nytt) => {
            setBorjat(nytt);
            onAndrat();
          }}
          onAndrat={onAndrat}
        />
      )}
    </article>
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
