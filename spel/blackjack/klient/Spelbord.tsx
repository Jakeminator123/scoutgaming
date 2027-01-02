'use client';

import type { Platspunkt } from '@scout/visning-scen3d';
import { Knapp, Lankknapp } from '@scout/visning-utseende';
import { belopp } from '@scout/visning-utseende/belopp';
import { PilVanster } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type MouseEvent, type ReactElement, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Scenkalla } from './bordslage.ts';
import { Dealerbild, garAttRita, type Scenbild } from './Dealerbild.tsx';
import { bordetTarEmot } from './fokus.ts';
import { Konsol } from './Konsol.tsx';
import { PlattBord } from './PlattBord.tsx';
import { skapaScenbyte } from './scenbytet.ts';
import type { Scenpaket } from './scenpaket.ts';
import { kvarTryck, lasUpp, sekunderKvar, skarmen, TYST } from './skarm.ts';
import { TEXTER } from './texter.ts';
import type { Tryck } from './tryck.ts';
import { type Bordet, oppnaBordet } from './uppstart.ts';
import { attValja, FORVALET, skapaUtseendeval, valtUtseende, visasNu } from './utseendeval.ts';

export type Spelbordsval = {
  bordId: string;
  spelareId: string;
  sprak: 'sv' | 'en';
  /** Scenen, klippen och det som går att välja, i versionen som gällde när sidan öppnades. */
  paket: Scenpaket;
  /**
   * Paketet för en annan version av spelet: en ny, som visas från nästa insatsfönster, eller rundans egen när sidan öppnades mitt i
   * den med en nyare. null: det förra behålls, och nästa fönster frågar igen.
   */
  hamtaScen(configVersion: number, avbryt: AbortSignal): Promise<Scenpaket | null>;
  vagar: { loggaIn: string; lobby: string; historik: string };
};

/** Resultatets färg på raden. Orden säger samma sak. */
const RADFARG = { vinst: 'text-godkant', lika: 'text-skrift', forlust: 'text-skrift' } as const;
/**
 * Tiden som en linje som krymper mot mitten, en sekund i taget. Hur lång den var från början säger ingen, så det första talet i
 * varje nedräkning är hela linjen. Sekunderna som tal står ovanför, och linjen är bara för ögat.
 */
function Klocklinje({ sekunder }: { sekunder: number | null }): ReactElement {
  const [runda, setRunda] = useState({ nr: 0, hela: 1, sedda: 0 });
  if (sekunder !== null && sekunder !== runda.sedda) setRunda(sekunder > runda.sedda ? { nr: runda.nr + 1, hela: Math.max(1, sekunder), sedda: sekunder } : { ...runda, sedda: sekunder });
  if (sekunder === null && runda.sedda !== 0) setRunda({ ...runda, sedda: 0 });
  return (
    <div aria-hidden className="mt-1 mb-3 h-[3px] shrink-0 overflow-hidden rounded-full bg-linje">
      {sekunder === null ? null : (
        <div key={runda.nr} style={{ scale: `${Math.max(0, sekunder - 1) / runda.hela} 1` }} className="size-full rounded-full bg-accent transition-[scale] duration-1000 ease-linear starting:scale-x-100!" />
      )}
    </div>
  );
}
const UTAN_SCEN: Scenbild = { lage: 'platt', kort: [] };

export function Spelbord({ bordId, spelareId, sprak, paket, hamtaScen, vagar }: Spelbordsval): ReactElement {
  const bord = useRef<Bordet>(null);
  const sektion = useRef<HTMLElement>(null);
  const rutfokus = useRef(false);
  const dialogbyte = useRef(-Infinity), scenbyte = useRef(-Infinity);
  const noteraByte = useCallback(() => { dialogbyte.current = performance.now(); }, []);
  const [tryck, setTryck] = useState(0);
  const [sagt, setSagt] = useState(TYST);
  /** Paketet från öppningen gäller tills servern har en ny version av spelet. */
  const [gallande, setGallande] = useState(paket);
  const senaste = useRef(gallande);
  /** Sidan öppnades mitt i en runda med en annan scen, och den hämtas. */
  const [haller, setHaller] = useState(false);
  const oppnad = garAttRita(gallande) ? gallande.scen : null;
  const utbud = oppnad && attValja(gallande.utseende);
  const [utseendeval] = useState(() => skapaUtseendeval(() => window.localStorage));
  // Servern och den första ritningen ger förvalet.
  const sparat = useSyncExternalStore(utseendeval.lyssna, utseendeval.las, () => FORVALET);
  const visas = oppnad && visasNu(oppnad, utbud, sparat);
  const [kalla, setKalla] = useState<Scenkalla | null>(null);
  const [senasteBild, setScenbild] = useState<Scenbild>({ lage: 'hamtar', kort: [] });
  const scenbild = oppnad ? senasteBild : UTAN_SCEN;
  const [ringar, setRingar] = useState<readonly Platspunkt[]>([]);
  const syntes = useRef(false);
  /** Rutorna flyttar sig när scenen tar över eller faller. Ett tryck på väg ska inte hamna på en annan ruta. Konsolen ligger still. */
  const vidBild = useCallback((ny: Scenbild) => {
    const syns = ny.lage === 'dealer';
    if (syns !== syntes.current) scenbyte.current = performance.now();
    syntes.current = syns;
    setScenbild(ny);
  }, []);
  useEffect(() => {
    if (!kalla) return;
    const byte = skapaScenbyte({
      paket: senaste.current, hamta: hamtaScen, hall: setHaller, tid: { satt: (gor, ms) => window.setTimeout(gor, ms), rensa: (id) => window.clearTimeout(id as number) },
      visa(nytt, omstart) {
        senaste.current = nytt;
        setGallande(nytt);
        // En scen som har fallit får försöka igen när den är en annan.
        if (omstart) vidBild({ lage: 'hamtar', kort: [] });
      },
    });
    const sag = (): void => {
      const ram = kalla.las();
      if (ram) byte.lage(ram.lage);
    };
    const slapp = kalla.lyssna(sag);
    sag();
    return () => {
      slapp();
      byte.stang();
      setHaller(false);
    };
  }, [kalla, hamtaScen, vidBild]);
  // React kör lyssna i en effekt och det den ger tillbaka i städningen. Bordet öppnas alltså aldrig på servern.
  const lyssna = useCallback((ritaOm: () => void) => {
    const nytt = oppnaBordet({
      ursprung: location.origin, bordId, spelareId, WebSocket: window.WebSocket, lokalt: () => performance.now(),
      tid: { satt: (gor, ms) => window.setTimeout(gor, ms), rensa: (id) => window.clearTimeout(id as number) },
      vackare: { natet: window, sidan: document }, hamta: (adress, val) => fetch(adress, val), nyttId: () => crypto.randomUUID(),
    });
    bord.current = nytt;
    nytt.lyssna(ritaOm);
    setKalla(nytt.scenen);
    return () => {
      bord.current = null;
      setKalla(null);
      nytt.stang();
    };
  }, [bordId, spelareId]);
  const oppning = useSyncExternalStore(lyssna, () => bord.current?.las() ?? null, () => null);
  const kvar = kvarTryck(tryck, oppning);
  if (kvar !== tryck) setTryck(kvar);

  const ord = TEXTER[sprak];
  const skarm = skarmen({ oppning, tryck: kvar, ord });
  const { rad, orsak, larm, knapp, vag, utfall } = skarm;
  const bild = oppning?.bild ?? null;
  const upplast = lasUpp(sagt, bild, ord);
  if (upplast !== sagt) setSagt(upplast);
  const sekunder = sekunderKvar(oppning);
  const ansluten = oppning?.anslutning.lage === 'ansluten';
  const utseendet = utbud && scenbild.lage !== 'platt' ? { lista: utbud, valt: valtUtseende(utbud, sparat), valj: utseendeval.valj } : null;
  const kanGora = ansluten && bild !== null && (bild.konsol.marker.length > 0 || bild.konsol.drag.length > 0 || bild.konsol.forsakra !== null || bild.konsol.rutor.length > 0);
  const vidTryck = (t: Tryck): void => bord.current?.tryck(t);
  function tryckt(): void {
    if (knapp?.val === 'laddaOm') return location.reload();
    // Knappen försvinner av trycket. Fokus väntar i konsolen, annars hade det tappats till sidan.
    sektion.current?.querySelector<HTMLElement>('[data-konsol]')?.focus({ preventScroll: true });
    if (knapp?.val === 'forsokIgen') return bord.current?.forsokIgen();
    setTryck(kvar + 1);
    bord.current?.ateranslut();
  }
  /**
   * Pektrycket som hörde till en dialog som just byttes når varken bordet, konsolen eller Ja, pausa. Dialogernas tryck kommer också
   * hit. Ett byte av scenen stoppar bara tryck på rutorna.
   */
  function sparra(handelse: MouseEvent): void {
    const { target, detail } = handelse, iRutan = target instanceof Element && target.closest('[data-ruta]') !== null;
    if (!bordetTarEmot({ pekare: detail > 0, iRutan, dialogbyte: dialogbyte.current, scenbyte: scenbyte.current, nu: performance.now() })) handelse.stopPropagation();
  }

  return (
    <section
      ref={sektion} data-bord={bordId} data-scen={scenbild.lage} data-scenkort={scenbild.kort.join(' ')} lang={sprak}
      className="relative isolate flex w-full flex-1 flex-col"
      onClickCapture={sparra}
      onFocus={({ target }) => { rutfokus.current = target.closest('[data-ruta]') !== null; }}
      // Byter webbläsaren fönster är rutan kvar som den aktiva. En ruta som försvinner säger inget, och då ligger svaret kvar.
      onBlur={({ target }) => { if (document.activeElement !== target) rutfokus.current = false; }}
    >
      {/* Raden ligger ovanpå bilden. Bara hörnen är mörka, så att dealern är fri i mitten. Luften åt sidorna är pixlar, så att den
          inte tar plats från orden när läsaren har stor text. */}
      <div className="absolute inset-x-0 top-0 z-10 flex min-h-[52px] items-center justify-between gap-x-[16px] px-[16px] min-[861px]:min-h-[64px] min-[861px]:px-kant">
        {scenbild.lage === 'dealer' ? <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[110px] bg-linear-to-b from-bakgrund/90 via-bakgrund/50 mask-[linear-gradient(to_right,black_22%,transparent_44%_56%,black_78%)]" /> : null}
        {knapp?.val === 'lobby' || vag?.val === 'lobby' ? <span /> : (
          <Lankknapp slag="tyst" href={vagar.lobby} ikon={<PilVanster aria-hidden />} className="-ml-[12px] min-w-0 shrink px-[12px] whitespace-nowrap text-[length:min(1rem,5vw)] text-skrift max-[376px]:gap-1.5 [&_svg]:size-[min(1rem,5vw)]">{ord.vagar.lobby}</Lankknapp>
        )}
        <p className="text-right text-sm text-svag">
          <span className="max-[376px]:block max-[376px]:text-2xs">{ord.saldo}</span> <span className="font-rubrik text-[length:min(1.125rem,5.6vw)] font-medium whitespace-nowrap text-skrift tabular-nums">{belopp(bild?.saldo, bild?.valuta, sprak)}</span>
        </p>
      </div>
      <PlattBord
        bild={bild} skarm={skarm} ord={ord} vantar={oppning?.kommando.lage !== 'ledig'} onRuta={ansluten ? (ruta) => vidTryck({ slag: 'ruta', ruta }) : undefined}
        scen={oppnad && visas && {
          syns: scenbild.lage === 'dealer', ringar, filt: visas.bord.filt,
          bild: kalla && !haller && <Dealerbild kalla={kalla} scen={oppnad} klipp={gallande.klipp} {...visas} lage={scenbild.lage} vidBild={vidBild} vidRingar={setRingar} />,
        }}
      />
      {/* Raden säger vems tur det är. Här får skärmläsaren korten: ett nytt nr ger ett nytt stycke, och det läses upp. */}
      <div data-upplast aria-live="polite" aria-atomic className="sr-only"><p key={upplast.nr}>{upplast.text}</p></div>
      {/* Skivan: läget, klockan och det som går att göra nu. */}
      <div className="relative z-10 mx-auto -mt-4 flex w-full flex-1 flex-col rounded-t-xl border-t border-linje bg-bakgrund px-4 pt-2.5 pb-1 min-[861px]:mt-[32px] min-[861px]:max-w-[55rem] min-[861px]:flex-none min-[861px]:rounded-xl min-[861px]:border min-[861px]:bg-yta/85 min-[861px]:px-3 min-[861px]:py-2.5">
        {/* På telefon två rader höjd hela tiden: beskedet om ett fullt bord tar två, och skivan ska inte flytta sig när det kommer. */}
        <div className="flex min-h-[2lh] flex-wrap items-center gap-x-4 gap-y-2 text-lg min-[861px]:min-h-11">
          <output className="flex min-w-0 flex-1 basis-40 items-center gap-3">
            {/* Pricken lyser när det går att göra något nu. */}
            <span aria-hidden className={klassnamn('size-2 shrink-0 rounded-full', kanGora ? 'bg-accent' : 'bg-faltkant')} />
            <span className="min-w-0">
              <span className={klassnamn('block font-rubrik text-lg leading-tight font-medium tracking-tight text-balance', utfall && 'text-2xl', larm ? 'text-fel' : RADFARG[utfall ?? 'lika'])}>{rad}</span>
              {orsak ? <span className="block text-sm leading-snug text-svag">{orsak}</span> : null}
            </span>
          </output>
          {sekunder === null ? null : <span role="timer" className="font-rubrik text-xl font-medium text-skrift tabular-nums">{sekunder} s</span>}
          {knapp === null ? null : knapp.val === 'loggaIn' || knapp.val === 'lobby' ? (
            <Lankknapp slag="primar" href={vagar[knapp.val]}>{knapp.text}</Lankknapp>
          ) : (
            <Knapp slag="primar" onClick={tryckt}>{knapp.text}</Knapp>
          )}
          {vag === null ? null : <Lankknapp slag={knapp ? 'sekundar' : 'primar'} href={vagar[vag.val]}>{vag.text}</Lankknapp>}
        </div>
        <Klocklinje sekunder={sekunder} />
        {/* Lika hög också innan bordet har svarat, så att skivan inte växer när knapparna kommer. */}
        <div className="min-h-[172px] min-[861px]:min-h-[52px]">
          {bild && oppning ? <Konsol bild={bild} kommando={oppning.kommando} ansluten={ansluten} ord={ord} vidTryck={vidTryck} rutfokus={rutfokus} vidDialogbyte={noteraByte} utseende={utseendet} /> : null}
        </div>
      </div>
    </section>
  );
}
