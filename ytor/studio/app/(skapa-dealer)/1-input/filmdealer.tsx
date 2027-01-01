'use client';

import { Dialog, Falt, Knapp, Lankknapp } from '@scout/visning-utseende';
import { type SyntheticEvent, useId, useRef, useState, useSyncExternalStore } from 'react';
import { studioadress } from '../../../steg.ts';
import { nyDealer, personer } from '../../../texter/personer.ts';
import { type Dealerfel, skapaNyFilmdealer } from './dealerforsok.ts';
import { Felrad } from './personkort.tsx';

const ord = nyDealer.film;

/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};

/** Raden Filmdealer: Ny filmdealer, rutan med namnet, och vägen till steg 4 när den är sparad. */
export function Filmdealer() {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const formular = useId();
  const [oppen, setOppen] = useState(false);
  const [namn, setNamn] = useState('');
  const [laddar, setLaddar] = useState(false);
  const [fel, setFel] = useState<Dealerfel | null>(null);
  /** Id:t på den som just blev sparad. */
  const [sparad, setSparad] = useState<string | null>(null);
  const [nyFilmdealer] = useState(() => skapaNyFilmdealer());
  const falt = useRef<HTMLInputElement>(null);

  const spara = async (handelse: SyntheticEvent) => {
    handelse.preventDefault();
    setFel(null);
    setLaddar(true);
    const utfall = await nyFilmdealer(namn);
    if (utfall.lage === 'pagar') return;
    setLaddar(false);
    if (utfall.lage === 'fel') {
      setFel(utfall.fel);
      if (utfall.fel === 'namnet' || utfall.fel === 'personens_namn') falt.current?.focus();
      return;
    }
    setOppen(false);
    setSparad(utfall.id);
  };

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <Knapp
        disabled={!levande}
        onClick={() => {
          setNamn('');
          setFel(null);
          setSparad(null);
          setOppen(true);
        }}
      >
        {ord.knapp}
      </Knapp>
      {/* Finns från början, så att skärmläsaren läser det som kommer. Tom tar den ingen plats. */}
      <output className="min-w-0 text-md text-pretty text-godkant empty:absolute">{sparad === null ? null : ord.sparad}</output>
      {/* Bara id:t står i adressen, aldrig namnet. */}
      {sparad === null ? null : <Lankknapp href={`${studioadress('/4-gra-studio')}?${new URLSearchParams({ dealer: sparad })}`}>{ord.visa}</Lankknapp>}
      <Dialog
        oppen={oppen}
        onStang={() => setOppen(false)}
        arbetar={laddar}
        rubrik={ord.rubrik}
        knappar={
          <Knapp type="submit" form={formular} slag="primar" laddar={laddar}>
            {ord.spara}
          </Knapp>
        }
      >
        {/* Fältet har inget name: då kan namnet aldrig hamna i sidans adress. */}
        <form id={formular} noValidate onSubmit={(handelse) => void spara(handelse)} className="flex flex-col gap-4">
          <Falt
            ref={falt}
            etikett={ord.namn}
            hjalp={ord.hjalp}
            fel={fel === 'namnet' ? personer.fel.namnet : fel === 'personens_namn' ? ord.personensNamn : undefined}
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
          <Felrad fel={fel === 'namnet' || fel === 'personens_namn' ? null : fel} />
        </form>
      </Dialog>
    </div>
  );
}
