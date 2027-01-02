'use client';

import type { Sparadscen } from '@scout/innehall-scener/format';
import { Fel, Knapp, Lankknapp, Vantar } from '@scout/visning-utseende';
import { Bock, Varningsikon } from '@scout/visning-utseende/ikoner';
import { useSearchParams } from 'next/navigation';
import { type ReactNode, useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { Storyta } from '../../../delar/arbetssida.tsx';
import { Utkastbild } from '../../../delar/utkastbild.tsx';
import { lasPekaren, scenlank, type Scenpekare } from '../../../scenadress.ts';
import type { Bolagsrad, Forkontrollsvar, Kvittosvar } from '../../../scenrutter.ts';
import { studioadress } from '../../../steg.ts';
import { laggUt as ord } from '../../../texter/lagg-ut.ts';
import { spara } from '../../../texter/spara.ts';
import type { Utbud } from '../../../utbud.ts';
import { senasteScenen } from '../4-gra-studio/scenminnet.ts';
import { type Scenfiler, type Scenlage, skapaTrycket } from './bild.ts';
import { Brister, Foljder } from './foljder.tsx';
import { Kvitto } from './kvitto.tsx';
import { forvalda, hindret, kolla, type Kollutfall, type Laggutfall } from './laggforsok.ts';
import { Scenyta } from './scenyta.tsx';

type Felet<T> = T extends { lage: 'fel'; fel: infer F } ? F : never;
/** okand: servern ritar sidan, och vet inte vilken scen fliken minns. */
type Vy =
  | { lage: 'okand' }
  | { lage: 'ingen' }
  | { lage: 'hamtar' }
  | { lage: 'val'; svar: Forkontrollsvar }
  | { lage: 'krock'; scen: Sparadscen }
  | { lage: 'klar'; scen: Sparadscen; kvitto: Kvittosvar; iLobbyn: boolean }
  | { lage: 'fel'; fel: Felet<Kollutfall> };

const STEG_4 = studioadress('/4-gra-studio');
const DINA_SCENER = studioadress('/bibliotek/scener');

/**
 * Steg 5: scenen som är sparad, vilka bolag som får den, vad som händer och kvittot. `exempel` visas när ingen scen är vald.
 * `bildGarAttSpara` är falskt när servern inte har någonstans att lägga scenens bild.
 */
export function LaggUt({ utbud, filer, bildGarAttSpara, exempel }: { utbud: Utbud; filer: Scenfiler; bildGarAttSpara: boolean; exempel: ReactNode }) {
  const fraga = useSearchParams();
  const [vy, setVy] = useState<Vy>(() => ({ lage: lasPekaren(fraga) ? 'hamtar' : 'okand' }));
  /** Det sparade som man valde i krocken. Det går före adressen och fliken. */
  const [nyare, setNyare] = useState<Scenpekare | null>(null);
  /** Efter ett tryck är knappen borta, och då tar scenens namn fokus. */
  const [omgang, setOmgang] = useState(0);
  /** Scenen i 3D, som bilden tas ur. Null medan ingen scen visas. */
  const [scenlage, setScenlage] = useState<Scenlage | null>(null);

  const hamta = useEffectEvent(async (avbrott: AbortSignal) => {
    const pekare = nyare ?? lasPekaren(fraga) ?? senasteScenen();
    if (!pekare) return setVy({ lage: 'ingen' });
    setVy({ lage: 'hamtar' });
    const utfall = await kolla(pekare, { avbrott });
    // Sidan är stängd, eller har frågat en gång till. Ett sent svar får inte byta ut det som syns.
    if (avbrott.aborted) return;
    setVy(utfall.lage === 'klar' ? { lage: 'val', svar: utfall.svar } : utfall);
  });
  useEffect(() => {
    const styr = new AbortController();
    const vantar = setTimeout(() => void hamta(styr.signal));
    return () => {
      clearTimeout(vantar);
      styr.abort();
    };
  }, [omgang]);
  const igen = () => {
    setVy({ lage: 'hamtar' });
    setOmgang(omgang + 1);
  };

  /** Utan val minns fliken sina egna i steg 4. Kom scenen ur adressen känner fliken inte till den, och då följer den med. */
  const tillSteg4 = ({ id, revision, utkast }: Sparadscen): string => (lasPekaren(fraga) && utkast ? STEG_4 + scenlank(utkast, { id, revision }) : STEG_4);

  if (vy.lage === 'okand' || vy.lage === 'ingen') {
    return (
      // Bilden tar sin plats på en gång, men syns först när det är säkert att ingen scen är vald.
      <div className={vy.lage === 'okand' ? 'opacity-0' : undefined}>
        <Storyta yta={exempel}>
          <div className="flex min-w-0 flex-col items-start gap-4">
            <h2 className="text-2xl">{ord.ingen.rubrik}</h2>
            <p className="text-md text-pretty text-svag">{ord.ingen.rad}</p>
            <div className="mt-2 flex flex-wrap gap-3">
              <Lankknapp href={STEG_4} slag="primar" storlek="stor">
                {ord.ingen.sattIhop}
              </Lankknapp>
              <Lankknapp href={DINA_SCENER} storlek="stor">{spara.dinaScener}</Lankknapp>
            </div>
          </div>
        </Storyta>
      </div>
    );
  }
  if (vy.lage === 'hamtar') return <Vantar namn={ord.hamtar} />;
  if (vy.lage === 'fel') {
    const gorOm = vy.fel === 'olast' || vy.fel === 'samtidigt';
    return (
      <Fel
        atgard={
          <>
            {gorOm ? <Knapp onClick={igen}>{ord.igen}</Knapp> : null}
            <Lankknapp href={DINA_SCENER}>{spara.dinaScener}</Lankknapp>
          </>
        }
      >
        {ord.fel[vy.fel]}
      </Fel>
    );
  }
  if (vy.lage === 'krock') {
    const { scen } = vy;
    return (
      <Krocken
        scen={scen}
        utbud={utbud}
        tillSteg4={tillSteg4(scen)}
        onFortsatt={() => {
          setNyare({ id: scen.id, revision: scen.revision });
          igen();
        }}
      />
    );
  }
  const scen = vy.lage === 'val' ? vy.svar.scen : vy.scen;
  return (
    <Storyta
      yta={
        <Scenkortet
          scen={scen}
          utbud={utbud}
          filer={filer}
          vidLage={setScenlage}
          utlagd={vy.lage === 'klar'}
          fokus={vy.lage === 'val' && omgang > 0}
          tillSteg4={tillSteg4(scen)}
        />
      }
    >
      {vy.lage === 'klar' ? (
        <Kvitto kvitto={vy.kvitto} iLobbyn={vy.iLobbyn} onFler={igen} />
      ) : (
        <Valen svar={vy.svar} scenlage={scenlage} bildGarAttSpara={bildGarAttSpara} onVy={setVy} />
      )}
    </Storyta>
  );
}

/** Scenens bild och namn. En scen som låstes utanför studion har inga val, och då finns ingen bild att rita. */
function Scenkortet(
  { scen: { namn, utkast }, utbud, filer, vidLage, utlagd, fokus, tillSteg4 }: {
    scen: Sparadscen; utbud: Utbud; filer: Scenfiler; vidLage: (lage: Scenlage | null) => void; utlagd: boolean; fokus: boolean; tillSteg4: string;
  },
) {
  const rubrik = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (fokus) rubrik.current?.focus();
  }, [fokus]);
  return (
    <div className="min-w-0">
      {utkast ? (
        <div className="overflow-hidden rounded-lg">
          <Scenyta utkast={utkast} utbud={utbud} filer={filer} vidLage={vidLage} />
        </div>
      ) : null}
      <div className={`flex flex-wrap items-start justify-between gap-x-8 gap-y-3 ${utkast ? 'mt-5' : ''}`}>
        <div className="min-w-0">
          <p className="sr-only">{ord.scen}</p>
          <h2 ref={rubrik} tabIndex={-1} className="max-w-full text-2xl wrap-anywhere">
            {namn}
          </h2>
          {utlagd ? null : <p className="mt-1.5 text-md text-pretty text-svag">{ord.sparat}</p>}
        </div>
        <Lankknapp href={tillSteg4}>{ord.andra}</Lankknapp>
      </div>
    </div>
  );
}

/** Någon annan har sparat scenen. Samma ram som krocken i steg 4, men här finns inget eget att välja på: det ligger kvar där. */
function Krocken({ scen: { namn, utkast }, utbud, tillSteg4, onFortsatt }: { scen: Sparadscen; utbud: Utbud; tillSteg4: string; onFortsatt: () => void }) {
  const id = useId();
  const rubrik = useRef<HTMLHeadingElement>(null);
  useEffect(() => rubrik.current?.focus(), []);
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-5 rounded-xl border border-varning/40 bg-varning/10 p-4 sm:p-5">
      <div className="min-w-0">
        <h2 ref={rubrik} id={id} tabIndex={-1} className="text-xl">
          {ord.krock.rubrik}
        </h2>
        <p className="mt-1 text-base text-svag">{ord.krock.rad}</p>
      </div>
      <div className="max-w-md min-w-0 overflow-hidden rounded-xl border border-linje bg-yta">
        {utkast ? <Utkastbild utkast={utkast} utbud={utbud} /> : null}
        <p className="p-4 font-rubrik text-xl font-medium wrap-anywhere">{namn}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Knapp slag="primar" onClick={onFortsatt}>
          {ord.krock.visa}
        </Knapp>
        <Lankknapp href={tillSteg4}>{ord.andra}</Lankknapp>
      </div>
    </section>
  );
}

/** Bolagen, vad som händer och knappen. */
function Valen(
  { svar, scenlage, bildGarAttSpara, onVy }: { svar: Forkontrollsvar; scenlage: Scenlage | null; bildGarAttSpara: boolean; onVy: (vy: Vy) => void },
) {
  const id = useId();
  const [valda, setValda] = useState(() => forvalda(svar.bolag));
  /** Bristerna som servern sade efter trycket. Något ändrades sedan sidan öppnades. */
  const [sena, setSena] = useState<readonly string[] | null>(null);
  const [fel, setFel] = useState<Felet<Laggutfall> | null>(null);
  const [skickar, setSkickar] = useState(false);
  const [forsok] = useState(() => skapaTrycket());
  const nu = sena ? { ...svar, brister: [...sena] } : svar;
  const hinder = hindret(nu, valda);
  // Är valen redan utlagda blir det ingen ny utläggning, och den som finns behåller sin bild.
  const ta = svar.andrad && bildGarAttSpara && scenlage && scenlage.slag !== 'ingen' ? scenlage.ta : null;
  const utanBild = svar.andrad && nu.brister.length === 0 && (!bildGarAttSpara || scenlage?.slag === 'ingen');

  const laggUt = async () => {
    setFel(null);
    setSkickar(true);
    const utfall = await forsok(svar, valda, ta);
    if (utfall.lage === 'pagar') return;
    setSkickar(false);
    if (utfall.lage === 'fel') return setFel(utfall.fel);
    if (utfall.lage === 'brister') return setSena(utfall.brister);
    if (utfall.lage === 'krock') return onVy(utfall);
    const iLobbyn = utfall.kvitto.scoutspel !== null || svar.bolag.some(({ scout, lage }) => scout && lage === 'har');
    onVy({ lage: 'klar', scen: svar.scen, kvitto: utfall.kvitto, iLobbyn });
  };

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <fieldset disabled={skickar} className="min-w-0">
        <legend className="mb-4 font-rubrik text-2xl leading-tight font-medium">{ord.bolag}</legend>
        <div className="border-t border-linje">
          {svar.bolag.toSorted((a, b) => Number(b.scout) - Number(a.scout)).map((bolag) => (
            <Bolaget
              key={bolag.id}
              bolag={bolag}
              vald={valda.includes(bolag.id)}
              onByt={(ja) => {
                setValda(ja ? [...valda, bolag.id] : valda.filter((ett) => ett !== bolag.id));
                setFel(null);
              }}
            />
          ))}
        </div>
      </fieldset>
      {nu.brister.length > 0 ? (
        <Brister brister={nu.brister} fokus={sena !== null} />
      ) : (
        <Foljder svar={svar} valda={svar.bolag.filter((bolag) => valda.includes(bolag.id))} />
      )}
      <div className="flex flex-col gap-3">
        <Knapp slag="primar" storlek="stor" className="w-full" laddar={skickar} disabled={hinder !== null} aria-describedby={id} onClick={() => void laggUt()}>
          {ord.knapp}
        </Knapp>
        {/* Finns från början, så att skärmläsaren läser det som kommer. */}
        <output id={id} className="block text-md text-pretty text-svag empty:hidden">
          {hinder && <span className="block">{ord.hinder[hinder]}</span>}
          {utanBild ? <span className="block">{ord.utanBild}</span> : null}
        </output>
        {fel === null ? null : (
          <p role="alert" className="flex items-start gap-2 text-md text-pretty text-fel">
            <Varningsikon aria-hidden className="mt-1 size-4 shrink-0" />
            <span className="min-w-0">{ord.fel[fel]}</span>
          </p>
        )}
      </div>
    </div>
  );
}

/** Ett bolag som går att välja är en rad att kryssa i. De andra är bara text, så att de inte ser ut som ett val. */
function Bolaget({ bolag: { namn, scout, lage }, vald, onByt }: { bolag: Bolagsrad; vald: boolean; onByt: (vald: boolean) => void }) {
  if (lage !== 'valbart') {
    return (
      <div className="flex min-h-16 flex-col justify-center border-b border-linje py-3 wrap-anywhere">
        <p className="text-md font-medium text-svag">{namn}</p>
        <p className="mt-0.5 text-base text-svag">{lage === 'avstangt' ? ord.avstangt : scout ? ord.harScout : ord.har}</p>
      </div>
    );
  }
  return (
    <label className="group relative flex min-h-16 cursor-pointer items-center gap-4 border-b border-linje py-3">
      <span
        aria-hidden
        className={`grid size-6 shrink-0 place-items-center rounded-sm border-2 transition-colors duration-200 [&_svg]:size-4 ${vald ? 'border-accent bg-accent text-pa-accent' : 'border-faltkant group-hover:border-skrift'}`}
      >
        {vald ? <Bock strokeWidth={3} /> : null}
      </span>
      <span className="min-w-0 text-lg font-medium wrap-anywhere">{namn}</span>
      {/* Ligger osynlig över hela raden, och bär fokus och tryckytan. */}
      <input
        type="checkbox"
        checked={vald}
        onChange={({ target }) => onByt(target.checked)}
        className="absolute inset-0 size-full cursor-pointer appearance-none rounded-sm disabled:cursor-progress"
      />
    </label>
  );
}
