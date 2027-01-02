'use client';

import type { Bolagsroll } from '@scout/grund-bolag';
import { Bekrafta, Falt, Knapp, Segment } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { useRouter } from 'next/navigation';
import { type ReactNode, type SyntheticEvent, useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { andra, bjudIn, oklart, osparat, team as ord } from '../texter/team.ts';
import { Arbetsrad, Avvikelse, Listbesked, Radlista, RADORD } from './arbetsrad.tsx';
import { Arbetsuppslag, SIST } from './arbetssida.tsx';
import { Hopplank } from './hopplank.tsx';
import { useFragaForeUtloggning, useOsparat } from './osparat.ts';
import { inbjudan, skapaTeamandring, type Teaminbjudan, type Teamlage, type Teamrad, VILAR } from './team.ts';

const ROLLER = (['admin', 'member'] as const).map((varde) => ({ varde, namn: ord.roll[varde], rad: bjudIn.rollrad[varde] }));
const TON = { godkant: 'text-godkant', varning: 'text-varning', fel: 'text-fel' } as const;
// aria-disabled och inte disabled: då behåller knappen fokus medan listan hämtas.
const STILLA = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-60';
const BJUD_IN = 'bjud-in';
/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};

type Val = {
  ingress: string;
  /** Vägen tillbaka, hos chefen. */
  ovan?: ReactNode;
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

/** Teamet i båda ytorna: listan med det som får göras, och Bjud in på en egen skärm. */
export function Teamvy({ ingress, ovan, rader, vag, farBjudaIn, forvald, sedd, mejlPa }: Val) {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const router = useRouter();
  const [hamtar, hamta] = useTransition();
  const [lage, setLage] = useState<Teamlage>(VILAR);
  const [fraga, setFraga] = useState<Teamrad | null>(null);
  const [epost, setEpost] = useState('');
  const [felEpost, setFelEpost] = useState(false);
  const [vald, setVald] = useState<Bolagsroll | null>(null);
  // Beskedet står där man tryckte: vid listan eller i formuläret.
  const [vidListan, setVidListan] = useState(false);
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
    setVidListan(false);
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

  /** Rutan finns från början, annars läser skärmläsaren inte upp det som kommer i den. */
  const beskedet = (har: boolean) => {
    const besked = har ? lage.besked : null;
    return (
      <div className={besked ? 'flex flex-wrap items-center gap-3' : 'contents'}>
        <output className={besked ? `min-w-0 text-md text-pretty wrap-break-word ${TON[besked.ton]}` : 'sr-only'}>{besked?.text}</output>
        {har && lage.igen ? (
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
        {har && lage.last ? (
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
    );
  };

  return (
    <>
      <Arbetsuppslag vy="plats" ovan={ovan} rubrik={ord.rubrik} ingress={ingress} className={farBjudaIn ? undefined : SIST}>
        {farBjudaIn ? <Hopplank till={BJUD_IN} className="self-start">{bjudIn.rubrik}</Hopplank> : null}
        {rader.length === 0 ? (
          <Listbesked rubrik={ord.tomt}>{farBjudaIn ? ord.tomtRad : null}</Listbesked>
        ) : (
          <Radlista namn={ord.lista}>
            {rader.map((rad) => (
              <Arbetsrad
                key={rad.konto}
                id={`person-${rad.konto}`}
                namn={<Personnamn {...rad} />}
                fakta={rad.roll}
                lage={rad.ton === 'varning' ? <Avvikelse>{rad.lage}</Avvikelse> : rad.lage}
                knapp={
                  rad.kan ? (
                    <Knapp
                      slag="tyst"
                      disabled={!levande}
                      aria-disabled={stilla || undefined}
                      aria-describedby={`person-${rad.konto}`}
                      className={klassnamn(RADORD, STILLA)}
                      onClick={() => {
                        if (stilla) return;
                        setVidListan(true);
                        setFraga(rad);
                      }}
                    >
                      {andra[rad.kan].knapp}
                    </Knapp>
                  ) : null
                }
              />
            ))}
          </Radlista>
        )}
        {beskedet(vidListan)}
      </Arbetsuppslag>

      {farBjudaIn ? (
        <Arbetsuppslag niva={2} id={BJUD_IN} vy="ansikte" rubrik={bjudIn.rubrik} ingress={mejlPa ? bjudIn.rad : bjudIn.radUtanMejl} className={SIST}>
          {/* post, så att adressen aldrig kan hamna i sidans adress. */}
          <form method="post" noValidate onSubmit={skickaFormularet} className="grid w-full max-w-md gap-6">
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

/** Namnet, och ett tyst Du på den egna raden. */
export const Personnamn = ({ namn, du }: { namn: string; du: boolean }) => (
  <span className="flex flex-wrap items-baseline gap-x-3">
    <span className="min-w-0 wrap-break-word">{namn}</span>
    {du ? <span className="font-text text-md font-normal text-svag">{ord.du}</span> : null}
  </span>
);
