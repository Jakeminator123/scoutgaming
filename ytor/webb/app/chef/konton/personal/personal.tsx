'use client';

import { normaliseraEpost } from '@scout/grund-konton/regler';
import { Bekrafta, Falt, Knapp } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { useRouter } from 'next/navigation';
import { type ReactNode, type SyntheticEvent, useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { type Andringslage, skapaAndring } from '../../../../delar/andring.ts';
import { Arbetsrad, Radlista, RADORD } from '../../../../delar/arbetsrad.tsx';
import { Arbetsuppslag, SIST } from '../../../../delar/arbetssida.tsx';
import { Hopplank } from '../../../../delar/hopplank.tsx';
import { Personnamn } from '../../../../delar/teamvy.tsx';
import { meny } from '../../../../texter/chef/meny.ts';
import { bjudIn, gjort as klart, oklart, personal as ord, taBort } from '../../../../texter/chef/personal.ts';
import type { Person } from './personalen.ts';
import { arGammal, foljder, type Gjort, kanTasBort, lasSvar, nejet } from './steg.ts';

const REDO: Andringslage = { laddar: false, last: false, fel: null };
// aria-disabled och inte disabled: då behåller knappen fokus medan listan hämtas.
const STILLA = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-60';
const BJUD_IN = 'bjud-in';
/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};

type Val = {
  /** Flikarna som byter mellan spelare och personal. */
  flikar: ReactNode;
  personer: readonly Person[];
  /** Falskt för en chef utan administratörens roll: då finns inget formulär. */
  farBjudaIn: boolean;
  /** Falskt tills mejlet är kopplat. */
  mejlPa: boolean;
};

/** Listan med Ta bort, och Bjud in på en egen skärm. Allt delar ett lås: ett klick i taget, och inget mer efter ett oklart svar. */
export function Personal({ flikar, personer, farBjudaIn, mejlPa }: Val) {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const router = useRouter();
  const [hamtar, hamta] = useTransition();
  const [lage, setLage] = useState(REDO);
  const [gjort, setGjort] = useState<Gjort | null>(null);
  const [fraga, setFraga] = useState<Person | null>(null);
  const [epost, setEpost] = useState('');
  const [felEpost, setFelEpost] = useState(false);
  // Beskedet står där man tryckte: vid listan eller i formuläret.
  const [vidListan, setVidListan] = useState(false);
  const epostfalt = useRef<HTMLInputElement>(null);
  const beskedsruta = useRef<HTMLOutputElement>(null);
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
    else if (gjort === 'borttagen') beskedsruta.current?.focus();
  }, [lage.last, gjort]);

  const stilla = lage.laddar || lage.last || hamtar;
  const ton = gjort === null ? 'text-fel' : gjort === 'sparad' ? 'text-varning' : 'text-godkant';
  const besked = lage.last ? oklart.besked : lage.fel ? nejet(lage.fel) : gjort && klart[gjort];

  function bjud(handelse: SyntheticEvent) {
    handelse.preventDefault();
    if (stilla) return;
    setVidListan(false);
    const hel = normaliseraEpost(epost);
    setFelEpost(hel === null);
    if (hel === null) epostfalt.current?.focus();
    else void gor('/api/chef/personal', { epost: hel });
  }

  /** Rutan finns från början, annars läser skärmläsaren inte upp det som kommer i den. */
  const beskedet = (har: boolean, ref?: typeof beskedsruta) => {
    const text = har ? besked : null;
    return (
      <div className={text ? 'flex flex-wrap items-center gap-3' : 'contents'}>
        <output ref={ref} tabIndex={-1} className={text ? `min-w-0 text-md text-pretty ${ton}` : 'sr-only'}>
          {text}
        </output>
        {har && lage.last ? (
          <Knapp ref={lasknapp} onClick={() => location.reload()}>
            {oklart.knapp}
          </Knapp>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <Arbetsuppslag vy="plats" rubrik={meny.konton} ingress={ord.ingress} className={farBjudaIn ? undefined : SIST}>
        {flikar}
        {farBjudaIn ? <Hopplank till={BJUD_IN} className="self-start">{bjudIn.rubrik}</Hopplank> : null}
        <section className="grid gap-3">
          <h2 className="sr-only">{ord.lista}</h2>
          {personer.some(({ vantar }) => vantar) ? <p className="text-md text-svag">{ord.vantarRad}</p> : null}
          <Radlista namn={ord.lista}>
            {personer.map((person) => (
              <Arbetsrad
                key={person.id}
                id={`person-${person.id}`}
                namn={<Personnamn {...person} />}
                fakta={person.epost === person.namn ? null : person.epost}
                lage={person.vantar ? ord.vantar : null}
                knapp={
                  kanTasBort(person) ? (
                    <Knapp
                      slag="tyst"
                      disabled={!levande}
                      aria-disabled={stilla || undefined}
                      aria-describedby={`person-${person.id}`}
                      className={klassnamn(RADORD, STILLA)}
                      onClick={() => {
                        if (stilla) return;
                        setVidListan(true);
                        setFraga(person);
                      }}
                    >
                      {taBort.knapp}
                    </Knapp>
                  ) : null
                }
              />
            ))}
          </Radlista>
        </section>
        {beskedet(vidListan, beskedsruta)}
      </Arbetsuppslag>

      {farBjudaIn ? (
        <Arbetsuppslag niva={2} id={BJUD_IN} vy="ansikte" rubrik={bjudIn.rubrik} ingress={mejlPa ? bjudIn.rad : bjudIn.radUtanMejl} className={SIST}>
          {/* post, så att adressen aldrig kan hamna i sidans adress. */}
          <form method="post" noValidate onSubmit={bjud} className="grid w-full max-w-md gap-6">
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
              storlek="stor"
              disabled={!levande}
              aria-disabled={stilla || undefined}
              laddar={lage.laddar && fraga === null}
              className={`justify-self-start ${STILLA}`}
            >
              {bjudIn.knapp}
            </Knapp>
          </form>
          {beskedet(!vidListan)}
        </Arbetsuppslag>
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
