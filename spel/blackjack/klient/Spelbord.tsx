'use client';

import type { Spelscen } from '@scout/innehall-scener/format';
import type { Platspunkt } from '@scout/visning-scen3d';
import { Knapp, Lankknapp } from '@scout/visning-utseende';
import { belopp } from '@scout/visning-utseende/belopp';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type MouseEvent, type ReactElement, useCallback, useRef, useState, useSyncExternalStore } from 'react';
import type { Scenkalla } from './bordslage.ts';
import { Dealerbild, garAttRita, type Scenbild } from './Dealerbild.tsx';
import { bordetTarEmot } from './fokus.ts';
import { Konsol } from './Konsol.tsx';
import { PlattBord } from './PlattBord.tsx';
import { kvarTryck, lasUpp, sekunderKvar, skarmen, TYST } from './skarm.ts';
import { TEXTER } from './texter.ts';
import type { Tryck } from './tryck.ts';
import { type Bordet, oppnaBordet } from './uppstart.ts';
import { attValja, FORVALET, skapaUtseendeval, type Utseendelista, valtUtseende, visasNu } from './utseendeval.ts';

export type Spelbordsval = {
  bordId: string;
  spelareId: string;
  sprak: 'sv' | 'en';
  /** null: platt bord. Scenen från öppningen gäller hela besöket. */
  scen: Spelscen | null;
  /** Vid en ny version av spelet, från nästa runda. null: scenen från öppningen behålls. Den gäller alltid än, så ingen anropar den. */
  hamtaScen(configVersion: number): Promise<Spelscen | null>;
  /** Bakgrunderna och borden som spelaren får välja mellan. Saknas den, eller är den null, finns inget menyval. */
  utseende?: Utseendelista | null;
  vagar: { loggaIn: string; lobby: string; historik: string };
};

/** Resultatets färg på raden. Orden säger samma sak. */
const RADFARG = { vinst: 'text-godkant', lika: 'text-skrift', forlust: 'text-skrift' } as const;

export function Spelbord({ bordId, spelareId, sprak, scen, vagar, utseende }: Spelbordsval): ReactElement {
  const bord = useRef<Bordet>(null);
  const sektion = useRef<HTMLElement>(null);
  const rutfokus = useRef(false);
  const dialogbyte = useRef(-Infinity), scenbyte = useRef(-Infinity);
  const noteraByte = useCallback(() => { dialogbyte.current = performance.now(); }, []);
  const [tryck, setTryck] = useState(0);
  const [sagt, setSagt] = useState(TYST);
  const [oppnad] = useState(garAttRita(scen) ? scen : null);
  /** Listan från öppningen gäller hela besöket, som scenen. */
  const [utbud] = useState(oppnad && attValja(utseende));
  const [utseendeval] = useState(() => skapaUtseendeval(() => window.localStorage));
  // Servern och den första ritningen ger förvalet.
  const sparat = useSyncExternalStore(utseendeval.lyssna, utseendeval.las, () => FORVALET);
  const visas = oppnad && visasNu(oppnad, utbud, sparat);
  const [kalla, setKalla] = useState<Scenkalla | null>(null);
  const [scenbild, setScenbild] = useState<Scenbild>({ lage: oppnad ? 'hamtar' : 'platt', kort: [] });
  const [ringar, setRingar] = useState<readonly Platspunkt[]>([]);
  const syntes = useRef(false);
  /** Rutorna flyttar sig när scenen tar över eller faller. Ett tryck på väg ska inte hamna på en annan ruta. Konsolen ligger still. */
  const vidBild = useCallback((ny: Scenbild) => {
    const syns = ny.lage === 'dealer';
    if (syns !== syntes.current) scenbyte.current = performance.now();
    syntes.current = syns;
    setScenbild(ny);
  }, []);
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
      className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-3 px-4 py-3"
      onClickCapture={sparra}
      onFocus={({ target }) => { rutfokus.current = target.closest('[data-ruta]') !== null; }}
      // Byter webbläsaren fönster är rutan kvar som den aktiva. En ruta som försvinner säger inget, och då ligger svaret kvar.
      onBlur={({ target }) => { if (document.activeElement !== target) rutfokus.current = false; }}
    >
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
        <p className="text-md text-svag">
          {ord.saldo} <span className="font-tal text-skrift">{belopp(bild?.saldo, bild?.valuta, sprak)}</span>
        </p>
        {knapp?.val === 'lobby' || vag?.val === 'lobby' ? null : <Lankknapp slag="tyst" href={vagar.lobby}>{ord.vagar.lobby}</Lankknapp>}
      </div>
      {/* På telefon två rader höjd hela tiden: beskedet om ett fullt bord tar två, och bordet ska inte flytta sig när det kommer. */}
      <div className="flex min-h-[2lh] flex-wrap items-center gap-x-4 gap-y-2 text-lg min-[861px]:min-h-11">
        <output className="min-w-0 flex-1 basis-40">
          <span className={klassnamn('block text-lg font-medium', larm ? 'text-fel' : RADFARG[utfall ?? 'lika'])}>{rad}</span>
          {orsak ? <span className="block text-sm text-svag">{orsak}</span> : null}
        </output>
        {sekunder === null ? null : <span role="timer" className="font-tal text-lg text-skrift">{sekunder} s</span>}
        {knapp === null ? null : knapp.val === 'loggaIn' || knapp.val === 'lobby' ? (
          <Lankknapp slag="primar" href={vagar[knapp.val]}>{knapp.text}</Lankknapp>
        ) : (
          <Knapp slag="primar" onClick={tryckt}>{knapp.text}</Knapp>
        )}
        {vag === null ? null : <Lankknapp slag={knapp ? 'sekundar' : 'primar'} href={vagar[vag.val]}>{vag.text}</Lankknapp>}
      </div>
      {/* Raden säger vems tur det är. Här får skärmläsaren korten: ett nytt nr ger ett nytt stycke, och det läses upp. */}
      <div data-upplast aria-live="polite" aria-atomic className="sr-only"><p key={upplast.nr}>{upplast.text}</p></div>
      <PlattBord
        bild={bild} skarm={skarm} ord={ord} vantar={oppning?.kommando.lage !== 'ledig'} onRuta={ansluten ? (ruta) => vidTryck({ slag: 'ruta', ruta }) : undefined}
        konsol={bild && oppning ? <Konsol bild={bild} kommando={oppning.kommando} ansluten={ansluten} ord={ord} vidTryck={vidTryck} rutfokus={rutfokus} vidDialogbyte={noteraByte} utseende={utseendet} /> : null}
        scen={oppnad && visas && {
          syns: scenbild.lage === 'dealer', ringar, filt: visas.bord.filt,
          bild: kalla && <Dealerbild kalla={kalla} scen={oppnad} {...visas} lage={scenbild.lage} vidBild={vidBild} vidRingar={setRingar} />,
        }}
      />
    </section>
  );
}
