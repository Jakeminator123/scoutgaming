'use client';

import { Falt } from '@scout/visning-utseende';
import { type SyntheticEvent, useEffect, useId, useRef, useState } from 'react';
import { inloggningsfel } from '../../texter/fel/konto.ts';
import { loggaIn as texter } from '../../texter/spelare/logga-in.ts';
import type { Sprak } from '../../texter/sprak.ts';
import { gest } from './dealern.ts';
import { useLevande } from './levande.ts';
import { Ruta } from './ruta.tsx';
import { type Formularlage, skapaInloggning } from './skicka.ts';
import { Skickarad } from './skickarad.tsx';
import { useTomdaFalt } from './tomda-falt.ts';

/** Fälten är öppna hela tiden, så att lösenordshanteraren kan fylla i dem. Knappen öppnas när sidan är levande: dessförinnan skickar inte heller Enter. */
export function Formular({ sprak, till, studion }: { sprak: Sprak; till: string | null; studion: boolean }) {
  const ord = texter[sprak];
  const [{ laddar, fel }, setLage] = useState<Formularlage>({ laddar: false, fel: null });
  const felId = useId();
  const losenord = useRef<HTMLInputElement>(null);
  const [inloggning] = useState(() => skapaInloggning({ visa: setLage, studion, ga }));
  const levande = useLevande(inloggning);
  useTomdaFalt(losenord);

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
    <Ruta nej={fel}>
      {/* post, så att uppgifterna aldrig kan hamna i adressen. */}
      <form method="post" action="/api/konto/logga-in" onSubmit={skicka}>
        <div className="grid gap-5 liggande:grid-cols-2 liggande:gap-4">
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
            aria-describedby={fel ? felId : undefined}
          />
        </div>
        <Skickarad
          sprak={sprak}
          knapp={ord.loggaIn}
          levande={levande}
          laddar={laddar}
          fel={{ id: felId, text: fel && inloggningsfel(fel, sprak) }}
          utanSkript={ord.utanSkript}
        />
      </form>
    </Ruta>
  );
}

/** Sidan byts genast. Nicken syns bara så länge nästa sida dröjer. */
function ga(adress: string): void {
  window.location.replace(adress);
  gest('nicka');
}
