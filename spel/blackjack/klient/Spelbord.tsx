'use client';

import type { Bordsscen } from '@scout/innehall-scener/format';
import { Knapp, Lankknapp } from '@scout/visning-utseende';
import { belopp } from '@scout/visning-utseende/belopp';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type ReactElement, useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { PlattBord } from './PlattBord.tsx';
import { kvarTryck, sekunderKvar, skarmen } from './skarm.ts';
import { TEXTER } from './texter.ts';
import { type Bordet, oppnaBordet } from './uppstart.ts';

export type Spelbordsval = {
  bordId: string;
  spelareId: string;
  sprak: 'sv' | 'en';
  /** null: platt bord. Än ritas alltid det platta. */
  scen: Bordsscen | null;
  /** Vid en ny version av spelet, från nästa runda. Används när scenen ritas. */
  hamtaScen(configVersion: number): Promise<Bordsscen | null>;
  vagar: { loggaIn: string; lobby: string; historik: string };
};

export function Spelbord({ bordId, spelareId, sprak, vagar }: Spelbordsval): ReactElement {
  const bord = useRef<Bordet>(null);
  const [tryck, setTryck] = useState(0);
  // React kör lyssna i en effekt och det den ger tillbaka i städningen. Bordet öppnas alltså aldrig på servern.
  const lyssna = useCallback((ritaOm: () => void) => {
    const nytt = oppnaBordet({
      ursprung: location.origin, bordId, spelareId, WebSocket: window.WebSocket, lokalt: () => performance.now(),
      tid: { satt: (gor, ms) => window.setTimeout(gor, ms), rensa: (id) => window.clearTimeout(id as number) },
      vackare: { natet: window, sidan: document },
    });
    bord.current = nytt;
    nytt.lyssna(ritaOm);
    return () => {
      bord.current = null;
      nytt.stang();
    };
  }, [bordId, spelareId]);
  const oppning = useSyncExternalStore(lyssna, () => bord.current?.las() ?? null, () => null);
  const kvar = kvarTryck(tryck, oppning);
  if (kvar !== tryck) setTryck(kvar);

  const ord = TEXTER[sprak];
  const skarm = skarmen({ oppning, tryck: kvar, ord });
  const { rad, orsak, larm, knapp } = skarm;
  const bild = oppning?.bild ?? null;
  const sekunder = sekunderKvar(oppning);
  function tryckt(): void {
    if (knapp?.val === 'laddaOm') return location.reload();
    setTryck(kvar + 1);
    bord.current?.ateranslut();
  }

  return (
    <section data-bord={bordId} lang={sprak} className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-3 px-4 py-3">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
        <p className="text-md text-svag">
          {ord.saldo} <span className="font-tal text-skrift">{belopp(bild?.saldo, bild?.valuta, sprak)}</span>
        </p>
        <Lankknapp slag="tyst" href={vagar.lobby}>{ord.vagar.lobby}</Lankknapp>
      </div>
      <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2">
        <output className="min-w-0 flex-1">
          <span className={klassnamn('block text-lg font-medium', larm ? 'text-fel' : 'text-skrift')}>{rad}</span>
          {orsak ? <span className="block text-sm text-svag">{orsak}</span> : null}
        </output>
        {sekunder === null ? null : <span role="timer" className="font-tal text-lg text-skrift">{sekunder} s</span>}
        {knapp === null ? null : knapp.val === 'loggaIn' || knapp.val === 'lobby' ? (
          <Lankknapp slag="primar" href={vagar[knapp.val]}>{knapp.text}</Lankknapp>
        ) : (
          <Knapp slag="primar" onClick={tryckt}>{knapp.text}</Knapp>
        )}
      </div>
      <PlattBord bild={bild} skarm={skarm} ord={ord} />
    </section>
  );
}
