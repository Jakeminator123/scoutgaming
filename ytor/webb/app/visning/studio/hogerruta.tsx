'use client';

import { Bekrafta, Knapp, Kort as Yta, Lankknapp, Marke, Segment, type Ton, useKvitto } from '@scout/visning-utseende';
import { PilNer, Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { studio } from '../../../texter/visning/studio.ts';
import { Bestall } from './bestall.tsx';
import { Forlopp } from './bygge.tsx';
import { Direktivet } from './direktiv.tsx';
import { foljder, kanAngra, kanValja, knappar, type Karthandelse, type Kartlage, type Klipp, type Klipplage, type Knapp as Knappnamn, type Kort, passar, type Val, valt } from './hogerruta.ts';
import { klipprad } from './karta.ts';
import { Klippbild, Klippruta } from './klippbild.tsx';
import { useKarta } from './minne.tsx';

const { karta: ord } = studio;
const TON: Record<Klipplage, Ton> = { gors: 'neutral', stannade: 'fel', nytt: 'varning', godkant: 'godkant', 'passar-inte': 'varning', vantar: 'neutral' };
const VAL: readonly Val[] = ['forval', 'variant', 'bort'];
/** Klippen på samma ruta visar olika delar av rörelsen, så att bilderna går att skilja åt. */
const stillbild = (nr: number) => [0.5, 0.36, 0.68, 0.24][nr % 4];
const lista = (ett: readonly string[]) => new Intl.ListFormat('sv').format(ett);

/** Bredvid kartan på dator, under den på telefon. Samma gräns som lg. */
export const liggerBredvid = () => matchMedia('(min-width: 64rem)').matches;

/** Klippen på rutan, med bild. */
function Klippval({ kort, klipp, onVal }: { kort: Kort; klipp: Klipp | null; onVal: (id: string) => void }) {
  const under = (ett: Klipp) => (ett.lage !== 'godkant' ? (ett.lage === 'nytt' ? ord.ny : ord.lagen[ett.lage]) : ett.val === 'bort' ? ord.val.bort.rad : ord.val[ett.val].namn);
  return (
    <fieldset className="min-w-0" aria-label={ord.klippen}>
      <div className="grid grid-cols-3 gap-2">
        {kort.klipp.map((ett, nr) => (
          <button
            key={ett.id}
            type="button"
            aria-pressed={ett === klipp}
            onClick={() => onVal(ett.id)}
            className="flex min-w-0 flex-col overflow-hidden rounded-md border border-faltkant bg-dampad text-left transition-colors duration-150 hover:border-skrift aria-pressed:border-accent aria-pressed:ring-1 aria-pressed:ring-accent"
          >
            <Klippruta kort={kort} t={stillbild(nr)} tomt={ett.lage === 'gors' || ett.lage === 'stannade'} className={klassnamn((ett.val === 'bort' || ett.lage === 'vantar') && 'opacity-35')} />
            <span className="block w-full px-2 py-1.5">
              <span className="block truncate text-sm font-medium">{ett.namn}</span>
              <span className="block text-xs text-svag">{under(ett)}</span>
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Ett klipp som görs: hur långt det har kommit, i ord och som en stapel. */
const Gors = ({ andel }: { andel: number }) => (
  <div className="flex flex-col gap-2">
    <p aria-live="polite" className="text-md">
      {ord.forlopp[Math.min(ord.forlopp.length - 1, Math.floor(andel * ord.forlopp.length))]}
    </p>
    <Forlopp andel={andel} namn={ord.lagen.gors} />
  </div>
);

/** Direktivet i korthet. Hela blocket öppnar det. */
function Direktivrad({ kort, onOppna }: { kort: Kort; onOppna: () => void }) {
  const { text, stamning, ofta } = kort.direktiv;
  return (
    <div className="border-t border-linje pt-4">
      <p className="text-sm text-svag">{ord.direktiv.text}</p>
      <p className="mt-1 text-md text-pretty wrap-break-word">{text || ord.direktiv.inget}</p>
      {text ? <p className="mt-1 text-sm text-svag">{[stamning ? `${ord.direktiv.stamning}: ${ord.direktiv.stamningar[stamning].toLowerCase()}` : null, `${ord.direktiv.ofta}: ${ord.direktiv.oftaVal[ofta].toLowerCase()}`].filter(Boolean).join(' · ')}</p> : null}
      <Knapp className="mt-3 w-full" onClick={onOppna}>
        {text ? ord.direktiv.andra : ord.direktiv.skriv}
      </Knapp>
    </div>
  );
}

function Mer({ kort, val, onVal }: { kort: Kort; val: readonly Knappnamn[]; onVal: (knapp: Knappnamn) => void }) {
  const rad = 'w-full justify-start px-3';
  return (
    // Knapparna hamnar ofta nedanför kanten, så de rullas fram när de visas.
    <details
      className="group border-t border-linje pt-2"
      onToggle={(handelse) => {
        if (handelse.currentTarget.open) handelse.currentTarget.scrollIntoView({ block: 'nearest' });
      }}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md px-3 text-md font-medium hover:bg-upphojd [&::-webkit-details-marker]:hidden">
        {ord.mer}
        <PilNer aria-hidden className="size-4 text-svag transition-transform duration-150 group-open:rotate-180" />
      </summary>
      <div className="mt-1 flex flex-col">
        {val.map((knapp) =>
          knapp === 'justera' ? (
            <Lankknapp key={knapp} slag="tyst" kommer className={klassnamn(rad, 'justify-between')}>
              {ord.knappar[knapp]}
            </Lankknapp>
          ) : (
            <Knapp key={knapp} slag="tyst" className={klassnamn(rad, 'text-skrift', knapp === 'radera' && 'text-fel not-disabled:hover:text-fel')} onClick={() => onVal(knapp)}>
              {ord.knappar[knapp]}
            </Knapp>
          ),
        )}
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-3 border-t border-linje px-3 pt-3 text-sm">
        {(
          [
            [ord.borjar, ord.stallen[kort.fran]],
            [ord.slutar, ord.stallen[kort.till]],
          ] as const
        ).map(([vad, varde]) => (
          <div key={vad} className="min-w-0">
            <dt className="text-svag">{vad}</dt>
            <dd className="mt-0.5">{varde}</dd>
          </div>
        ))}
        <dd className="col-span-2 font-tal text-xs wrap-break-word text-svag">{klipprad(kort)}</dd>
      </dl>
    </details>
  );
}

const RADER: Partial<Record<Klipplage, string>> = { stannade: ord.stannadeRad, nytt: ord.nyttRad, 'passar-inte': ord.passarInteRad, vantar: ord.vantarRad };

/** Rubriken för läget: vad rutan heter, eller vad man håller på med. */
function rubriken({ ruta }: Kartlage, kort: Kort): string {
  if (ruta === 'direktiv') return ord.direktiv.rubrik;
  if (ruta === 'bestall') return ord.bestallning.rubrik;
  if (ruta === 'variant') return ord.bestallning.variantRubrik;
  return ruta === 'flytta' ? ord.flytta.rubrik : kort.namn;
}

/** Kartans högerruta. Ett läge i taget och högst en fylld knapp, ur knappar(). */
export function Hogerruta({ ref, onKartan }: { ref: RefObject<HTMLDivElement | null>; onKartan: () => void }) {
  const [lage, stega] = useKarta();
  const visaKvitto = useKvitto();
  const [fragar, fraga] = useState(false);
  const rubrik = useRef<HTMLHeadingElement>(null);
  const { kort, klipp } = valt(lage);
  const { ruta, nej } = lage;
  const valbart = kanValja(kort, klipp);

  // Försvinner knappen man tryckte på när läget byts tar rubriken över fokus. Finns den kvar får man stå kvar på den.
  const nyckel = `${kort.id} ${ruta} ${valbart} ${klipp?.id} ${klipp?.lage}`;
  const forra = useRef(nyckel);
  useEffect(() => {
    if (forra.current === nyckel) return;
    // Ett klipp som blir klart av sig självt får inte rulla sidan.
    const blevKlart = forra.current.endsWith(' gors') && nyckel.endsWith(' nytt');
    forra.current = nyckel;
    if (ruta === 'flytta' && !liggerBredvid()) return;
    if (!document.activeElement || document.activeElement === document.body) rubrik.current?.focus({ preventScroll: blevKlart });
  }, [nyckel, ruta]);

  const gor = (handelse: Karthandelse, text: string) => {
    stega(handelse);
    visaKvitto({ text, sak: 'karta' });
  };
  const tillbaka = () => stega({ gor: 'oppna', ruta: 'kortet' });

  // Ett klipp som väntar på radering hindrar inte en ny beställning när rutan är tom.
  const tom = !klipp || (klipp.lage === 'vantar' && !kort.klipp.some(({ lage: ett }) => ett !== 'vantar'));
  const { fylld, bredvid, mer } = knappar(kort, tom ? null : klipp);
  // Finns ingen annan ruta som passar visas inte Flytta till.
  const kanFlytta = lage.kort.some((ett) => ett.id !== kort.id && passar(kort, ett) === null);
  const underMer = mer.filter((knapp) => knapp !== 'flytta' || kanFlytta);
  const tryck = (knapp: Knappnamn) => {
    switch (knapp) {
      case 'gor-klar':
        return gor({ gor: 'bestall', vag: 'gor-klar' }, ord.kvitton.bestallt);
      case 'bestall':
        return stega({ gor: 'oppna', ruta: 'bestall' });
      case 'bestall-variant':
        return stega({ gor: 'oppna', ruta: 'variant' });
      case 'flytta':
        return stega({ gor: 'oppna', ruta: 'flytta' });
      case 'radera':
      case 'dra-tillbaka':
        return fraga(true);
      case 'avbryt':
        return gor({ gor: 'avbryt' }, klipp?.fore ? ord.kvitton.avbrutetKvar : ord.kvitton.avbrutet);
      case 'forsok-igen':
      case 'gor-om':
        return gor({ gor: knapp }, ord.kvitton.bestallt);
      case 'ta-bort':
        return gor({ gor: 'ta-bort' }, ord.kvitton.borttaget);
      case 'godkann':
        return gor({ gor: 'godkann' }, ord.kvitton.godkant);
      case 'underkann':
        return gor({ gor: 'underkann' }, ord.kvitton.underkant);
      case 'flytta-over':
        return gor({ gor: 'flytta-over' }, ord.kvitton.flyttatOver);
      case 'justera':
        return undefined;
    }
  };

  const gors = klipp?.lage === 'gors';
  const nr = klipp ? kort.klipp.indexOf(klipp) : 0;

  let innehall: ReactNode;
  if (ruta === 'direktiv') {
    innehall = (
      <Direktivet
        direktiv={lage.utkast ?? kort.direktiv}
        onByt={(direktiv) => stega({ gor: 'utkast', direktiv })}
        onSpara={(direktiv) => gor({ gor: 'direktiv', direktiv }, ord.kvitton.direktiv)}
        onAvbryt={tillbaka}
      />
    );
  } else if (ruta === 'bestall' || ruta === 'variant') {
    innehall = (
      <Bestall
        key={`${kort.id} ${ruta}`}
        kort={kort}
        variant={ruta === 'variant'}
        onBestall={(vag, skilja) => gor({ gor: 'bestall', vag, skilja }, ord.kvitton.bestallt)}
        onAvbryt={tillbaka}
      />
    );
  } else if (ruta === 'flytta') {
    innehall = (
      <>
        <Klippbild kort={kort} stilla={stillbild(nr)} />
        <p className="text-md">{ord.flytta.rad}</p>
        <output className="flex gap-2 text-md text-varning empty:hidden">
          {nej ? (
            <>
              <Varningsikon aria-hidden className="mt-1 size-4 shrink-0" />
              {ord.flytta.nej[nej]}
            </>
          ) : null}
        </output>
        <Knapp onClick={tillbaka}>{ord.knappar.avbryt}</Knapp>
      </>
    );
  } else {
    innehall = (
      <>
        <Klippbild key={klipp?.id ?? kort.id} kort={kort} sekunder={klipp?.sekunder} tomt={!klipp || gors || klipp.lage === 'stannade'} stilla={stillbild(nr)} />
        {kort.klipp.length > 1 ? <Klippval kort={kort} klipp={klipp} onVal={(id) => stega({ gor: 'valj-klipp', klipp: id })} /> : null}
        {klipp?.rad ? (
          <div>
            <p className="text-sm text-svag">{ord.skiljer}</p>
            <p className="mt-1 text-md text-pretty wrap-break-word">{klipp.rad}</p>
          </div>
        ) : null}
        {gors ? <Gors andel={klipp.andel} /> : null}
        {klipp && RADER[klipp.lage] ? <p className="text-md text-pretty">{RADER[klipp.lage]}</p> : null}
        {klipp ? null : <p className="text-md text-pretty">{fylld === 'gor-klar' ? ord.hal.finns : fylld ? ord.hal.saknas : ord.hal.utanVag}</p>}
        {klipp && klipp.spel.length > 0 ? <p className="text-sm text-svag">{ord.anvands(lista(klipp.spel))}</p> : null}
        {valbart ? (
          <div>
            <Segment
              etikett={ord.val.etikett}
              val={VAL.map((varde) => ({ varde, namn: ord.val[varde].namn }))}
              valt={klipp.val}
              onByt={(val) => gor({ gor: 'val', val }, ord.kvitton.val)}
            />
            <p className="mt-2 text-sm text-svag">{ord.val[klipp.val].rad}</p>
          </div>
        ) : null}
        {fylld || bredvid ? (
          // Nycklarna gör att fokus aldrig följer med från en knapp till en annan, som från Avbryt till Underkänn.
          <div className="flex flex-wrap gap-2">
            {fylld ? (
              <Knapp key={fylld} slag="primar" className="flex-1" onClick={() => tryck(fylld)}>
                {ord.knappar[fylld]}
              </Knapp>
            ) : null}
            {bredvid ? (
              <Knapp key={bredvid} className="flex-1" onClick={() => tryck(bredvid)}>
                {ord.knappar[bredvid]}
              </Knapp>
            ) : null}
          </div>
        ) : null}
        {kanAngra(lage) ? (
          <Knapp className="w-full" onClick={() => gor({ gor: 'angra' }, ord.kvitton.angrat)}>
            {ord.knappar.angra}
          </Knapp>
        ) : null}
        {tom || klipp.lage === 'godkant' ? <Direktivrad kort={kort} onOppna={() => stega({ gor: 'oppna', ruta: 'direktiv' })} /> : null}
        {underMer.length > 0 ? <Mer key={`mer ${klipp?.id}`} kort={kort} val={underMer} onVal={tryck} /> : null}
      </>
    );
  }

  const foljd = klipp ? foljder(kort, klipp) : null;
  const drar = foljd !== null && foljd.spel.length > 0;
  return (
    <Yta ref={ref} className="scroll-mt-4 self-start lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
      <Knapp slag="tyst" ikon={<PilNer aria-hidden className="rotate-180" />} className="-mt-2 mb-2 -ml-3 lg:hidden" onClick={onKartan}>
        {ord.tillKartan}
      </Knapp>
      <header className="mb-4">
        {ruta === 'kortet' ? (
          <p className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-svag">
            <Marke ton={klipp ? TON[klipp.lage] : 'neutral'}>{klipp ? ord.lagen[klipp.lage] : ord.saknas}</Marke>
            {klipp ? `${klipp.namn} · ${ord.sekunder(klipp.sekunder)}` : null}
          </p>
        ) : (
          <p className="mb-1 text-sm text-svag">{kort.namn}</p>
        )}
        <h2 ref={rubrik} tabIndex={-1} className="scroll-mt-20 text-2xl wrap-break-word outline-none">
          {rubriken(lage, kort)}
        </h2>
      </header>
      <div className="flex flex-col gap-4">{innehall}</div>

      {klipp && foljd ? (
        <Bekrafta
          oppen={fragar}
          rubrik={drar ? ord.radera.draFraga(klipp.namn) : ord.radera.fraga(klipp.namn)}
          foljder={[
            ...(drar ? [ord.radera.spel(lista(foljd.spel))] : []),
            foljd.blirHal ? ord.radera.blirHal : foljd.nyttForval ? ord.radera.nyttForval(foljd.nyttForval) : ord.radera.inget,
            ord.radera.slut,
          ]}
          knapp={ord.knappar[drar ? 'dra-tillbaka' : 'radera']}
          slag={drar ? 'primar' : 'fara'}
          avbryt={ord.radera.behall}
          onJa={() => {
            fraga(false);
            gor({ gor: 'radera' }, drar ? ord.kvitton.tillbakadraget : ord.kvitton.raderat);
            // Frågan ligger kvar en bildruta till, och knappen under Mer som öppnade den är borta.
            requestAnimationFrame(() => rubrik.current?.focus());
          }}
          onAvbryt={() => fraga(false)}
        />
      ) : null}
    </Yta>
  );
}
