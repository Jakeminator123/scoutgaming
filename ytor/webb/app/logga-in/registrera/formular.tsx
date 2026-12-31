'use client';

import { Falt, Knapp, Kort } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { type SyntheticEvent, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { registreringsfel } from '../../../texter/fel/konto.ts';
import { registrera as texter } from '../../../texter/spelare/registrera.ts';
import type { Sprak } from '../../../texter/sprak.ts';
import { type Registreringslage, skapaRegistrering } from './skicka.ts';

/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};
const LANK = 'font-medium text-skrift underline underline-offset-4 hover:text-accent';

/** Samma uppställning som inloggningens formulär. bolag är bolagets adress, och null är Scout. till är vart spelaren går efteråt. */
export function Formular({ sprak, bolag, till }: { sprak: Sprak; bolag: string | null; till: string }) {
  const ord = texter[sprak];
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const [lage, setLage] = useState<Registreringslage>({ laddar: false, brist: null, fel: null });
  const { laddar, brist, fel } = lage;
  const felruta = useId();
  const namn = useRef<HTMLInputElement>(null);
  const losenord = useRef<HTMLInputElement>(null);
  const upprepat = useRef<HTMLInputElement>(null);
  const inloggningslank = useRef<HTMLAnchorElement>(null);
  const [registrering] = useState(() => skapaRegistrering({ visa: setLage, bolag, till, ga: (adress) => window.location.replace(adress) }));

  const inloggningen = `/logga-in?${new URLSearchParams({ till })}`;
  // Ett upptaget namn hör till namnfältet, med länken till inloggningen: kontot kan vara besökarens eget. Alla andra nej från servern står i rutan.
  const upptaget = fel?.kod === 'upptaget';
  const iRutan = fel !== null && !upptaget;

  useEffect(() => {
    const lamna = registrering.oppna();
    // Bakåtknappen kan visa sidan som den såg ut när den lämnades, med knappen kvar i väntan. Då hämtas den på nytt.
    const ater = ({ persisted }: PageTransitionEvent) => {
      if (persisted) window.location.reload();
    };
    window.addEventListener('pageshow', ater);
    return () => {
      window.removeEventListener('pageshow', ater);
      lamna();
    };
  }, [registrering]);

  // Fokus går till det som ska göras härnäst. Hela läget följs, så att samma fel två gånger flyttar fokus två gånger.
  useEffect(() => {
    if (lage.brist) ({ namn, losenord, upprepat })[lage.brist].current?.focus();
    else if (lage.fel) (lage.fel.kod === 'upptaget' ? namn : lage.fel.kod === 'okant' ? inloggningslank : losenord).current?.focus();
  }, [lage]);

  function skicka(handelse: SyntheticEvent<HTMLFormElement>) {
    handelse.preventDefault();
    if (!namn.current || !losenord.current || !upprepat.current) return;
    void registrering.registrera({ namn: namn.current.value, losenord: losenord.current, upprepat: upprepat.current });
  }

  return (
    <Kort className="w-full p-5 sm:p-8">
      {/* post, så att uppgifterna aldrig kan hamna i adressen. */}
      <form method="post" action="/api/konto/registrera" onSubmit={skicka} className="grid gap-5">
        {/* Ingen maxLength: då kapas det man klistrar in utan ett ord. Felet under fältet säger i stället vad som gäller. */}
        <Falt
          ref={namn}
          etikett={ord.namn}
          hjalp={brist === 'namn' ? undefined : ord.hjalp.namn}
          fel={
            brist === 'namn' ? ord.brist.namn : upptaget ? (
              <>
                {registreringsfel(fel, sprak)}{' '}
                <a href={inloggningen} className={`${LANK} inline-flex min-h-11 items-center`}>
                  {ord.loggaIn}
                </a>
              </>
            ) : undefined
          }
          name="namn"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
        />
        <Falt
          ref={losenord}
          etikett={ord.losenord}
          hjalp={brist === 'losenord' ? undefined : ord.hjalp.losenord}
          fel={brist === 'losenord' ? ord.brist.losenord : undefined}
          name="losenord"
          type="password"
          autoComplete="new-password"
          required
          aria-describedby={iRutan ? felruta : undefined}
        />
        {/* Utan name: upprepningen är bara till för den som skriver, och skickas aldrig. */}
        <Falt
          ref={upprepat}
          etikett={ord.upprepat}
          fel={brist === 'upprepat' ? ord.brist.upprepat : undefined}
          type="password"
          autoComplete="new-password"
          required
        />
        {iRutan ? (
          <div role="alert" className="flex items-start gap-2.5 rounded-md border border-fel/40 bg-fel/10 p-3 text-base text-fel">
            <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0">
              <p id={felruta}>{registreringsfel(fel, sprak)}</p>
              {fel.kod === 'okant' ? (
                <a ref={inloggningslank} href={inloggningen} aria-describedby={felruta} className={`${LANK} inline-flex min-h-11 items-center`}>
                  {ord.loggaIn}
                </a>
              ) : null}
            </div>
          </div>
        ) : null}
        <Knapp type="submit" slag="primar" storlek="stor" rund disabled={!levande} laddar={laddar} sprak={sprak} className="mt-1 w-full">
          {ord.skapa}
        </Knapp>
        <noscript>
          <p className="text-base text-svag">{ord.utanSkript}</p>
        </noscript>
        <p className="flex flex-wrap items-center gap-x-2 text-base text-svag">
          {ord.harKonto}
          <a href={inloggningen} className={`${LANK} inline-flex min-h-11 items-center`}>
            {ord.loggaIn}
          </a>
        </p>
      </form>
    </Kort>
  );
}
