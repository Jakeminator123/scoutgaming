'use client';

import { Falt, Knapp } from '@scout/visning-utseende';
import { Bock } from '@scout/visning-utseende/ikoner';
import { useState } from 'react';
import { lobbyrad } from '../texter/spelbolag/start.ts';
import { kopieraTexten, type Kopieringssvar } from './kopiera.ts';

/** Lägger texten i urklipp. Går det inte står det, med texten i ett fält, så att ingen klistrar in något annat och tror att det är rätt. */
export function Kopiera({ text }: { text: string }) {
  const [svar, setSvar] = useState<Kopieringssvar | null>(null);
  const kopiera = async (): Promise<void> => setSvar(await kopieraTexten(text, navigator));
  const falt = svar?.falt ?? null;
  const klar = svar !== null && falt === null;
  return (
    <div className={falt === null ? 'flex min-w-0 flex-wrap items-center gap-3' : 'flex min-w-0 basis-full flex-wrap items-center gap-3'}>
      <Knapp slag="tyst" className="px-3" ikon={klar ? <Bock aria-hidden /> : null} onClick={() => void kopiera()}>
        {klar ? lobbyrad.kopierad : lobbyrad.kopiera}
      </Knapp>
      {/* Rutan finns från början, annars läser skärmläsaren inte upp det som kommer i den. */}
      <output className={falt === null ? 'sr-only' : 'max-w-64 text-base text-pretty text-fel'}>{svar?.besked}</output>
      {falt === null ? null : <Falt className="basis-full" etikett={lobbyrad.kopieraSjalv} readOnly value={falt} onFocus={(handelse) => handelse.target.select()} />}
    </div>
  );
}
