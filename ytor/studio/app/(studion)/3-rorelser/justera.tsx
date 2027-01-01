'use client';

import { Fel, Knapp, Lankknapp, Segment, Tomt, Vantar } from '@scout/visning-utseende';
import { type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { justera as ord } from '../../../texter/justera.ts';
import type { Spelunderlag } from './dockscen.ts';
import { grannarna, type Vald } from './grannar.ts';
import type { Besked, Del, farJusteras } from './justering.ts';
import { Justerlinje } from './justerlinje.tsx';
import { type Handtag, type Justerlage, type Justerscen, skapaJusterscen } from './justerscen.ts';
import type { Ruta, Urval } from './karta.ts';

/** Ett handtag är en hand, dealerns egen höger eller vänster, eller punkten hon ser på. */
type Vem = 'R' | 'L' | 'blick';
const HANDTAGEN: Readonly<Record<Del, readonly Vem[]>> = { hand: ['R', 'L'], blick: ['blick'] };
const DELAR = (['hand', 'blick'] as const).map((varde) => ({ varde, namn: ord.delar[varde] }));

/** CSS-punkter per tryck på en piltangent, utan och med Skift. */
const LITET = 3;
const STORT = 15;
const HALL: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** Rör sig musen mindre än så här, i CSS-punkter, är det ett klick och inget drag. */
const KLICK = 2;

type Justeras = { vald: Vald; rutor: readonly Ruta[]; urval: Urval; spelas: Spelunderlag; onKlar: () => void };

/**
 * Knappen på ett klipp som går att justera, och en mening på en film. Utan spår (`harSpar`) säger den Kommer, för då har läget inget
 * att räkna ur. `fokus` är sant när läget just har stängts.
 */
export function Justerknapp({ far, harSpar, fokus, onOppna }: { far: ReturnType<typeof farJusteras>; harSpar: boolean; fokus: boolean; onOppna: () => void }): ReactNode {
  const knapp = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (fokus) knapp.current?.focus();
  }, [fokus]);
  if (far === 'film') return <p className="text-base text-pretty text-svag">{ord.film}</p>;
  if (far === 'nej') return null;
  return (
    <div>
      {harSpar ? (
        <Knapp ref={knapp} onClick={onOppna}>
          {ord.knapp}
        </Knapp>
      ) : (
        <Lankknapp kommer>{ord.knapp}</Lankknapp>
      )}
    </div>
  );
}

type Fritider = Extract<Justerlage, { slag: 'klar' }>['friTid'];
const arForKort = (friTid: Fritider): boolean => Object.values(friTid).every((tid) => tid === null);
/** Varför ett handtag är låst, eller båda händernas. */
function varfor(vilka: Vem | 'bada', friTid: Fritider): string {
  if (arForKort(friTid)) return ord.forKort;
  const gar = vilka === 'bada' ? friTid.R !== null || friTid.L !== null : friTid[vilka] !== null;
  return (gar ? ord.last : ord.lastHela)[vilka];
}

/** Läget i klippkortet: dealern i 3D, handtagen, tidslinjen och det som blev. Inget sparas. Ett nytt försök får en ny yta. */
export function Justera(val: Justeras): ReactNode {
  const [forsok, setForsok] = useState(0);
  return <Laget key={forsok} {...val} igen={() => setForsok(forsok + 1)} />;
}

function Laget({ vald, rutor, urval, spelas, onKlar, igen }: Justeras & { igen: () => void }) {
  const rubrik = useRef<HTMLHeadingElement>(null);
  const figur = useRef<HTMLElement>(null);
  const duk = useRef<HTMLCanvasElement>(null);
  const rubrikId = useId();
  const [scen, setScen] = useState<Justerscen | null>(null);
  const [lage, setLage] = useState<Justerlage>({ slag: 'hamtar' });
  const [del, setDel] = useState<Del>('hand');
  const [huvud, setHuvud] = useState(true);
  /** Medan musen håller i ett handtag är inget mätt än. */
  const [haller, setHaller] = useState(false);
  // Det som gällde när läget öppnades. Annars försvann dragen när man ändrade ett filter på kartan.
  const [start] = useState(() => ({ spelas, foljd: { vald, ...grannarna(rutor, vald, urval) } }));

  useEffect(() => {
    if (!duk.current) return;
    const egen = skapaJusterscen(duk.current, start.spelas, start.foljd, setLage);
    setScen(egen);
    return () => egen.stang();
  }, [start]);
  // Knappen som öppnade läget är borta. Rubriken säger var man är, och nästa Tab går till valen. Läget rullas fram helt.
  useEffect(() => {
    rubrik.current?.focus({ preventScroll: true });
    rubrik.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, []);

  const klar = lage.slag === 'klar' ? lage : null;
  const stopp = lage.slag === 'saknas' || lage.slag === 'fel';
  // Medan något spelas eller jämförs finns inget att dra i.
  const handtag = klar && !klar.spelar && !klar.forut ? klar.handtag : null;
  const lasta = HANDTAGEN[del].filter((vem) => handtag?.[vem]?.fri === false);
  const fritt = klar
    ? lasta.flatMap((vem) => (klar.friTid[vem] === null ? [] : [{ vem, tid: klar.friTid[vem] }])).toSorted((a, b) => Math.abs(a.tid - klar.tid) - Math.abs(b.tid - klar.tid))[0]
    : undefined;
  const tillFritt = ({ vem, tid }: NonNullable<typeof fritt>) => (): void => {
    // Knappen försvinner när inget är låst. Fokus går till handtaget, så att piltangenterna flyttar det direkt.
    figur.current?.querySelector<HTMLElement>(`[data-handtag="${vem}"]`)?.focus();
    scen?.tid(tid);
  };
  const dra = (vem: Vem) => (dx: number, dy: number): void => scen?.dra(del, vem === 'blick' ? null : vem, dx, dy, huvud);
  return (
    <section aria-labelledby={rubrikId} data-justera={lage.slag} className="flex min-w-0 flex-col gap-5">
      <div>
        <h3 ref={rubrik} id={rubrikId} tabIndex={-1} className="scroll-mt-4 text-lg">
          {ord.rubrik}
        </h3>
        <p className="mt-1 text-base text-pretty text-svag">{ord.ingetSparas}</p>
      </div>
      {stopp ? null : (
        <div className="md:hidden">
          <p className="text-md font-medium">{ord.dator}</p>
          <p className="mt-1 text-base text-pretty text-svag">{ord.datorRad}</p>
        </div>
      )}
      {klar ? (
        <div className="flex min-w-0 flex-col gap-3 max-md:hidden">
          <Segment etikett={ord.flytta} val={DELAR} valt={del} onByt={setDel} />
          {arForKort(klar.friTid) ? null : <p className="text-base text-pretty text-svag">{ord.hjalp[del]}</p>}
        </div>
      ) : null}
      <figure
        ref={figur}
        aria-label={ord.scenen}
        className={`relative w-full overflow-hidden rounded-lg border border-linje bg-yta ${stopp ? '' : 'aspect-4/3'}`}
      >
        <canvas ref={duk} className="absolute inset-0 block size-full" />
        {handtag ? (
          <div className="max-md:hidden">
            {HANDTAGEN[del].map((vem) => handtag[vem] && <Handtaget key={vem} vem={vem} handtag={handtag[vem]} last={varfor(vem, klar!.friTid)} dra={dra(vem)} slapp={() => scen?.slapp()} vidHall={setHaller} />)}
          </div>
        ) : null}
        {klar ? null : (
          // Ett stopp får den höjd det behöver, så att texten alltid syns.
          <div className={`grid place-items-center bg-yta ${stopp ? 'relative' : 'absolute inset-0'}`}>
            {lage.slag === 'saknas' ? <Tomt rubrik={ord.saknas}>{ord.saknasRad}</Tomt> : null}
            {lage.slag === 'fel' ? <Fel rubrik={ord.gickInte} atgard={<Knapp onClick={igen}>{ord.igen}</Knapp>} /> : null}
            {lage.slag === 'hamtar' ? <Vantar namn={ord.hamtar} /> : null}
          </div>
        )}
      </figure>
      {/* Plats för båda raderna och knappen, så att tidslinjen inte flyttar sig medan man drar i den. */}
      <div className="flex flex-col gap-1 md:min-h-18">
        <output className="block text-md font-medium text-pretty">{haller ? ord.haller : klar ? raden(klar, start.foljd.fore !== null || start.foljd.efter !== null) : null}</output>
        {klar && lasta[0] ? (
          <div className="flex items-center gap-3 max-md:hidden">
            <p className="min-w-0 flex-1 text-base text-pretty text-svag">{varfor(lasta.length > 1 ? 'bada' : lasta[0], klar.friTid)}</p>
            {fritt ? <Knapp onClick={tillFritt(fritt)}>{ord.tillFriTid}</Knapp> : null}
          </div>
        ) : null}
        {del === 'blick' && handtag && !handtag.blick ? <p className="text-base text-pretty text-svag max-md:hidden">{ord.blickenSynsInte}</p> : null}
      </div>
      {/* Under bilden, så att den ligger still när man byter mellan Hand och Blick. */}
      {klar && del === 'blick' ? <Huvudkryss vald={huvud} onByt={setHuvud} /> : null}
      {klar && scen ? <Justerlinje lage={klar} scen={scen} /> : null}
      <Knapp className="self-start" onClick={onKlar}>
        {ord.klar}
      </Knapp>
    </section>
  );
}

const Huvudkryss = ({ vald, onByt }: { vald: boolean; onByt: (vald: boolean) => void }) => (
  <label className="flex min-h-14 cursor-pointer items-center gap-4 rounded-lg border border-faltkant bg-dampad px-4 py-3 transition-colors duration-150 hover:bg-upphojd has-checked:border-accent max-md:hidden">
    <input type="checkbox" checked={vald} onChange={(handelse) => onByt(handelse.target.checked)} className="size-6 shrink-0 accent-accent" />
    <span className="min-w-0 text-md font-medium wrap-break-word">{ord.huvudet}</span>
    <span className="ml-auto text-sm text-svag">{ord.huvudetNar}</span>
  </label>
);

/** En knapp ovanpå bilden som går att dra i, med musen eller piltangenterna. Ett låst handtag går att nå, och säger varför det är låst. */
function Handtaget({ vem, handtag: { x, y, fri }, last, dra, slapp, vidHall }: {
  vem: Vem; handtag: Handtag; last: string; dra: (dx: number, dy: number) => void; slapp: () => void; vidHall: (haller: boolean) => void;
}) {
  const skal = useId();
  /** Där musen tog tag, och hur långt tangenterna har flyttat. */
  const mus = useRef<{ x: number; y: number } | null>(null);
  const tangent = useRef<{ dx: number; dy: number } | null>(null);
  const drar = useRef(false);
  const flytta = (dx: number, dy: number): void => {
    drar.current = true;
    dra(dx, dy);
  };
  const slut = (): void => {
    mus.current = null;
    tangent.current = null;
    if (!drar.current) return;
    drar.current = false;
    vidHall(false);
    slapp();
  };
  const vidMusen = (handelse: PointerEvent): void => {
    if (!mus.current) return;
    const [dx, dy] = [handelse.clientX - mus.current.x, handelse.clientY - mus.current.y];
    if (!drar.current && Math.hypot(dx, dy) < KLICK) return;
    if (fri) vidHall(true);
    flytta(dx, dy);
  };
  const vidTangent = (handelse: KeyboardEvent): void => {
    const hall = HALL[handelse.key];
    if (!hall) return;
    handelse.preventDefault();
    if (mus.current) return;
    const steg = handelse.shiftKey ? STORT : LITET;
    const { dx, dy } = tangent.current ?? { dx: 0, dy: 0 };
    tangent.current = { dx: dx + hall[0] * steg, dy: dy + hall[1] * steg };
    flytta(tangent.current.dx, tangent.current.dy);
  };
  return (
    <button
      type="button"
      aria-label={ord.handtag[vem]}
      aria-describedby={fri ? undefined : skal}
      aria-disabled={!fri || undefined}
      data-handtag={vem}
      // Mitten av knappen ligger på handen, men knappen stannar vid bildens kant. Den är 44 punkter, också när det som syns är mindre.
      style={{ left: `clamp(0px, ${x - 22}px, 100% - 44px)`, top: `clamp(0px, ${y - 22}px, 100% - 44px)` }}
      className="group absolute grid size-11 touch-none select-none place-items-center rounded-full not-aria-disabled:cursor-grab not-aria-disabled:active:cursor-grabbing aria-disabled:cursor-not-allowed"
      onPointerDown={(handelse) => {
        if (handelse.button !== 0) return;
        handelse.currentTarget.setPointerCapture(handelse.pointerId);
        mus.current = { x: handelse.clientX, y: handelse.clientY };
      }}
      onPointerMove={vidMusen}
      onLostPointerCapture={slut}
      onKeyDown={vidTangent}
      onKeyUp={(handelse) => Object.hasOwn(HALL, handelse.key) && slut()}
      onBlur={slut}
    >
      <span
        aria-hidden
        className="grid size-7 place-items-center rounded-full border-2 border-accent bg-bakgrund/80 text-sm font-semibold text-accent group-hover:bg-bakgrund group-aria-disabled:border-dashed group-aria-disabled:border-svag group-aria-disabled:text-svag"
      >
        {ord.tecken[vem] ?? <span className="size-2 rounded-full bg-current" />}
      </span>
      {fri ? null : (
        <span id={skal} hidden>
          {last}
        </span>
      )}
    </button>
  );
}

/** Det som står under bilden: det som spelas, eller vad som blev av det senaste draget. */
function raden({ spelar, forut, gickInte, besked: { slag, cm, begart, regel, del } }: Extract<Justerlage, { slag: 'klar' }>, medGrannar: boolean): string {
  if (spelar) return medGrannar ? ord.spelar : ord.spelarEnsam;
  if (gickInte) return ord.spelaGickInte;
  if (forut) return ord.forut;
  const svar: Readonly<Record<Besked['slag'], () => string>> = {
    kallan: () => ord.kallan,
    blev: () => ord.blev(del ?? 'hand', cm, begart),
    'nar-inte': () => (del === 'blick' ? ord.blickenNarInte : ord.narInte)(cm, begart),
    'tar-emot': () => ord.tarEmot(cm, begart),
    stoppat: () => (regel ? ord.stoppat[regel] : ord.stoppat.handleden),
    last: () => ord.gjordesInte,
  };
  return svar[slag]();
}
