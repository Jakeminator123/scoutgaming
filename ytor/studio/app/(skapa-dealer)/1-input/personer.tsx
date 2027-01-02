'use client';

import type { Personkort as Person } from '@scout/innehall-personer/format';
import { Dialog, Falt, Knapp, Sektion } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { useRouter } from 'next/navigation';
import { type SyntheticEvent, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { Jobbuppgift } from '../../../delar/jobblage.ts';
import { personer as ord } from '../../../texter/personer.ts';
import { type Personfel, skapaNyPerson } from './personforsok.ts';
import type { Dealerutanperson } from './knyt.tsx';
import { Felrad, Personkort } from './personkort.tsx';
import { arUtkast } from './personlage.ts';

/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};

/** Raderingarna som pågår, med personens id som nyckel. */
export type Raderingar = Readonly<Record<string, Jobbuppgift>>;

/** Personerna: ett kort var, Ny person, och en rad som läses upp när något är sparat. Listan läses om efter varje ja. */
export function Personer({ personer, raderingar, dealrar }: {
  personer: readonly Person[];
  raderingar: Raderingar;
  /** De som inte har någon person än. */
  dealrar: readonly Dealerutanperson[];
}) {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const router = useRouter();
  const formular = useId();
  const [oppen, setOppen] = useState(false);
  const [namn, setNamn] = useState('');
  const [laddar, setLaddar] = useState(false);
  const [fel, setFel] = useState<Personfel | null>(null);
  const [sparad, setSparad] = useState(false);
  const [nyPerson] = useState(() => skapaNyPerson());
  const falt = useRef<HTMLInputElement>(null);

  const spara = async (handelse: SyntheticEvent) => {
    handelse.preventDefault();
    setFel(null);
    setLaddar(true);
    const utfall = await nyPerson(namn);
    if (utfall.lage === 'pagar') return;
    setLaddar(false);
    if (utfall.lage === 'fel') {
      setFel(utfall.fel);
      if (utfall.fel === 'namnet') falt.current?.focus();
      return;
    }
    setOppen(false);
    setSparad(true);
    router.refresh();
  };

  return (
    <Sektion
      rubrik={ord.rubrik}
      rad={ord.rad}
      atgarder={
        <Knapp
          disabled={!levande}
          onClick={() => {
            setNamn('');
            setFel(null);
            setSparad(false);
            setOppen(true);
          }}
        >
          {ord.ny.knapp}
        </Knapp>
      }
    >
      {arUtkast ? (
        <div className="mb-6 flex items-start gap-3.5 border-t border-linje pt-6">
          <Varningsikon aria-hidden className="mt-0.5 size-5 shrink-0 text-varning" />
          <div className="min-w-0 text-md text-pretty">
            <p className="font-medium">{ord.utkast.rubrik}</p>
            {ord.utkast.rader.map((rad) => (
              <p key={rad} className="mt-1 text-svag">
                {rad}
              </p>
            ))}
          </div>
        </div>
      ) : null}
      {/* Finns från början, så att skärmläsaren läser det som kommer. Tom tar den ingen plats. */}
      <output className="mb-5 block text-md text-pretty text-godkant empty:mb-0">
        {sparad ? ord.ny.sparad : null}
      </output>
      {personer.length === 0 ? (
        <div className="border-y border-linje py-6">
          <p className="font-rubrik text-2xl leading-tight font-medium">{ord.tomt}</p>
          <p className="mt-1.5 text-md text-pretty text-svag">{ord.tomtRad}</p>
        </div>
      ) : (
        <ul aria-label={ord.rubrik} className="border-t border-linje">
          {personer.map((person) => (
            <li key={person.id} className="min-w-0">
              <Personkort person={person} jobb={raderingar[person.id] ?? null} dealrar={dealrar} levande={levande} onAndrat={() => router.refresh()} />
            </li>
          ))}
        </ul>
      )}
      <Dialog
        oppen={oppen}
        onStang={() => setOppen(false)}
        arbetar={laddar}
        rubrik={ord.ny.rubrik}
        knappar={
          <Knapp type="submit" form={formular} slag="primar" laddar={laddar}>
            {ord.ny.spara}
          </Knapp>
        }
      >
        {/* Fältet har inget name: då kan namnet aldrig hamna i sidans adress. */}
        <form id={formular} noValidate onSubmit={(handelse) => void spara(handelse)} className="flex flex-col gap-4">
          <Falt
            ref={falt}
            etikett={ord.ny.namn}
            hjalp={arUtkast ? ord.ny.hjalpUtkast : ord.ny.hjalp}
            fel={fel === 'namnet' ? ord.fel.namnet : undefined}
            value={namn}
            onChange={({ target }) => {
              setNamn(target.value);
              setFel(null);
            }}
            readOnly={laddar}
            autoComplete="off"
            spellCheck={false}
            required
          />
          <Felrad fel={fel === 'namnet' ? null : fel} />
        </form>
      </Dialog>
    </Sektion>
  );
}
