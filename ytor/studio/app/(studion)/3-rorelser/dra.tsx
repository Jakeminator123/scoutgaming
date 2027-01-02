'use client';

// Flytten av ett klipp på kartan: handtaget på klippets rad, raden som följer med medan man drar, och listan Flytta till … under Mer.
// Var klippet passar har servern räknat (flyttmal i underlag.ts), och vad ett släpp ger står i flytt.ts. Här finns bara pekaren,
// tangenterna och det som ritas.
import { Knapp } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { createContext, type PointerEvent, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { klippnyckeln } from '../../../delar/klippforsok.ts';
import { useKlippforsok } from '../../../delar/klippval.tsx';
import type { Klipprad } from '../../../klippvalsrutter.ts';
import { kartan, rutnamn } from '../../../texter/kartan.ts';
import { klippval } from '../../../texter/klippval.ts';
import { beskeden, type Drag, flyttbegaran, type Klippflytt, type Lyft, skapaDrag } from './flytt.ts';
import type { Ruta } from './karta.ts';

const ord = kartan.flytta;

/** Så långt, i punkter, ska pekaren röra sig innan det är ett drag. Kortare är ett tryck, som öppnar listan. */
const TROSKEL = 6;
/** Så nära skärmens kant, i punkter, rullar sidan medan man drar. */
const KANT = 72;
const RULLSTEG = 18;
/** Så många kort som inte syns får plats i raden som följer med. Resten står i listan. */
const FLEST_DOLDA = 6;

type Ytan = {
  readonly drag: Drag;
  /** Klippet som dras just nu. */
  readonly lyft: Lyft | null;
  /** Klippet vars lista är öppen. Korten lyser för det också. */
  readonly listat: string | null;
  readonly lista: (klipp: string | null) => void;
  readonly flytt: (klipp: string) => Klippflytt | null;
  readonly rutor: ReadonlyMap<string, Ruta>;
  /** Dealerns klipp på kartan, efter sin nyckel. */
  readonly rader: ReadonlyMap<string, Klipprad>;
  /** Rutorna som kartan visar just nu. Filtren, handen och stadiet döljer de andra. */
  readonly synliga: ReadonlySet<string>;
  readonly onFlyttat: (klipp: string) => void;
};
const Yta = createContext<Ytan | null>(null);

type Ytval = {
  flyttar: readonly Klippflytt[]; rutor: readonly Ruta[]; synliga: readonly string[];
  /** Ett klipp är på väg till ett annat kort. Kartan följer det dit. */
  onFlyttat: (klipp: string) => void;
  children: ReactNode;
};

/** Runt kartan och klippkortet. Håller vilket klipp som är lyft, så att rutorna kan lysa. */
export function Flyttyta({ flyttar, rutor, synliga, onFlyttat, children }: Ytval): ReactNode {
  const perKlipp = useMemo(() => new Map(flyttar.map((en) => [en.klipp, en])), [flyttar]);
  const [lyft, setLyft] = useState<Lyft | null>(null);
  // Draget lever längre än en ritning.
  const [drag] = useState(() => skapaDrag(setLyft));
  const [listat, lista] = useState<string | null>(null);
  const perRuta = useMemo(() => new Map(rutor.map((ruta) => [ruta.id, ruta])), [rutor]);
  const rader = useMemo(
    () => new Map(rutor.flatMap(({ vagar }) => vagar.flatMap(({ klipp }) => klipp.flatMap(({ rad }) => (rad ? [[klippnyckeln(rad), rad] as const] : []))))),
    [rutor],
  );
  const drar = lyft !== null;
  // Escape avbryter draget, var fokus än står.
  useEffect(() => {
    if (!drar) return;
    const vidTangent = (handelse: KeyboardEvent): void => {
      if (handelse.key === 'Escape') drag.avbryt();
    };
    document.addEventListener('keydown', vidTangent);
    return () => document.removeEventListener('keydown', vidTangent);
  }, [drar, drag]);

  const ytan: Ytan = { drag, lyft, listat, lista, flytt: (klipp) => perKlipp.get(klipp) ?? null, rutor: perRuta, rader, synliga: new Set(synliga), onFlyttat };
  return (
    <Yta value={ytan}>
      {children}
      {lyft ? <Lyftraden ytan={ytan} lyft={lyft} /> : null}
    </Yta>
  );
}

/** Lyser rutan för klippet som är lyft? Null när inget är lyft, och på rutan där klippet redan ligger. */
export function useRutljus(ruta: string): { readonly passar: boolean; readonly over: boolean } | null {
  const ytan = useContext(Yta);
  const klipp = ytan?.lyft?.klipp ?? ytan?.listat ?? null;
  const flytt = klipp === null ? null : ytan!.flytt(klipp);
  if (!flytt || ruta === flytt.ligger) return null;
  return { passar: flytt.passar.includes(ruta), over: ytan!.lyft?.over === ruta };
}

/** Lägger klippet på rutan, med samma begäran från draget och från listan. */
function useFlytta(): (rad: Klipprad, ruta: string) => void {
  const ytan = useContext(Yta);
  const { flytta } = useKlippforsok();
  return (rad, rutansId) => {
    const nyckel = klippnyckeln(rad);
    const [ruta, flytt] = [ytan?.rutor.get(rutansId), ytan?.flytt(nyckel)];
    if (!ytan || !ruta || !flytt) return;
    const { kort, val, visatForval } = flyttbegaran(ruta, rad, flytt);
    ytan.onFlyttat(nyckel);
    flytta(rad, kort, val, visatForval);
  };
}

/** Vad klippet blir på rutan, i ord. */
const blir = (ruta: Ruta, rad: Klipprad, flytt: Klippflytt): string => (flyttbegaran(ruta, rad, flytt).val === 'forval' ? ord.blirForval : ord.blirVariant);

/** Rutan under pekaren: en ruta på kartan, eller ett av korten i raden som följer med. */
function rutanUnder(x: number, y: number): string | null {
  const mal = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-slapp], [data-ruta]');
  return mal?.dataset.slapp ?? mal?.dataset.ruta ?? null;
}

/** Sex prickar, som på något man tar tag i. */
const Prickar = () => (
  <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0 fill-current">
    {[3, 8, 13].flatMap((y) => [5.5, 10.5].map((x) => <circle key={`${x} ${y}`} cx={x} cy={y} r="1.5" />))}
  </svg>
);

/**
 * Handtaget på klippets rad. Draget börjar här och inte på hela raden, så att sidan går att rulla med fingret. Ett tryck utan drag,
 * och Enter, öppnar listan Flytta till …, som gör samma sak. Pekaren fångas, så släppet kommer hit var det än sker.
 */
export function Draghandtag({ rad, onOppna }: { rad: Klipprad; onOppna: () => void }): ReactNode {
  const ytan = useContext(Yta);
  const flytta = useFlytta();
  const { upptagen, sagPassarInte } = useKlippforsok();
  const nyckel = klippnyckeln(rad);
  /** Där pekaren gick ned, och om den har rört sig så långt att det är ett drag. */
  const start = useRef<{ x: number; y: number; drar: boolean } | null>(null);
  /** Klicket som webbläsaren skickar efter ett drag ska inte öppna listan. */
  const nyssDraget = useRef(false);
  const skugga = useRef<HTMLSpanElement>(null);
  if (!ytan?.flytt(nyckel)) return null;
  const { drag } = ytan;
  const dras = ytan.lyft?.klipp === nyckel;

  const ned = (handelse: PointerEvent<HTMLButtonElement>): void => {
    nyssDraget.current = false;
    if (upptagen || (handelse.pointerType === 'mouse' && handelse.button !== 0)) return;
    start.current = { x: handelse.clientX, y: handelse.clientY, drar: false };
    // Fångad kommer varje rörelse och släppet hit, var pekaren än är. En pekare som webbläsaren inte känner går inte att fånga.
    try {
      handelse.currentTarget.setPointerCapture(handelse.pointerId);
    } catch {}
  };
  const ror = ({ clientX: x, clientY: y }: PointerEvent): void => {
    const fran = start.current;
    if (!fran) return;
    if (!fran.drar) {
      if (Math.hypot(x - fran.x, y - fran.y) < TROSKEL) return;
      if (!drag.lyft(ytan.flytt(nyckel))) {
        start.current = null;
        return;
      }
      fran.drar = true;
    }
    // Efter Escape är inget lyft, fast pekaren är kvar.
    if (drag.lage() === null) return;
    if (skugga.current) skugga.current.style.transform = `translate(${x + 14}px, ${y + 14}px)`;
    drag.over(rutanUnder(x, y));
    // Kartan kan ligga utanför skärmen. Raden som följer med ligger längst ned, så sidan rullar nedåt strax ovanför den.
    const golv = document.querySelector('[data-lyftrad]')?.getBoundingClientRect().top ?? window.innerHeight;
    if (y < KANT) window.scrollBy(0, -RULLSTEG);
    else if (y > golv - KANT && y < golv) window.scrollBy(0, RULLSTEG);
  };
  const upp = ({ clientX: x, clientY: y }: PointerEvent): void => {
    const fran = start.current;
    start.current = null;
    if (!fran?.drar) return;
    nyssDraget.current = true;
    const slappt = drag.slapp(rutanUnder(x, y));
    if (slappt?.slag === 'flytta') flytta(rad, slappt.ruta);
    else if (slappt) sagPassarInte(rad, slappt.besked, rutnamn(ytan.rutor.get(slappt.ruta)!));
  };
  const bruten = (): void => {
    if (!start.current) return;
    start.current = null;
    drag.avbryt();
  };
  return (
    <>
      <button
        type="button"
        data-handtag
        aria-label={ord.handtag(rad.namn)}
        aria-busy={upptagen || undefined}
        onPointerDown={ned}
        onPointerMove={ror}
        onPointerUp={upp}
        onPointerCancel={bruten}
        onLostPointerCapture={bruten}
        onClick={({ detail }) => {
          // Efter ett drag med fingret kommer inget klick, och då ska Enter ändå öppna listan: ett tryck från tangentbordet har detail 0.
          const efterDrag = nyssDraget.current && detail > 0;
          nyssDraget.current = false;
          if (!efterDrag && !upptagen) onOppna();
        }}
        className={klassnamn(
          // touch-none: fingret drar klippet i stället för att rulla sidan, men bara här.
          'ml-auto grid size-11 shrink-0 cursor-grab touch-none place-items-center rounded-md border border-faltkant bg-dampad text-svag select-none',
          'transition-colors duration-150 hover:border-accent hover:text-accent aria-busy:cursor-progress aria-busy:opacity-60',
          dras && 'cursor-grabbing border-accent text-accent',
        )}
      >
        <Prickar />
      </button>
      {/* Följer pekaren. Den finns hela tiden, så att den står rätt redan när den blir synlig. */}
      <span
        ref={skugga}
        aria-hidden
        className={klassnamn(
          'pointer-events-none fixed top-0 left-0 z-50 rounded-md border border-accent bg-upphojd px-3 py-1.5 text-base font-medium whitespace-nowrap shadow-lg',
          dras ? '' : 'invisible',
        )}
      >
        {rad.namn}
      </span>
    </>
  );
}

/**
 * Raden som följer med längst ned medan man drar: hur många kort som passar, korten som passar men inte syns på kartan, som går att
 * släppa på här, och vad som händer om man släpper där pekaren står. Den läses upp, så det som lyser står också i ord.
 */
function Lyftraden({ ytan, lyft }: { ytan: Ytan; lyft: Lyft }): ReactNode {
  const [flytt, rad] = [ytan.flytt(lyft.klipp), ytan.rader.get(lyft.klipp)];
  if (!flytt || !rad) return null;
  const dolda = flytt.passar.filter((id) => !ytan.synliga.has(id)).flatMap((id) => ytan.rutor.get(id) ?? []);
  const over = lyft.over === null ? null : ytan.rutor.get(lyft.over) ?? null;
  const omSlappet = (): string => {
    if (!over) return ord.slappUtanfor;
    if (over.id === flytt.ligger) return ord.liggerHar;
    const besked = beskeden(flytt, over.id);
    return besked.length === 0 ? `${ord.slappHar(rutnamn(over))} ${blir(over, rad, flytt)}` : ord.passarInteHar(rutnamn(over), klippval.skalen(besked));
  };
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center p-3">
      <output data-lyftrad className="pointer-events-auto flex w-full max-w-xl min-w-0 flex-col gap-2 rounded-lg border border-accent bg-upphojd px-4 py-3 text-base shadow-lg">
        <p className="font-medium">{ord.lyft(rad.namn, flytt.passar.length)}</p>
        {/* Raden om släppet byter längd med pekaren. Den står över korten, för raden växer uppåt: det som står under den ligger still. */}
        <p data-slappet className="text-pretty text-svag">{omSlappet()}</p>
        {dolda.length > 0 ? (
          <>
            <p className="text-pretty text-svag">{ord.dolda(dolda.length)}</p>
            <ul className="flex min-w-0 flex-wrap gap-2">
              {dolda.slice(0, FLEST_DOLDA).map((ruta) => (
                <li
                  key={ruta.id}
                  data-slapp={ruta.id}
                  className={klassnamn(
                    'flex min-h-11 min-w-0 items-center rounded-md border border-accent px-3 py-1.5 font-medium wrap-break-word',
                    lyft.over === ruta.id ? 'bg-accent text-pa-accent' : 'bg-accent/15 text-accent',
                  )}
                >
                  {rutnamn(ruta)}
                </li>
              ))}
            </ul>
            {dolda.length > FLEST_DOLDA ? <p className="text-svag">{ord.flerDolda(dolda.length - FLEST_DOLDA)}</p> : null}
          </>
        ) : null}
        {/* Står där hela draget, också när pekaren inte är över ett kort: inget under korten får byta höjd, för då flyttar de under pekaren. */}
        {flytt.passar.length > 0 ? <p className="text-pretty text-svag">{ord.spelasNar}</p> : null}
      </output>
    </div>
  );
}

type Listval = {
  /** Kortets klipp som går att välja. */
  rader: readonly Klipprad[];
  /** Nyckeln till klippet vars lista är öppen. */
  oppen: string | null;
  /** Så många gånger ett handtag har bett om listan. Fokus går till listans knapp varje gång, också för samma klipp. */
  bett: number;
  onOppna: (klipp: string | null) => void;
};

/**
 * Flytta till …, under Mer: en knapp per klipp, och under den korten som passar, med sina namn, också de som kartan inte visar just
 * nu. Ett tryck på ett kort ger samma begäran som ett släpp där. Medan listan är öppen lyser samma kort på kartan.
 */
export function FlyttaTill({ rader, oppen, bett, onOppna }: Listval): ReactNode {
  const ytan = useContext(Yta);
  const flytta = useFlytta();
  const { upptagen } = useKlippforsok();
  const knappar = useRef(new Map<string, HTMLButtonElement>());
  const lista = ytan?.lista;
  useEffect(() => {
    lista?.(oppen);
    return () => lista?.(null);
  }, [lista, oppen]);
  // Öppnad från handtaget: fokus går till listans knapp, som står här under Mer.
  useEffect(() => {
    if (oppen !== null) knappar.current.get(oppen)?.focus();
  }, [oppen, bett]);
  if (!ytan) return null;
  return (
    <section className="min-w-0">
      <h3 className="text-lg">{ord.rubrik}</h3>
      <p className="mt-1 text-base text-pretty text-svag">{ord.rad}</p>
      <ul className="mt-3 flex flex-col gap-3">
        {rader.map((rad) => {
          const nyckel = klippnyckeln(rad);
          const visas = oppen === nyckel;
          return (
            <li key={nyckel} className="flex min-w-0 flex-col gap-3">
              <Knapp
                ref={(knapp) => {
                  if (knapp) knappar.current.set(nyckel, knapp);
                  else knappar.current.delete(nyckel);
                }}
                className="self-start"
                aria-expanded={visas}
                onClick={() => onOppna(visas ? null : nyckel)}
              >
                {ord.oppna(rad.namn)}
              </Knapp>
              {visas ? <Malen rad={rad} ytan={ytan} upptagen={upptagen} onFlytta={flytta} /> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Korten som passar för ett klipp, och hur många som inte gör det. */
function Malen({ rad, ytan, upptagen, onFlytta }: { rad: Klipprad; ytan: Ytan; upptagen: boolean; onFlytta: (rad: Klipprad, ruta: string) => void }): ReactNode {
  const flytt = ytan.flytt(klippnyckeln(rad));
  if (!flytt) return <p className="text-base text-pretty text-svag">{ord.garInte}</p>;
  const passar = flytt.passar.flatMap((id) => ytan.rutor.get(id) ?? []);
  if (passar.length === 0) return <p className="text-base text-pretty text-svag">{ord.ingetPassar[rad.klipp.slag]}</p>;
  const andra = ytan.rutor.size - passar.length - (flytt.ligger === null ? 0 : 1);
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-linje p-3">
      <ul aria-label={ord.passar(rad.namn)} className="flex min-w-0 flex-col gap-3">
        {passar.map((ruta) => (
          <li key={ruta.id} className="flex min-w-0 flex-col gap-1">
            <Knapp data-flyttmal={ruta.id} className="min-w-0 self-start text-left" aria-busy={upptagen || undefined} onClick={() => onFlytta(rad, ruta.id)}>
              <span className="min-w-0 wrap-break-word">{rutnamn(ruta)}</span>
            </Knapp>
            <p className="text-base text-pretty text-svag">
              {blir(ruta, rad, flytt)}
              {ytan.synliga.has(ruta.id) ? null : ` ${ord.synsInte}`}
            </p>
          </li>
        ))}
      </ul>
      <p data-spelas-nar className="text-base text-pretty text-svag">{ord.spelasNar}</p>
      {andra > 0 ? <p className="text-base text-svag">{ord.passarInte(andra)}</p> : null}
    </div>
  );
}
