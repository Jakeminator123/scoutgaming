'use client';

import type { Felkod, Framsteg } from '@scout/grund-jobb/typer';
import { Knapp, Marke } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react';
import { jobb as ord } from '../texter/jobb.ts';
import { arSlut, fjardedel, foljJobb, type Jobbnytt, type Jobbuppgift, jobbvisning, type Matare, medFramsteg } from './jobblage.ts';

type Val = {
  /** Så som sidan läste det. Medan raden syns frågar den själv servern om hur det går. */
  jobb: Jobbuppgift;
  rubrik: string;
  /** Det som är kvar att göra eller vänta på, i sidans egna ord. Innan jobbet har kommit någonstans säger Jobbrad själv vad som gäller. */
  rader: (framsteg: Framsteg) => readonly string[];
  /** Utan den finns ingen Avbryt. Löftet är klart när servern har svarat. */
  avbryt?: () => Promise<void>;
  /** Utan den finns ingen Försök igen. */
  igen?: () => void;
  /** En gång, när jobbet blir klart medan raden syns. */
  onKlar?: () => void;
  /** Hur långt jobbet har kommit, som en mätare med rad bredvid. Medan den syns ritas inte rader. null: framsteget säger det inte. */
  mataren?: (framsteg: Framsteg) => Matare | null;
  /** En gång, när jobbet slutar medan raden syns: klart, misslyckat eller avbrutet. */
  onSlut?: () => void;
  /** Sidans egna ord för en felkod, i stället för dem i texter/jobb.ts. */
  felord?: Partial<Record<Felkod, string>>;
};

/** Ett jobb i kön: läget, det som är kvar, och varför det inte gick. Raden vet inget om vad jobbet gör. */
export function Jobbrad(val: Val): ReactNode {
  // Ett nytt jobb är en ny rad: inget följer med från det förra.
  return <Rad key={val.jobb.id} {...val} />;
}

function Rad({ jobb, rubrik, rader, avbryt, igen, onKlar, mataren, onSlut, felord }: Val) {
  const [nytt, setNytt] = useState<Jobbnytt & { nar: number | null }>({ jobb: null, kontakt: 'finns', nar: null });
  const [avbryter, setAvbryter] = useState(false);
  // Efter ett avbrott frågar raden om från början, så att svaret syns snart.
  const [omgang, setOmgang] = useState(0);
  /** Ett avbrott kan komma medan jobbet slutar. Då svarar servern en gång till att det är slut. */
  const sagtSlut = useRef(false);
  const nu = nytt.jobb === null || arSlut(jobb.lage) ? jobb : nytt.jobb;
  const visning = jobbvisning(nu, nytt.nar, felord);
  const matare = visning.slut || nu.framsteg === null ? null : (mataren?.(nu.framsteg) ?? null);
  const kontakt = visning.slut || nytt.kontakt === 'finns' ? null : ord.kontakt[nytt.kontakt];

  const visa = useEffectEvent(({ jobb: senaste, kontakt: ny }: Jobbnytt) => {
    const nar = Date.now();
    // Utan svar står det senaste kvar.
    setNytt((forra) => ({ jobb: senaste ? medFramsteg(senaste, forra.jobb ?? jobb) : forra.jobb, kontakt: ny, nar }));
    if (senaste?.lage === 'succeeded') onKlar?.();
    if (senaste && arSlut(senaste.lage) && !sagtSlut.current) {
      sagtSlut.current = true;
      onSlut?.();
    }
  });
  const slutade = arSlut(jobb.lage);
  useEffect(() => (slutade ? undefined : foljJobb(jobb.id, { visa: (en) => visa(en) })), [jobb.id, slutade, omgang]);

  const tryckAvbryt = async () => {
    setAvbryter(true);
    try {
      await avbryt?.();
    } finally {
      setAvbryter(false);
      setOmgang((en) => en + 1);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-md font-medium wrap-break-word">{rubrik}</p>
        <Marke ton={visning.ton}>{visning.ord}</Marke>
      </div>
      {matare === null ? null : (
        <div className="flex min-w-0 items-center gap-3">
          <progress
            aria-label={ord.matare}
            aria-valuetext={matare.rad}
            value={matare.klara}
            max={matare.alla}
            className={
              'block h-2 w-full min-w-0 appearance-none overflow-hidden rounded-full border-0 bg-upphojd [&::-moz-progress-bar]:bg-accent ' +
              '[&::-webkit-progress-bar]:bg-upphojd [&::-webkit-progress-value]:bg-accent'
            }
          />
          <span aria-hidden className="shrink-0 font-tal text-base text-svag">{matare.rad}</span>
        </div>
      )}
      {/* Finns från början, så att skärmläsaren läser det som ändras. */}
      <div aria-live="polite" className="flex flex-col gap-2 text-base text-pretty text-svag empty:hidden">
        {matare === null ? null : <p className="sr-only">{fjardedel(matare)}</p>}
        {visning.slut || nu.framsteg === null || matare !== null ? null : (
          <ul className="flex flex-col gap-1">
            {rader(nu.framsteg).map((rad) => (
              <li key={rad}>{rad}</li>
            ))}
          </ul>
        )}
        {visning.rad === null ? null : (
          <p className={visning.ton === 'fel' ? 'flex items-start gap-2 text-fel' : undefined}>
            {visning.ton === 'fel' ? <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" /> : null}
            <span className="min-w-0">{visning.rad}</span>
          </p>
        )}
        {kontakt === null ? null : <p>{kontakt}</p>}
      </div>
      {(avbryt && visning.avbryt) || (igen && visning.igen) ? (
        <div className="flex flex-wrap gap-2">
          {avbryt && visning.avbryt ? (
            <Knapp laddar={avbryter} onClick={() => void tryckAvbryt()}>
              {ord.avbryt}
            </Knapp>
          ) : null}
          {igen && visning.igen ? <Knapp onClick={igen}>{ord.igen}</Knapp> : null}
        </div>
      ) : null}
    </div>
  );
}
