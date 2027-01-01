'use client';

import { SAMTYCKESTEXT } from '@scout/innehall-personer/samtyckestext';
import { Dialog, Knapp } from '@scout/visning-utseende';
import { useState } from 'react';
import { Filmottagning } from '../../../delar/filmottagning.tsx';
import { personer } from '../../../texter/personer.ts';

const ord = personer.bevis;

/** Knappen Lämna beviset, och rutan för filen. Filen och personens ja sparas i samma steg på servern. */
export function Bevis({ person, beskrivs, levande, onOppna, onLamnat }: {
  person: string;
  beskrivs: string;
  levande: boolean;
  onOppna(): void;
  onLamnat(): void;
}) {
  const [oppen, setOppen] = useState(false);
  return (
    <>
      <Knapp
        disabled={!levande}
        aria-describedby={beskrivs}
        onClick={() => {
          setOppen(true);
          onOppna();
        }}
      >
        {ord.knapp}
      </Knapp>
      <Dialog oppen={oppen} onStang={() => setOppen(false)} rubrik={ord.rubrik} rad={ord.rad}>
        <Filmottagning
          slag="bevis"
          rubrik={ord.fil}
          personer={[]}
          person={person}
          textversion={SAMTYCKESTEXT.version}
          knapp={ord.lamna}
          onKlar={() => {
            setOppen(false);
            onLamnat();
          }}
        />
        {/* Versionen som skickas är den här textens, så den går att läsa här. */}
        <details className="border-t border-linje pt-3">
          <summary className="min-h-11 cursor-pointer content-center text-md font-medium">{ord.texten}</summary>
          <div className="mt-2 flex flex-col gap-3 text-base text-pretty">
            {SAMTYCKESTEXT.stycken.map((stycke) => (
              <p key={stycke}>{stycke}</p>
            ))}
          </div>
        </details>
      </Dialog>
    </>
  );
}
