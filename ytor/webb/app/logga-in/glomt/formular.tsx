'use client';

import { Falt, Knapp, Kort, Lankknapp } from '@scout/visning-utseende';
import { type SyntheticEvent, useEffect, useId, useRef, useState } from 'react';
import { lankfel } from '../../../texter/fel/konto.ts';
import { glomt } from '../../../texter/spelare/nytt-losenord.ts';
import type { Sprak } from '../../../texter/sprak.ts';
import { Felruta } from '../felruta.tsx';
import { glomtvag, inloggningsvag, LANK } from '../lank.ts';
import { useLevande } from '../levande.ts';
import { type Begaranslage, skapaLankbegaran } from './skicka.ts';

/** Ett fält. Efteråt samma besked vem man än skrev: sidan vet inte om kontot finns. till är återvägen, och följer bara med i länkarna. */
export function Formular({ sprak, till }: { sprak: Sprak; till: string | null }) {
  const ord = glomt[sprak];
  const [{ laddar, skickat, fel }, setLage] = useState<Begaranslage>({ laddar: false, skickat: false, fel: null });
  const felruta = useId();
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
    <Kort className="w-full p-5 sm:p-8">
      {skickat ? (
        <div className="grid gap-4">
          <h2 ref={beskedet} tabIndex={-1} className="text-2xl">{ord.skickat.rubrik}</h2>
          <p className="text-lg text-pretty">{ord.skickat.text}</p>
          <p className="text-base text-pretty text-svag">{ord.spelare}</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Lankknapp href={inloggningsvag(till)}>{ord.tillbaka}</Lankknapp>
            <a href={glomtvag(till)} className={`${LANK} text-base`}>{ord.skickat.igen}</a>
          </div>
        </div>
      ) : (
        // post, så att namnet aldrig kan hamna i adressen.
        <form method="post" action="/api/konto/nytt-losenord" onSubmit={skicka} className="grid gap-5">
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
            aria-describedby={fel ? felruta : undefined}
          />
          {fel ? <Felruta id={felruta} text={lankfel(fel, sprak)} /> : null}
          <Knapp type="submit" slag="primar" storlek="stor" rund disabled={!levande} laddar={laddar} sprak={sprak} className="mt-1 w-full">
            {ord.skicka}
          </Knapp>
          <noscript>
            <p className="text-base text-svag">{ord.utanSkript}</p>
          </noscript>
          <a href={inloggningsvag(till)} className={`${LANK} justify-self-start text-base`}>{ord.tillbaka}</a>
        </form>
      )}
    </Kort>
  );
}
