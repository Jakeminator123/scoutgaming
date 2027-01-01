'use client';

import { Falt, Knapp, Kort } from '@scout/visning-utseende';
import { type SyntheticEvent, useEffect, useId, useRef, useState } from 'react';
import { inloggningsfel } from '../../texter/fel/konto.ts';
import { loggaIn as texter } from '../../texter/spelare/logga-in.ts';
import type { Sprak } from '../../texter/sprak.ts';
import { Felruta } from './felruta.tsx';
import { useLevande } from './levande.ts';
import { type Formularlage, skapaInloggning } from './skicka.ts';

/** Fälten är öppna hela tiden, så att lösenordshanteraren kan fylla i dem. Knappen öppnas när sidan är levande: dessförinnan skickar inte heller Enter. */
export function Formular({ sprak, till, studion }: { sprak: Sprak; till: string | null; studion: boolean }) {
  const ord = texter[sprak];
  const [{ laddar, fel }, setLage] = useState<Formularlage>({ laddar: false, fel: null });
  const felruta = useId();
  const losenord = useRef<HTMLInputElement>(null);
  const [inloggning] = useState(() => skapaInloggning({ visa: setLage, studion, ga: (adress) => window.location.replace(adress) }));
  const levande = useLevande(inloggning);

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
        {fel ? <Felruta id={felruta} text={inloggningsfel(fel, sprak)} /> : null}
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
