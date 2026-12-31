'use client';

import { normaliseraEpost } from '@scout/grund-konton/regler';
import { Bekrafta, Falt, Knapp, Kort, Listrad, Marke, Sektion } from '@scout/visning-utseende';
import { useRouter } from 'next/navigation';
import { type SyntheticEvent, useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { type Andringslage, skapaAndring } from '../../../../delar/andring.ts';
import { bjudIn, gjort as klart, oklart, personal as ord, taBort } from '../../../../texter/chef/personal.ts';
import type { Person } from './personalen.ts';
import { arGammal, foljder, type Gjort, kanTasBort, lasSvar, nejet } from './steg.ts';

const REDO: Andringslage = { laddar: false, last: false, fel: null };
// aria-disabled och inte disabled: då behåller knappen fokus medan listan hämtas.
const STILLA = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-60';
/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};

type Val = {
  personer: readonly Person[];
  /** Falskt för en chef utan administratörens roll: då finns inget formulär. */
  farBjudaIn: boolean;
  /** Falskt tills mejlet är kopplat. */
  mejlPa: boolean;
};

/** Listan, Ta bort och Bjud in. Allt delar ett lås: ett klick i taget, och inget mer efter ett oklart svar. */
export function Personal({ personer, farBjudaIn, mejlPa }: Val) {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const router = useRouter();
  const [hamtar, hamta] = useTransition();
  const [lage, setLage] = useState(REDO);
  const [gjort, setGjort] = useState<Gjort | null>(null);
  const [fraga, setFraga] = useState<Person | null>(null);
  const [epost, setEpost] = useState('');
  const [felEpost, setFelEpost] = useState(false);
  const epostfalt = useRef<HTMLInputElement>(null);
  const beskedet = useRef<HTMLOutputElement>(null);
  const lasknapp = useRef<HTMLButtonElement>(null);
  const [{ gor }] = useState(() => {
    const lasOm = () => hamta(() => router.refresh());
    return skapaAndring<Gjort>({
      las: lasSvar,
      visa(nytt) {
        setLage(nytt);
        setGjort(null);
        if (!nytt.laddar) setFraga(null);
        if (nytt.fel && arGammal(nytt.fel.kod)) lasOm();
      },
      klar(nytt) {
        setGjort(nytt);
        if (nytt !== 'borttagen') setEpost('');
        lasOm();
      },
    });
  });

  // Knappen som ställde frågan är låst, eller försvinner med sin rad. Fokus går till det som kom i stället.
  useEffect(() => {
    if (lage.last) lasknapp.current?.focus();
    else if (gjort === 'borttagen') beskedet.current?.focus();
  }, [lage.last, gjort]);

  const stilla = lage.laddar || lage.last || hamtar;
  const ton = gjort === null ? 'text-fel' : gjort === 'sparad' ? 'text-varning' : 'text-godkant';
  const besked = lage.last ? oklart.besked : lage.fel ? nejet(lage.fel) : gjort && klart[gjort];

  function bjud(handelse: SyntheticEvent) {
    handelse.preventDefault();
    if (stilla) return;
    const hel = normaliseraEpost(epost);
    setFelEpost(hel === null);
    if (hel === null) epostfalt.current?.focus();
    else void gor('/api/chef/personal', { epost: hel });
  }

  return (
    <>
      <Sektion rubrik={ord.lista} rad={personer.some(({ vantar }) => vantar) ? ord.vantarRad : null}>
        <ul aria-label={ord.lista} className="grid gap-3">
          {personer.map((person) => (
            <Listrad
              key={person.id}
              rubrik={
                <span id={`person-${person.id}`} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 wrap-break-word">{person.namn}</span>
                  {person.du ? <Marke ton="accent">{ord.du}</Marke> : null}
                </span>
              }
              rad={person.epost === person.namn ? null : person.epost}
              atgarder={
                <>
                  {person.vantar ? <Marke>{ord.vantar}</Marke> : null}
                  {kanTasBort(person) ? (
                    <Knapp
                      disabled={!levande}
                      aria-disabled={stilla || undefined}
                      aria-describedby={`person-${person.id}`}
                      className={STILLA}
                      onClick={() => {
                        if (!stilla) setFraga(person);
                      }}
                    >
                      {taBort.knapp}
                    </Knapp>
                  ) : null}
                </>
              }
            />
          ))}
        </ul>
        <div className={besked ? 'mt-4 flex flex-wrap items-center gap-3' : undefined}>
          {/* Rutan finns från början, annars läser skärmläsaren inte upp det som kommer i den. */}
          <output ref={beskedet} tabIndex={-1} className={besked ? `min-w-0 text-base text-pretty ${ton}` : 'sr-only'}>
            {besked}
          </output>
          {lage.last ? (
            <Knapp ref={lasknapp} onClick={() => location.reload()}>
              {oklart.knapp}
            </Knapp>
          ) : null}
        </div>
      </Sektion>

      {farBjudaIn ? (
        <Sektion rubrik={bjudIn.rubrik} rad={mejlPa ? bjudIn.rad : bjudIn.radUtanMejl}>
          <Kort className="max-w-xl">
            {/* post, så att adressen aldrig kan hamna i sidans adress. */}
            <form method="post" noValidate onSubmit={bjud} className="grid gap-5">
              <Falt
                ref={epostfalt}
                etikett={bjudIn.epost}
                hjalp={bjudIn.hjalp}
                fel={felEpost ? bjudIn.felEpost : undefined}
                name="epost"
                type="email"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                readOnly={lage.laddar}
                value={epost}
                onChange={({ target }) => {
                  setEpost(target.value);
                  setFelEpost(false);
                }}
              />
              <Knapp
                type="submit"
                slag="primar"
                disabled={!levande}
                aria-disabled={stilla || undefined}
                laddar={lage.laddar && fraga === null}
                className={`justify-self-start max-sm:w-full ${STILLA}`}
              >
                {bjudIn.knapp}
              </Knapp>
            </form>
          </Kort>
        </Sektion>
      ) : null}

      <Bekrafta
        oppen={fraga !== null}
        slag="fara"
        rubrik={taBort.fraga(fraga?.namn ?? '')}
        foljder={foljder({ vantar: fraga?.vantar ?? false }, mejlPa)}
        knapp={taBort.knapp}
        arbetar={lage.laddar}
        onJa={() => {
          if (fraga) void gor('/api/chef/personal/ta-bort', { konto: fraga.id });
        }}
        onAvbryt={() => setFraga(null)}
      />
    </>
  );
}
