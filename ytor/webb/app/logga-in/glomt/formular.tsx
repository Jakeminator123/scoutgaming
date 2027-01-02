'use client';

import { Falt } from '@scout/visning-utseende';
import { type SyntheticEvent, useEffect, useId, useRef, useState } from 'react';
import { lankfel } from '../../../texter/fel/konto.ts';
import { glomt } from '../../../texter/spelare/nytt-losenord.ts';
import type { Sprak } from '../../../texter/sprak.ts';
import { glomtvag, LANK } from '../lank.ts';
import { useLevande } from '../levande.ts';
import { Ruta } from '../ruta.tsx';
import { Skickarad } from '../skickarad.tsx';
import { type Begaranslage, skapaLankbegaran } from './skicka.ts';

/** Ett fält. Efteråt samma besked vem man än skrev: sidan vet inte om kontot finns. till är återvägen, och följer bara med i länkarna. */
export function Formular({ sprak, till }: { sprak: Sprak; till: string | null }) {
  const ord = glomt[sprak];
  const [{ laddar, skickat, fel }, setLage] = useState<Begaranslage>({ laddar: false, skickat: false, fel: null });
  const felId = useId();
  const namn = useRef<HTMLInputElement>(null);
  const beskedet = useRef<HTMLHeadingElement>(null);
  const [begaran] = useState(() => skapaLankbegaran({ visa: setLage }));
  const levande = useLevande(begaran);

  // Knappen försvinner med formuläret, så fokus flyttas till det som kom i stället.
  useEffect(() => {
    if (skickat) beskedet.current?.focus();
    else if (fel) namn.current?.focus();
  }, [skickat, fel]);

  function skicka(handelse: SyntheticEvent<HTMLFormElement>) {
    handelse.preventDefault();
    if (namn.current) void begaran.begar(namn.current.value);
  }

  return (
    <Ruta nej={fel} ja={skickat}>
      {skickat ? (
        <div className="grid gap-3">
          <h2 ref={beskedet} tabIndex={-1} className="text-2xl">{ord.skickat.rubrik}</h2>
          <p className="text-md text-pretty text-skrift/90">{ord.skickat.text}</p>
          <p className="text-base text-pretty text-svag">{ord.spelare}</p>
          {/* Samma sida igen: en hel sidladdning ger ett tomt formulär. */}
          <a href={glomtvag(till)} className={`${LANK} justify-self-start text-base`}>{ord.skickat.igen}</a>
        </div>
      ) : (
        // post, så att namnet aldrig kan hamna i adressen.
        <form method="post" action="/api/konto/nytt-losenord" onSubmit={skicka}>
          <Falt
            ref={namn}
            etikett={ord.namn}
            hjalp={ord.spelare}
            name="namn"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            maxLength={254}
            aria-describedby={fel ? felId : undefined}
          />
          <Skickarad
            sprak={sprak}
            knapp={ord.skicka}
            levande={levande}
            laddar={laddar}
            fel={{ id: felId, text: fel && lankfel(fel, sprak) }}
            utanSkript={ord.utanSkript}
          />
        </form>
      )}
    </Ruta>
  );
}
