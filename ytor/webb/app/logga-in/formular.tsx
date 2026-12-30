'use client';

import { Falt, Knapp, Kort } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { type SyntheticEvent, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { inloggningsfel } from '../../texter/fel/konto.ts';
import { loggaIn as texter } from '../../texter/spelare/logga-in.ts';
import type { Sprak } from '../../texter/sprak.ts';
import { type Formularlage, skapaInloggning } from './skicka.ts';

/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};

/** Fälten är öppna hela tiden, så att lösenordshanteraren kan fylla i dem. Knappen öppnas när sidan är levande: dessförinnan skickar inte heller Enter. */
export function Formular({ sprak, till, studion }: { sprak: Sprak; till: string | null; studion: boolean }) {
  const ord = texter[sprak];
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const [{ laddar, fel }, setLage] = useState<Formularlage>({ laddar: false, fel: null });
  const felruta = useId();
  const losenord = useRef<HTMLInputElement>(null);
  const [inloggning] = useState(() => skapaInloggning({ visa: setLage, studion, ga: (adress) => window.location.replace(adress) }));

  useEffect(() => {
    const lamna = inloggning.oppna();
    // Bakåtknappen kan visa sidan som den såg ut när den lämnades, med knappen kvar i väntan. Då hämtas den på nytt.
    const ater = ({ persisted }: PageTransitionEvent) => {
      if (persisted) window.location.reload();
    };
    window.addEventListener('pageshow', ater);
    return () => {
      window.removeEventListener('pageshow', ater);
      lamna();
    };
  }, [inloggning]);

  // Lösenordet är tömt, så nästa steg är att skriva det igen.
  useEffect(() => {
    if (fel) losenord.current?.focus();
  }, [fel]);

  function skicka(handelse: SyntheticEvent<HTMLFormElement>) {
    handelse.preventDefault();
    const namn = new FormData(handelse.currentTarget).get('namn');
    if (losenord.current) void inloggning.loggaIn({ namn: String(namn ?? ''), losenord: losenord.current, till });
  }

  return (
    <Kort className="w-full p-5 sm:p-8">
      {/* post, så att uppgifterna aldrig kan hamna i adressen. */}
      <form method="post" action="/api/konto/logga-in" onSubmit={skicka} className="grid gap-5">
        <Falt
          etikett={ord.namn}
          name="namn"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          maxLength={254}
        />
        {/* Fokus går hit efter ett fel. Då läser skärmläsaren felet tillsammans med fältet. */}
        <Falt
          ref={losenord}
          etikett={ord.losenord}
          name="losenord"
          type="password"
          autoComplete="current-password"
          required
          maxLength={256}
          aria-describedby={fel ? felruta : undefined}
        />
        {fel ? (
          <p id={felruta} role="alert" className="flex items-start gap-2.5 rounded-md border border-fel/40 bg-fel/10 p-3 text-base text-fel">
            <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0">{inloggningsfel(fel, sprak)}</span>
          </p>
        ) : null}
        <Knapp type="submit" slag="primar" storlek="stor" rund disabled={!levande} laddar={laddar} sprak={sprak} className="mt-1 w-full">
          {ord.loggaIn}
        </Knapp>
        <noscript>
          <p className="text-base text-svag">{ord.utanSkript}</p>
        </noscript>
      </form>
    </Kort>
  );
}
