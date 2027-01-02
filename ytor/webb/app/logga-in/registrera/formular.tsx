'use client';

import { Falt } from '@scout/visning-utseende';
import Link from 'next/link';
import { type SyntheticEvent, useEffect, useId, useRef, useState } from 'react';
import { registreringsfel } from '../../../texter/fel/konto.ts';
import { registrera as texter } from '../../../texter/spelare/registrera.ts';
import type { Sprak } from '../../../texter/sprak.ts';
import { gest } from '../dealern.ts';
import { LANK } from '../lank.ts';
import { useLevande } from '../levande.ts';
import { Ruta } from '../ruta.tsx';
import { Skickarad } from '../skickarad.tsx';
import { useTomdaFalt } from '../tomda-falt.ts';
import { type Registreringslage, skapaRegistrering } from './skicka.ts';

type Val = {
  sprak: Sprak;
  /** Bolagets adress. null är Scout. */
  bolag: string | null;
  /** Vart spelaren går efteråt. */
  till: string;
  /** Inloggningen med samma återväg. */
  inloggningen: string;
};

const BAKAT = { prefetch: false, transitionTypes: ['bakat'], className: LANK };

/** Namnet först, och lösenordet två gånger bredvid varandra när de ryms. */
export function Formular({ sprak, bolag, till, inloggningen }: Val) {
  const ord = texter[sprak];
  const [lage, setLage] = useState<Registreringslage>({ laddar: false, brist: null, fel: null });
  const { laddar, brist, fel } = lage;
  const felId = useId();
  const namn = useRef<HTMLInputElement>(null);
  const losenord = useRef<HTMLInputElement>(null);
  const upprepat = useRef<HTMLInputElement>(null);
  const inloggningslank = useRef<HTMLAnchorElement>(null);
  const [registrering] = useState(() => skapaRegistrering({ visa: setLage, bolag, till, ga }));
  const levande = useLevande(registrering);
  useTomdaFalt(losenord, upprepat);

  // Ett upptaget namn hör till namnfältet, med länken till inloggningen: kontot kan vara besökarens eget. Alla andra nej från servern står vid knappen.
  const upptaget = fel?.kod === 'upptaget';
  const vidKnappen = upptaget ? null : fel;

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
    <Ruta nej={brist || fel ? lage : null}>
      {/* post, så att uppgifterna aldrig kan hamna i adressen. */}
      <form method="post" action="/api/konto/registrera" onSubmit={skicka}>
        <div className="grid gap-5">
          {/* Ingen maxLength: då kapas det man klistrar in utan ett ord. Felet under fältet säger i stället vad som gäller. */}
          <Falt
            ref={namn}
            etikett={ord.namn}
            hjalp={brist === 'namn' ? undefined : ord.hjalp.namn}
            fel={
              brist === 'namn' ? ord.brist.namn : upptaget ? (
                <>
                  {registreringsfel(fel, sprak)}{' '}
                  <Link {...BAKAT} href={inloggningen}>
                    {ord.loggaIn}
                  </Link>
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
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] items-start gap-x-4 gap-y-5">
            <Falt
              ref={losenord}
              etikett={ord.losenord}
              hjalp={brist === 'losenord' ? undefined : ord.hjalp.losenord}
              fel={brist === 'losenord' ? ord.brist.losenord : undefined}
              name="losenord"
              type="password"
              autoComplete="new-password"
              required
              aria-describedby={vidKnappen ? felId : undefined}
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
          </div>
        </div>
        <Skickarad
          sprak={sprak}
          knapp={ord.skapa}
          levande={levande}
          laddar={laddar}
          fel={{
            id: felId,
            text: vidKnappen && registreringsfel(vidKnappen, sprak),
            lank: vidKnappen?.kod === 'okant' && (
              <Link {...BAKAT} ref={inloggningslank} href={inloggningen} aria-describedby={felId}>
                {ord.loggaIn}
              </Link>
            ),
          }}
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
