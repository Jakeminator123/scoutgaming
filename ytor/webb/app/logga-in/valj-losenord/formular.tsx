'use client';

import { Falt, Lankknapp } from '@scout/visning-utseende';
import { type SyntheticEvent, useEffect, useId, useRef, useState } from 'react';
import { losenordsfel } from '../../../texter/fel/konto.ts';
import { valj } from '../../../texter/spelare/nytt-losenord.ts';
import type { Sprak } from '../../../texter/sprak.ts';
import { inloggningsvag, LANK } from '../lank.ts';
import { useLevande } from '../levande.ts';
import { Ruta } from '../ruta.tsx';
import { Skickarad } from '../skickarad.tsx';
import { Lankslut } from './lankslut.tsx';
import { skapaLosenordsval, type Valjlage } from './skicka.ts';

/**
 * nyckel är koden ur länken. Den tas ur adressen så fort sidan är levande, och finns sedan bara i minnet: aldrig i ett fält, en länk eller en text.
 * Alla länkar är vanliga a-länkar, som laddar en ny sida och släpper minnet.
 */
export function Formular({ sprak, nyckel }: { sprak: Sprak; nyckel: string }) {
  const ord = valj[sprak];
  const [lage, setLage] = useState<Valjlage>({ laddar: false, brist: null, fel: null, klart: false });
  const { laddar, brist, fel, klart } = lage;
  const felId = useId();
  const losenord = useRef<HTMLInputElement>(null);
  const upprepat = useRef<HTMLInputElement>(null);
  const inloggningslank = useRef<HTMLAnchorElement>(null);
  const beskedet = useRef<HTMLHeadingElement>(null);
  const [val] = useState(() => skapaLosenordsval({ nyckel, visa: setLage }));
  const levande = useLevande(val);

  useEffect(() => {
    // Nästa varv, när Next har kopplat in sin egen replaceState: annars minns Next adressen med koden och kan skriva tillbaka den.
    const rensning = setTimeout(() => window.history.replaceState(null, '', window.location.pathname));
    return () => clearTimeout(rensning);
  }, []);

  // Fokus går till det som ska göras härnäst. Hela läget följs, så att samma fel två gånger flyttar fokus två gånger.
  useEffect(() => {
    if (lage.klart || lage.fel?.kod === 'saknas') beskedet.current?.focus();
    else if (lage.brist) ({ losenord, upprepat })[lage.brist].current?.focus();
    else if (lage.fel) (lage.fel.kod === 'okant' ? inloggningslank : losenord).current?.focus();
  }, [lage]);

  function skicka(handelse: SyntheticEvent<HTMLFormElement>) {
    handelse.preventDefault();
    if (losenord.current && upprepat.current) void val.valj({ losenord: losenord.current, upprepat: upprepat.current });
  }

  return (
    <Ruta nej={brist || fel ? lage : null} ja={klart}>
      {fel?.kod === 'saknas' ? (
        <Lankslut sprak={sprak} rubrik={beskedet} />
      ) : klart ? (
        <div className="grid gap-3">
          <h2 ref={beskedet} tabIndex={-1} className="text-2xl">{ord.klart.rubrik}</h2>
          <p className="text-md text-pretty text-skrift/90">{ord.klart.text}</p>
          <Lankknapp href={inloggningsvag(null)} slag="primar" storlek="stor" className="mt-3 w-full">
            {ord.loggaIn}
          </Lankknapp>
        </div>
      ) : (
        // post, så att lösenordet aldrig kan hamna i adressen.
        <form method="post" action="/api/konto/valj-losenord" onSubmit={skicka}>
          <div className="grid gap-5 liggande:grid-cols-2 liggande:gap-4">
            {/* Ingen maxLength: då kapas det man klistrar in utan ett ord. Felet under fältet säger i stället vad som gäller. */}
            <Falt
              ref={losenord}
              etikett={ord.losenord}
              hjalp={brist === 'losenord' ? undefined : ord.hjalp}
              fel={brist === 'losenord' ? ord.brist.losenord : undefined}
              name="losenord"
              type="password"
              autoComplete="new-password"
              required
              aria-describedby={fel ? felId : undefined}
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
          <Skickarad
            sprak={sprak}
            knapp={ord.valj}
            levande={levande}
            laddar={laddar}
            fel={{
              id: felId,
              text: fel && losenordsfel(fel, sprak),
              lank:
                fel?.kod === 'okant' ? (
                  <a ref={inloggningslank} href={inloggningsvag(null)} aria-describedby={felId} className={LANK}>
                    {ord.loggaIn}
                  </a>
                ) : null,
            }}
            utanSkript={ord.utanSkript}
          />
        </form>
      )}
    </Ruta>
  );
}
