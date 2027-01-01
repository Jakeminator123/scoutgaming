'use client';

import { Falt, Knapp, Kort } from '@scout/visning-utseende';
import { type SyntheticEvent, useEffect, useId, useRef, useState } from 'react';
import { registreringsfel } from '../../../texter/fel/konto.ts';
import { registrera as texter } from '../../../texter/spelare/registrera.ts';
import type { Sprak } from '../../../texter/sprak.ts';
import { Felruta } from '../felruta.tsx';
import { LANK } from '../lank.ts';
import { useLevande } from '../levande.ts';
import { type Registreringslage, skapaRegistrering } from './skicka.ts';

/** Samma uppställning som inloggningens formulär. bolag är bolagets adress, och null är Scout. till är vart spelaren går efteråt. */
export function Formular({ sprak, bolag, till }: { sprak: Sprak; bolag: string | null; till: string }) {
  const ord = texter[sprak];
  const [lage, setLage] = useState<Registreringslage>({ laddar: false, brist: null, fel: null });
  const { laddar, brist, fel } = lage;
  const felruta = useId();
  const namn = useRef<HTMLInputElement>(null);
  const losenord = useRef<HTMLInputElement>(null);
  const upprepat = useRef<HTMLInputElement>(null);
  const inloggningslank = useRef<HTMLAnchorElement>(null);
  const [registrering] = useState(() => skapaRegistrering({ visa: setLage, bolag, till, ga: (adress) => window.location.replace(adress) }));
  const levande = useLevande(registrering);

  const inloggningen = `/logga-in?${new URLSearchParams({ till })}`;
  // Ett upptaget namn hör till namnfältet, med länken till inloggningen: kontot kan vara besökarens eget. Alla andra nej från servern står i rutan.
  const upptaget = fel?.kod === 'upptaget';
  const iRutan = fel !== null && !upptaget;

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
                <a href={inloggningen} className={LANK}>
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
          <Felruta id={felruta} text={registreringsfel(fel, sprak)}>
            {fel.kod === 'okant' ? (
              <a ref={inloggningslank} href={inloggningen} aria-describedby={felruta} className={LANK}>
                {ord.loggaIn}
              </a>
            ) : null}
          </Felruta>
        ) : null}
        <Knapp type="submit" slag="primar" storlek="stor" rund disabled={!levande} laddar={laddar} sprak={sprak} className="mt-1 w-full">
          {ord.skapa}
        </Knapp>
        <noscript>
          <p className="text-base text-svag">{ord.utanSkript}</p>
        </noscript>
        <p className="flex flex-wrap items-center gap-x-2 text-base text-svag">
          {ord.harKonto}
          <a href={inloggningen} className={LANK}>
            {ord.loggaIn}
          </a>
        </p>
      </form>
    </Kort>
  );
}
