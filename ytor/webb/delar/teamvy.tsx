'use client';

import type { Bolagsroll } from '@scout/grund-bolag';
import { Bekrafta, Falt, Knapp, Kort, Listrad, Marke, Segment, Sektion, Tomt } from '@scout/visning-utseende';
import { useRouter } from 'next/navigation';
import { type SyntheticEvent, useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { andra, bjudIn, oklart, osparat, team as ord } from '../texter/team.ts';
import { useFragaForeUtloggning, useOsparat } from './osparat.ts';
import { inbjudan, skapaTeamandring, type Teaminbjudan, type Teamlage, type Teamrad, VILAR } from './team.ts';

const ROLLER = (['admin', 'member'] as const).map((varde) => ({ varde, namn: ord.roll[varde], rad: bjudIn.rollrad[varde] }));
const TON = { godkant: 'text-godkant', varning: 'text-varning', fel: 'text-fel' } as const;
// aria-disabled och inte disabled: då behåller knappen fokus medan listan hämtas.
const STILLA = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-60';
/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};

type Val = {
  rader: readonly Teamrad[];
  /** Rutten för inbjudan. Medlemmarnas ligger under den. */
  vag: `/api/${string}/team`;
  /** Falskt för den som bara får läsa: då finns inget formulär. */
  farBjudaIn: boolean;
  /** Chefens förvalda roll. null hos bolaget: inget rollval, och ingen roll skickas. */
  forvald: Bolagsroll | null;
  /** Ur läsningen av teamet, och ny varje gång listan hämtas. Skicka igen gäller bara det som sidan har sett. */
  sedd: number;
  /** Falskt tills mejlet är kopplat. */
  mejlPa: boolean;
};

/** Teamet i båda ytorna: listan, det som får göras och Bjud in. */
export function Teamvy({ rader, vag, farBjudaIn, forvald, sedd, mejlPa }: Val) {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const router = useRouter();
  const [hamtar, hamta] = useTransition();
  const [lage, setLage] = useState<Teamlage>(VILAR);
  const [fraga, setFraga] = useState<Teamrad | null>(null);
  const [epost, setEpost] = useState('');
  const [felEpost, setFelEpost] = useState(false);
  const [vald, setVald] = useState<Bolagsroll | null>(null);
  const epostfalt = useRef<HTMLInputElement>(null);
  const bjudknapp = useRef<HTMLButtonElement>(null);
  const lasknapp = useRef<HTMLButtonElement>(null);
  const { fragar, provaLamna, lamna, stanna, slapp, aterstall } = useOsparat(epost.trim() !== '');
  useFragaForeUtloggning(provaLamna);
  const [{ andraMedlem, bjudIn: skicka }] = useState(() =>
    skapaTeamandring({
      vag,
      mejlPa,
      visa(nytt) {
        setLage(nytt);
        if (!nytt.laddar) setFraga(null);
      },
      lasOm: () => hamta(() => router.refresh()),
    }));

  // Frågan är stängd, och knappen som ställde den är låst. Det enda som går att göra är att läsa om.
  useEffect(() => {
    if (lage.last) lasknapp.current?.focus();
  }, [lage.last]);

  const stilla = lage.laddar || lage.last || hamtar;
  const roll = forvald && (vald ?? forvald);
  const val = andra[fraga?.kan ?? 'avstang'];

  async function bjud(kropp: Teaminbjudan) {
    if (!(await skicka(kropp))) return;
    // Skicka igen kan gälla en annan adress än den som nu står i fältet.
    setEpost((nu) => (inbjudan(nu, null)?.epost === kropp.epost ? '' : nu));
    setVald(null);
  }

  function skickaFormularet(handelse: SyntheticEvent) {
    handelse.preventDefault();
    if (stilla) return;
    const kropp = inbjudan(epost, roll);
    setFelEpost(kropp === null);
    if (kropp) void bjud(kropp);
    else epostfalt.current?.focus();
  }

  return (
    <>
      <Sektion rubrik={ord.lista}>
        {rader.length === 0 ? (
          <Tomt rubrik={ord.tomt}>{farBjudaIn ? ord.tomtRad : null}</Tomt>
        ) : (
          <ul aria-label={ord.lista} className="grid gap-3">
            {rader.map((rad) => (
              <Listrad
                key={rad.konto}
                rubrik={
                  <span id={`person-${rad.konto}`} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 wrap-break-word">{rad.namn}</span>
                    {rad.du ? <Marke ton="accent">{ord.du}</Marke> : null}
                  </span>
                }
                rad={rad.roll}
                atgarder={
                  <>
                    <Marke ton={rad.ton}>{rad.lage}</Marke>
                    {rad.kan ? (
                      <Knapp
                        disabled={!levande}
                        aria-disabled={stilla || undefined}
                        aria-describedby={`person-${rad.konto}`}
                        className={STILLA}
                        onClick={() => {
                          if (!stilla) setFraga(rad);
                        }}
                      >
                        {andra[rad.kan].knapp}
                      </Knapp>
                    ) : null}
                  </>
                }
              />
            ))}
          </ul>
        )}
        <div className={lage.besked ? 'mt-4 flex flex-wrap items-center gap-3' : undefined}>
          {/* Rutan finns från början, annars läser skärmläsaren inte upp det som kommer i den. */}
          <output className={lage.besked ? `min-w-0 text-base text-pretty wrap-break-word ${TON[lage.besked.ton]}` : 'sr-only'}>{lage.besked?.text}</output>
          {lage.igen ? (
            <Knapp
              aria-disabled={stilla || undefined}
              className={STILLA}
              onClick={() => {
                if (stilla || !lage.igen) return;
                // Knappen försvinner när svaret kommer, så fokus flyttas innan.
                bjudknapp.current?.focus();
                void bjud({ ...lage.igen, igen: sedd });
              }}
            >
              {bjudIn.igen}
            </Knapp>
          ) : null}
          {lage.last ? (
            <Knapp
              ref={lasknapp}
              onClick={() => {
                slapp();
                location.reload();
              }}
            >
              {oklart.knapp}
            </Knapp>
          ) : null}
        </div>
      </Sektion>

      {farBjudaIn ? (
        <Sektion rubrik={bjudIn.rubrik} rad={mejlPa ? bjudIn.rad : bjudIn.radUtanMejl}>
          <Kort className="max-w-xl">
            {/* post, så att adressen aldrig kan hamna i sidans adress. */}
            <form method="post" noValidate onSubmit={skickaFormularet} className="grid gap-5">
              <Falt
                ref={epostfalt}
                etikett={bjudIn.epost}
                hjalp={forvald ? undefined : bjudIn.blirLasare}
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
                  // Den som svarade Lämna men blev kvar, för att utloggningen misslyckades, får frågan igen.
                  aterstall();
                }}
              />
              {roll ? <Segment etikett={bjudIn.roll} val={ROLLER} valt={roll} onByt={setVald} /> : null}
              <Knapp
                ref={bjudknapp}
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
        rubrik={val.fraga}
        foljder={fraga ? [`${fraga.namn}, ${fraga.roll.toLowerCase()}.`, ...val.foljder] : []}
        knapp={val.knapp}
        arbetar={lage.laddar}
        onJa={() => {
          if (fraga) void andraMedlem(fraga);
        }}
        onAvbryt={() => setFraga(null)}
      />
      <Bekrafta
        oppen={fragar}
        slag="fara"
        rubrik={osparat.rubrik}
        foljder={[osparat.foljd]}
        knapp={osparat.knapp}
        avbryt={osparat.stanna}
        onJa={lamna}
        onAvbryt={stanna}
      />
    </>
  );
}
