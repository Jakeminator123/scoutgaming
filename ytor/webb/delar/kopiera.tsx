'use client';

import { Knapp } from '@scout/visning-utseende';
import { Bock } from '@scout/visning-utseende/ikoner';
import { useState } from 'react';
import { lobbyrad } from '../texter/spelbolag/start.ts';

/** Lägger texten i urklipp. Går det inte står det, så att ingen klistrar in något annat och tror att det är rätt. */
export function Kopiera({ text }: { text: string }) {
  const [lage, setLage] = useState<'redo' | 'kopierad' | 'fel'>('redo');
  const kopiera = async (): Promise<void> => {
    try {
      // Saknas urklippet i webbläsaren kastar raden också.
      await navigator.clipboard.writeText(text);
      setLage('kopierad');
    } catch {
      setLage('fel');
    }
  };
  const klar = lage === 'kopierad';
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      <Knapp ikon={klar ? <Bock aria-hidden /> : null} onClick={() => void kopiera()}>
        {klar ? lobbyrad.kopierad : lobbyrad.kopiera}
      </Knapp>
      {/* Rutan finns från början, annars läser skärmläsaren inte upp det som kommer i den. */}
      <output className={lage === 'fel' ? 'max-w-64 text-base text-pretty text-fel' : 'sr-only'}>
        {lage === 'fel' ? lobbyrad.gickInte : klar ? lobbyrad.kopierad : ''}
      </output>
    </div>
  );
}
