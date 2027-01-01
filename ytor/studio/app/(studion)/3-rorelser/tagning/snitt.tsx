'use client';

import type { Filmval } from '@scout/innehall-filmklipp/foljdval';
import { flyttat, hoppfarg, strecken, type Streck } from '@scout/innehall-filmklipp/strecken';
import { valjStillbilder } from '@scout/innehall-filmklipp/stillbilder';
import { Knapp, type Knappval, Marke, type Ton } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Fragment, type ReactNode, useEffect, useId, useRef, useState, useTransition } from 'react';
import type { Oppnad } from '../../../../tagningen.ts';
import { tagning as ord } from '../../../../texter/tagning.ts';
import type { Foljdrad } from './foljden.ts';
import { Foljden } from './foljden-val.tsx';
import { filadress } from './inlasning.ts';
import { type Film, type Kallor, lasParet, lasStillbild, type Par, type Parbild, skapaFilmlasare } from './rutorna.ts';
import { Skarv } from './skarv.tsx';
import { sparaStrecken, type Streckfel } from './strecksvar.ts';

const TON: Readonly<Record<ReturnType<typeof hoppfarg>, Ton>> = { gront: 'godkant', gult: 'varning', rott: 'fel' };
const HOJD = 144;
/** Mellan strecket och remsans kant, i punkter. */
const LUFT = 12;
/** Det valda strecket, i remsan. */
const VALT = 'input[type="radio"]:checked';
/** Rullar bara remsan, så att det valda strecket syns. Sidan ska stå still under fingret som trycker på knappen. */
function visaStrecket(allt: HTMLElement | null, vart: 'mitten' | 'kanten'): void {
  const kortet = allt?.querySelector(VALT)?.closest('li');
  const ramen = kortet?.closest('section');
  if (!kortet || !ramen) return;
  const [inne, ute] = [kortet.getBoundingClientRect(), ramen.getBoundingClientRect()];
  ramen.scrollLeft += vart === 'mitten' ? (inne.left + inne.right - ute.left - ute.right) / 2
    : Math.min(0, inne.left - ute.left - LUFT) + Math.max(0, inne.right - ute.right + LUFT);
}

/**
 * Remsan med bilderna ur filmen och ett streck där den delas. Här väljs, flyttas och sparas strecken. Filmen ändras aldrig: det som
 * sparas är en ny lista med tider. Strecken räknas alltid ur den sparade, så ingen avrundning växer när ett streck flyttas.
 */
export function Remsan({ dealer, tagning, filmer }: { dealer: string; tagning: Oppnad; filmer: readonly Filmval[] }) {
  const { id, version, kanter, rutor, bilderPerSekund: takt, bild, film: filId, stillbilder, snitt } = tagning;
  const router = useRouter();
  const allt = useRef<HTMLElement>(null);
  const [film] = useState<Film>(() => ({ adress: filadress(filId), rutor, takt, bild }));
  const [lasare] = useState(() => skapaFilmlasare(film));
  const [kallor] = useState<Kallor>(() => ({ still: (fil) => lasStillbild(filadress(fil), bild), film: lasare.las }));
  useEffect(() => () => lasare.stang(), [lasare]);

  /** Strecken som inte är sparade. De gäller bara versionen som de räknades ur. */
  const [andring, setAndring] = useState<{ readonly version: number; readonly rutorna: readonly number[] } | null>(null);
  const [onskat, setOnskat] = useState(1);
  const [fel, setFel] = useState<Streckfel | null>(null);
  const [sparad, setSparad] = useState<number | null>(null);
  const [sparar, setSparar] = useState(false);
  const [lasesOm, starta] = useTransition();
  const upptagen = sparar || lasesOm;

  const sparade = kanter && strecken(kanter, rutor);
  const flyttade = andring?.version === version ? andring.rutorna : undefined;
  const nu = (kanter && flyttade && strecken(kanter, rutor, flyttade)) ?? sparade;
  const antal = nu?.filter(({ ruta }, plats) => ruta !== sparade![plats]!.ruta).length ?? 0;
  const valt = nu === null ? 0 : Math.min(onskat, nu.length - 1);
  const streck = nu?.[valt];
  // När sidan läses om efter att strecken är sparade finns inget att förlora.
  useFragaForeSidbyte(antal > 0 && !lasesOm);

  const fokuseraStrecket = () => allt.current?.querySelector<HTMLElement>(VALT)?.focus();
  // Strecket som är valt från början syns på en gång. Kom strecken just fram är det som hade fokus borta.
  const nya = useRef(false);
  useEffect(() => {
    if (version === 0) return;
    visaStrecket(allt.current, 'mitten');
    if (nya.current) allt.current?.querySelector<HTMLElement>(VALT)?.focus();
    nya.current = false;
  }, [version]);
  // Ett flyttat streck har en ny plats i remsan först när den är ritad om.
  useEffect(() => visaStrecket(allt.current, 'kanten'), [andring]);
  // Vrids telefonen får remsan en ny bredd. Det valda strecket ska synas också då.
  useEffect(() => {
    const ramen = allt.current?.querySelector('[data-remsan]');
    const vakt = new ResizeObserver(() => visaStrecket(allt.current, 'kanten'));
    if (ramen) vakt.observe(ramen);
    return () => vakt.disconnect();
  }, [version]);

  /** I rutor. Ett steg som är längre än strecket får gå stannar vid gränsen. */
  const flytta = (steg: number) => {
    if (!nu || !streck) return;
    const rutorna = nu.map(({ ruta }, plats) => (plats === valt ? flyttat(streck, steg) : ruta));
    setAndring(rutorna.every((ruta, plats) => ruta === sparade![plats]!.ruta) ? null : { version, rutorna });
    setSparad(null);
    setFel(null);
  };
  const skicka = async (fraga: Parameters<typeof sparaStrecken>[1]) => {
    setFel(null);
    setSparar(true);
    const utfall = await sparaStrecken(id, fraga);
    setSparar(false);
    if (utfall.lage === 'fel') return setFel(utfall.fel);
    nya.current = version === 0;
    setSparad(utfall.version);
    starta(() => router.refresh());
  };
  const lasOm = () => {
    setAndring(null);
    setFel(null);
    fokuseraStrecket();
    starta(() => router.refresh());
  };

  // En bred film får en bred bild och en hög en smal, men platsen är lika stor innan bilden har kommit.
  const bredd = Math.round(Math.min(Math.max((HOJD * bild.bredd) / bild.hojd, 64), 320));
  const jamna = new Set(valjStillbilder(rutor, null));
  const bilderna = stillbilder.filter(({ ruta }) => jamna.has(ruta));
  const delar = nu ?? [];
  /** Plats 0 är före det första strecket. En bild på strecket själv står efter det. */
  const mellan = (plats: number) => bilderna.filter(({ ruta }) => ruta >= (delar[plats - 1]?.ruta ?? 0) && ruta < (delar[plats]?.ruta ?? rutor));
  const rita = (plats: number) => mellan(plats).map(({ ruta, filId: still }) => (
    <li key={ruta} data-ruta={ruta} style={{ width: bredd }} className="shrink-0">
      {/* unoptimized: filen lämnas bara ut till den som är inloggad, så Next kan inte hämta den själv. */}
      <Image
        src={filadress(still)} alt={ord.bilden(ruta, takt)} width={bredd} height={HOJD} unoptimized
        className="w-full rounded-md bg-upphojd object-contain" style={{ height: HOJD }}
      />
      {/* Tiden står redan i bildens text. */}
      <p aria-hidden className="mt-1 font-tal text-xs text-svag">{ord.tiden(ruta, takt)}</p>
    </li>
  ));

  const felraden = fel === null ? null : (
    <div className="flex min-w-0 flex-col items-start gap-3">
      <p role="alert" className="flex min-w-0 items-start gap-2 text-md text-pretty text-fel">
        <Varningsikon aria-hidden className="mt-0.5 size-5 shrink-0" />
        <span className="min-w-0">{ord.strecken.fel[fel]}</span>
      </p>
      {fel === 'inaktuell' ? <Knapp onClick={lasOm}>{ord.strecken.lasOm}</Knapp> : null}
    </div>
  );

  return (
    <section ref={allt} className="min-w-0">
      <h3 className="text-lg">{ord.remsan.rubrik}</h3>
      {nu ? (
        <div className="mt-1 max-w-3xl text-base text-pretty text-svag">
          <p>{ord.strecken.rad}</p>
          <p className="mt-1">{ord.strecken.omHoppet}</p>
        </div>
      ) : <p className="mt-1 text-base text-svag">{bilderna.length === 0 ? ord.ingaBilder : ord.remsan.rad}</p>}
      {bilderna.length === 0 && !nu ? null : (
        <fieldset className="mt-3 min-w-0">
          <legend className="sr-only">{ord.strecken.rubrik}</legend>
          {/* Det som rullar måste gå att nå med Tab. */}
          {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
          <section aria-label={ord.remsan.rubrik} tabIndex={0} data-remsan className="overflow-x-auto rounded-lg border border-linje bg-dampad p-3">
            <ol className="flex w-max items-start gap-2">
              {rita(0)}
              {delar.map((ett, plats) => (
                // Strecken byter aldrig plats, så numret är alltid samma streck.
                <Fragment key={plats}>
                  <Streckkort
                    streck={ett} nr={plats + 1} antal={delar.length} takt={takt} bild={bild} stillbilder={stillbilder} kallor={kallor}
                    valt={plats === valt} onValj={() => setOnskat(plats)}
                  />
                  {rita(plats + 1)}
                </Fragment>
              ))}
            </ol>
          </section>
        </fieldset>
      )}
      {nu && streck ? (
        <div className="mt-4 grid min-w-0 gap-x-10 gap-y-5 lg:grid-cols-2 lg:grid-rows-[auto_1fr]">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="min-w-0">
              <h4 aria-live="polite" className="text-md font-medium">{ord.strecken.valt(valt + 1, nu.length, streck.ruta, takt)}</h4>
              <p className="mt-0.5 text-base text-pretty text-svag">
                {ord.strecken.mellan(snitt?.[valt - 1] ? ord.ledet(snitt[valt - 1]!) : null, snitt?.[valt] ? ord.ledet(snitt[valt]!) : null)}
              </p>
            </div>
            <div className="grid w-fit max-w-full grid-cols-2 gap-2">
              {([[ord.strecken.bakat, -1], [ord.strecken.framat, 1], [ord.strecken.sekundBakat, -takt], [ord.strecken.sekundFramat, takt]] as const).map(([namn, steg]) => (
                <Stegknapp key={namn} avstangd={upptagen || flyttat(streck, steg) === streck.ruta} onTryck={() => flytta(steg)}>{namn}</Stegknapp>
              ))}
            </div>
            <output className="block text-base text-svag empty:hidden">
              {streck.ruta <= streck.lagst ? ord.strecken.langstBak : streck.ruta >= streck.hogst ? ord.strecken.langstFram : null}
            </output>
            <Forklaringen par={streck} stillbilder={stillbilder} kallor={kallor} />
          </div>
          <div className="min-w-0 lg:row-span-2"><Skarv par={streck} film={film} /></div>
          <div className="flex min-w-0 flex-col gap-3 border-t border-linje pt-4">
            <output className={klassnamn('block text-base empty:hidden', antal > 0 ? 'text-varning' : 'text-svag')}>
              {antal > 0 ? ord.strecken.osparat(antal) : sparad === version ? ord.strecken.sparat : null}
            </output>
            <div className="flex flex-wrap gap-2">
              <Stegknapp
                avstangd={antal === 0} slag={antal > 0 ? 'primar' : 'sekundar'} laddar={upptagen}
                onTryck={() => void skicka({ dealer, sedd: version, strecken: nu.map(({ ruta }) => ruta) })}
              >
                {ord.strecken.spara}
              </Stegknapp>
              <Stegknapp slag="tyst" avstangd={upptagen || antal === 0} onTryck={() => setAndring(null)}>{ord.strecken.angra}</Stegknapp>
            </div>
            {felraden}
          </div>
        </div>
      ) : (
        <Utlaggningen filmer={filmer} laddar={upptagen} onLagg={(foljd) => void skicka({ dealer, sedd: 0, foljd })}>{felraden}</Utlaggningen>
      )}
    </section>
  );
}

/** Webbläsaren frågar innan sidan lämnas. Studions länkar laddar alla en ny sida, så frågan gäller också dem. */
function useFragaForeSidbyte(osparat: boolean): void {
  useEffect(() => {
    if (!osparat) return;
    const fraga = (handelse: BeforeUnloadEvent) => {
      handelse.preventDefault();
      // Äldre webbläsare frågar bara då.
      handelse.returnValue = '';
    };
    window.addEventListener('beforeunload', fraga);
    return () => window.removeEventListener('beforeunload', fraga);
  }, [osparat]);
}

/** En knapp som inte alltid går att använda, men som behåller fokus. Med disabled tappar den det, mitt i en rad av tryck. */
function Stegknapp({ avstangd, onTryck, ...resten }: { avstangd: boolean; onTryck(): void; slag?: Knappval['slag']; laddar?: boolean; children: ReactNode }) {
  return (
    <Knapp
      {...resten} aria-disabled={avstangd || undefined} className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
      onClick={() => {
        if (!avstangd) onTryck();
      }}
    />
  );
}

/** Ett streck i remsan: rutan före, rutan efter och hoppet mellan dem. Hela kortet är en radioknapp, så piltangenterna byter streck. */
function Streckkort({ streck: { ruta, fore, efter }, nr, antal, takt, bild, stillbilder, kallor, valt, onValj }: {
  streck: Streck; nr: number; antal: number; takt: number; bild: Oppnad['bild']; stillbilder: Oppnad['stillbilder']; kallor: Kallor;
  valt: boolean; onValj(): void;
}) {
  const ids = useId();
  const paret = useParet({ fore, efter }, stillbilder, kallor);
  const kanten = nr === 1 ? (fore === null ? ord.strecken.borjar : ord.strecken.forsta) : nr === antal ? (efter === null ? ord.strecken.slutar : ord.strecken.sista) : null;
  const bredd = Math.round(Math.min(Math.max((HOJD * 0.6 * bild.bredd) / bild.hojd, 72), 150));
  const hojd = Math.round((bredd * bild.hojd) / bild.bredd);
  return (
    <li data-ruta={ruta} data-snitt data-hopp={paret?.hopp === undefined || paret.hopp === null || kanten ? undefined : hoppfarg(paret.hopp)} className="relative shrink-0">
      <input
        type="radio" name="streck" checked={valt} onChange={onValj} aria-label={ord.strecken.namnet(nr)} aria-describedby={ids}
        className={
          'absolute inset-0 size-full cursor-pointer appearance-none rounded-lg border border-faltkant bg-yta ' +
          'not-checked:hover:bg-upphojd checked:border-accent checked:bg-accent/10 checked:ring-1 checked:ring-accent'
        }
      />
      <div className="pointer-events-none relative flex flex-col gap-2 p-2">
        <p className="flex items-baseline justify-between gap-3">
          <span className={klassnamn('text-sm font-medium', valt && 'text-accent')}>{ord.strecken.namnet(nr)}</span>
          <span className="font-tal text-xs text-svag">{ord.tiden(ruta, takt)}</span>
        </p>
        <div className="flex gap-2">
          {(['fore', 'efter'] as const).map((sida) => {
            const numret = sida === 'fore' ? fore : efter;
            if (numret === null) return null;
            const adress = paret?.[sida];
            return (
              <div key={sida} className={klassnamn('flex flex-col', sida === 'efter' ? 'border-l-2 border-accent pl-2' : fore !== null && efter === null && 'border-r-2 border-accent pr-2')}>
                <div style={{ width: bredd, height: hojd }} className="grid place-items-center overflow-hidden rounded-sm bg-upphojd text-xs text-svag">
                  {adress ? (
                    <Image src={adress} alt={ord.strecken.bilden(sida, numret, takt)} width={bredd} height={hojd} unoptimized className="size-full object-contain" />
                  ) : paret ? ord.strecken.ingenBild : null}
                </div>
                <p aria-hidden className="mt-1 text-xs text-svag">{ord.strecken[sida]} <span className="font-tal">{ord.tiden(numret, takt)}</span></p>
              </div>
            );
          })}
        </div>
        <p id={ids}>
          {kanten ? <Marke>{kanten}</Marke>
            : paret === null ? <Marke>{ord.strecken.mater}</Marke>
              : paret.hopp === null ? <Marke>{ord.strecken.inteMatt}</Marke>
                : <Marke ton={TON[hoppfarg(paret.hopp)]}>{ord.strecken.hopp(hoppfarg(paret.hopp), paret.hopp)}</Marke>}
        </p>
      </div>
    </li>
  );
}

/** Varför det inte står något tal vid strecket. */
function Forklaringen({ par, stillbilder, kallor }: { par: Par; stillbilder: Oppnad['stillbilder']; kallor: Kallor }) {
  const paret = useParet(par, stillbilder, kallor);
  return par.fore === null || par.efter === null || paret === null || paret.hopp !== null ? null : <p className="text-base text-pretty text-svag">{ord.strecken.inteMattRad}</p>;
}

/** Null medan bilderna läses. Flyttas strecket gäller det gamla svaret inte längre. */
function useParet({ fore, efter }: Par, stillbilder: Oppnad['stillbilder'], kallor: Kallor): Parbild | null {
  const [last, setLast] = useState<{ readonly fore: number | null; readonly efter: number | null; readonly paret: Parbild } | null>(null);
  const bilder = useRef(stillbilder);
  useEffect(() => {
    const avbrott = new AbortController();
    void lasParet({ fore, efter }, bilder.current, kallor, avbrott.signal).then((paret) => {
      if (!avbrott.signal.aborted) setLast({ fore, efter, paret });
    });
    return () => avbrott.abort();
  }, [fore, efter, kallor]);
  return last?.fore === fore && last.efter === efter ? last.paret : null;
}

/** För en film utan streck: ägaren säger vad dealern gör, och strecken läggs ut. */
function Utlaggningen({ filmer, laddar, onLagg, children }: { filmer: readonly Filmval[]; laddar: boolean; onLagg(foljd: readonly string[]): void; children: ReactNode }) {
  const [rader, setRader] = useState<readonly Foljdrad[]>([]);
  const sist = useId();
  return (
    <div className="mt-6 flex max-w-2xl min-w-0 flex-col gap-5">
      <div>
        <h3 className="text-lg">{ord.utan.rubrik}</h3>
        <p className="mt-1 text-base text-pretty text-svag">{ord.utan.rad}</p>
      </div>
      <Foljden filmer={filmer} rader={rader} onAndra={setRader} egna={{ rad: ord.utan.foljden, motsInte: ord.utan.motsInte }} />
      <div className="flex min-w-0 flex-col items-start gap-3">
        <p id={sist} className="text-base text-pretty">{ord.utan.sist}</p>
        <Knapp slag="primar" disabled={rader.length === 0} laddar={laddar} aria-describedby={sist} onClick={() => onLagg(rader.map(({ film }) => film.id))}>
          {ord.utan.knapp}
        </Knapp>
      </div>
      {children}
    </div>
  );
}
