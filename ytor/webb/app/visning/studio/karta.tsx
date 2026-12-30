'use client';

import { Knapp, Lankknapp, Segment, Tipstext, useKvitto } from '@scout/visning-utseende';
import { Bock, PilHoger, PilNer, Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { studio } from '../../../texter/visning/studio.ts';
import { Dockbild } from './dockbild.tsx';
import { Hogerruta, liggerBredvid } from './hogerruta.tsx';
import { type Karthandelse, type Klipplage, type Kort, passar, valt } from './hogerruta.ts';
import { rutnat, type Stadium, summera } from './karta.ts';
import { useScen } from './meny.tsx';
import { useKarta, useSkapa } from './minne.tsx';
import { medKarta, valdDealer } from './skapa.ts';
import { stegadress } from './steg.ts';

const { karta: ord } = studio;

// Finns: fylld med bock. Saknas: ihålig med streckad kant. Vald: en ring utanför rutan, och lime. Fylld eller ihålig är den som förut.
const RING = 'relative z-10 ring-2 ring-accent ring-offset-2 ring-offset-bakgrund';
function utseende(finnsDen: boolean, vald: boolean) {
  if (finnsDen) return vald ? `${RING} border-accent bg-accent text-pa-accent` : 'border-skrift bg-skrift/75 text-bakgrund';
  return vald ? `${RING} border-dashed border-accent bg-bakgrund text-accent` : 'border-dashed border-faltkant text-svag';
}

/** Det viktigaste som händer i rutan just nu. Ett klipp som görs går före ett som väntar på granskning. */
const HANDER: readonly Klipplage[] = ['gors', 'nytt', 'stannade', 'passar-inte'];
const handelsen = (kort: Kort) => HANDER.find((lage) => kort.klipp.some((ett) => ett.lage === lage));

/** flytt är null när inget flyttas. Annars om rutan passar för klippet som flyttas, eller är den som klippet ligger i. */
type Flytt = 'passar' | 'passar-inte' | 'harifran' | null;
function Ruta({ kort, vald, flytt, onVal, children }: { kort: Kort; vald: boolean; flytt: Flytt; onVal: () => void; children?: ReactNode }) {
  const hander = handelsen(kort);
  const namn = [
    kort.namn,
    kort.finns ? ord.finns : ord.saknas,
    kort.varianter > 0 ? ord.varianter(kort.varianter) : null,
    hander ? ord.lagen[hander] : null,
    flytt === 'passar' ? ord.flytta.passar : null,
  ];
  const knapp = (
    <button
      type="button"
      data-ruta
      aria-label={namn.filter(Boolean).join(', ')}
      aria-pressed={vald}
      onClick={onVal}
      className={klassnamn(
        'flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-md border text-base font-medium transition-[background-color,border-color,color,opacity] duration-150 hover:border-accent',
        utseende(kort.finns, vald),
        flytt === 'passar' && 'border-solid border-accent bg-accent/20 text-accent shadow-[0_0_1.25rem_-0.25rem] shadow-accent/60',
        flytt === 'passar-inte' && 'opacity-30',
      )}
    >
      {children}
      {kort.varianter > 0 ? <span className="font-tal">+{kort.varianter}</span> : kort.finns ? <Bock aria-hidden strokeWidth={3} className="size-4 shrink-0" /> : null}
      {hander === 'nytt' ? <span className="rounded-full bg-varning px-1.5 text-xs font-semibold text-pa-accent">{ord.ny}</span> : null}
      {hander === 'gors' ? <span className="text-sm motion-safe:animate-pulse">{ord.gors}</span> : null}
      {hander === 'stannade' || hander === 'passar-inte' ? <Varningsikon aria-hidden className={klassnamn('size-4 shrink-0', !vald && !flytt && 'text-varning')} /> : null}
    </button>
  );
  // Utanför given står namnet redan i rutan.
  return children ? knapp : <Tipstext text={kort.namn}>{knapp}</Tipstext>;
}

function Forklaring() {
  const prov = 'grid size-5 place-items-center rounded-sm border [&_svg]:size-3';
  return (
    <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm text-svag">
      <li className="flex items-center gap-2">
        <span className={klassnamn(prov, utseende(true, false))}>
          <Bock aria-hidden strokeWidth={3} />
        </span>
        {ord.finns}
      </li>
      <li className="flex items-center gap-2">
        <span className={klassnamn(prov, utseende(false, false))} />
        {ord.saknas}
      </li>
      <li className="flex items-center gap-2">
        <span className="font-tal text-skrift">+2</span>
        {ord.flera}
      </li>
    </ul>
  );
}

/** Klippen som väntar på radering, var de än ligger på kartan. */
function Vantar({ kort, onVal }: { kort: readonly Kort[]; onVal: (klipp: string) => void }) {
  const [oppen, oppna] = useState(false);
  const vantar = kort.flatMap((ett) => ett.klipp.filter(({ lage }) => lage === 'vantar').map((klipp) => ({ klipp, hem: ett })));
  if (vantar.length === 0) return null;
  return (
    <>
      <Knapp aria-expanded={oppen} ikonEfter={<PilNer aria-hidden className={klassnamn('transition-transform duration-150', oppen && 'rotate-180')} />} onClick={() => oppna(!oppen)}>
        {ord.vantarKnapp(vantar.length)}
      </Knapp>
      {oppen ? (
        <ul className="flex basis-full flex-wrap gap-2 lg:justify-end">
          {vantar.map(({ klipp, hem }) => (
            <li key={klipp.id}>
              <Knapp onClick={() => onVal(klipp.id)}>
                {hem.namn} · {klipp.namn}
              </Knapp>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** Vems rörelser kartan visar. Finns en ny dealer går det att byta. */
function Vems() {
  const [skapa, stega] = useSkapa();
  const { id, namn } = valdDealer(skapa);
  const alla = medKarta(skapa);
  return (
    <div className="flex items-center gap-4">
      <Dockbild dealer={id} utsnitt="portratt" className="size-16 shrink-0 rounded-full border border-linje" />
      {alla.length > 1 ? (
        <div className="min-w-0 max-sm:flex-1 sm:min-w-72">
          <Segment etikett={ord.dealer} val={alla.map((en) => ({ varde: en.id, namn: en.namn }))} valt={id} onByt={(dealer) => stega({ gor: 'valj-dealer', dealer })} />
        </div>
      ) : (
        <p className="min-w-0">
          <span className="block text-sm text-svag">{ord.dealer}</span>
          <span className="block font-rubrik text-xl font-medium wrap-break-word">{namn}</span>
        </p>
      )}
    </div>
  );
}

/** Steg 3: kartan. Stadierna överst, rutorna i det valda stadiet, och högerrutan för rutan man har tryckt på. */
export function Karta() {
  const [lage, stega] = useKarta();
  const scen = useScen();
  const visaKvitto = useKvitto();
  const kartan = useRef<HTMLDivElement>(null);
  const panelen = useRef<HTMLDivElement>(null);
  const { kort: detValda } = valt(lage);
  const summor = summera(lage.kort);
  const rader = rutnat(lage.kort);
  const flyttar = lage.ruta === 'flytta';

  const rulla = (till: HTMLElement | null, fokus: HTMLElement | null | undefined) => {
    const lugnt = matchMedia('(prefers-reduced-motion: reduce)').matches;
    fokus?.focus({ preventScroll: true });
    till?.scrollIntoView({ block: 'start', behavior: lugnt ? 'auto' : 'smooth' });
  };
  // Under lg ligger panelen nedanför kartan, så den rullas fram. Nästa bildruta: då har panelen sitt nya innehåll.
  const visaPanelen = () => {
    if (!liggerBredvid()) requestAnimationFrame(() => rulla(panelen.current, panelen.current?.querySelector('h2')));
  };
  const visaKartan = () => rulla(kartan.current, kartan.current?.querySelector<HTMLElement>('[data-ruta][aria-pressed=true]'));
  useEffect(() => {
    if (flyttar && !liggerBredvid()) rulla(kartan.current, kartan.current?.querySelector<HTMLElement>('[data-flytt]'));
  }, [flyttar]);

  /** Går till ett annat kort. Ett direktiv som man höll på med sparas då, och det sägs. */
  const ga = (handelse: Karthandelse) => {
    stega(handelse);
    if (lage.utkast) visaKvitto({ text: ord.kvitton.direktivFor(detValda.namn), sak: 'karta' });
  };
  const tryck = (kort: Kort) => {
    if (!flyttar) {
      ga({ gor: 'valj-kort', kort: kort.id });
      return visaPanelen();
    }
    if (kort.id === detValda.id) return undefined;
    stega({ gor: 'flytta', till: kort.id });
    if (passar(detValda, kort)) return undefined;
    visaKvitto({ text: ord.kvitton.flyttat(kort.namn), sak: 'karta' });
    return visaPanelen();
  };
  const bytStadium = (stadium: Stadium) => {
    const forsta = lage.kort.find((kort) => kort.stadium === stadium);
    if (!forsta || stadium === detValda.stadium) return;
    // Medan ett klipp flyttas säger ett annat stadium varför det inte passar, i stället för att avbryta flytten.
    ga(flyttar ? { gor: 'flytta', till: forsta.id } : { gor: 'valj-kort', kort: forsta.id });
  };
  const flytt = (kort: Kort): Flytt => (!flyttar ? null : kort.id === detValda.id ? 'harifran' : passar(detValda, kort) ? 'passar-inte' : 'passar');
  const ruta = (kort: Kort, namn?: ReactNode) => (
    <Ruta key={kort.id} kort={kort} vald={kort.id === detValda.id} flytt={flytt(kort)} onVal={() => tryck(kort)}>
      {namn}
    </Ruta>
  );

  return (
    <>
      <Vems />
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
          <p className="flex flex-wrap items-baseline gap-x-3">
            <span className="font-rubrik text-nyckeltal font-medium tracking-[-0.035em] whitespace-nowrap">
              {ord.summa(
                summor.reduce((summa, rad) => summa + rad.finns, 0),
                lage.kort.length,
              )}
            </span>
            <span className="text-md text-svag">{ord.summaRad}</span>
          </p>
          <p className="text-base text-varning">{ord.obestamt}</p>
        </div>
        <Vantar
          kort={lage.kort}
          onVal={(klipp) => {
            ga({ gor: 'valj-klipp', klipp });
            visaPanelen();
          }}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10">
        <div ref={kartan} className="min-w-0 scroll-mt-4">
          {flyttar ? (
            <div className="sticky top-0 z-20 mb-3 rounded-lg border border-accent bg-bakgrund p-3 lg:hidden">
              <div className="flex items-center justify-between gap-3">
                <p data-flytt tabIndex={-1} className="text-md font-medium outline-none">
                  {ord.flytta.rad}
                </p>
                <Knapp onClick={() => stega({ gor: 'oppna', ruta: 'kortet' })}>{ord.knappar.avbryt}</Knapp>
              </div>
              <output className="block text-md text-varning">{lage.nej ? ord.flytta.nej[lage.nej] : null}</output>
            </div>
          ) : null}
          <fieldset aria-label={ord.valjStadium} className="grid min-w-0 grid-cols-3 gap-1.5 sm:grid-cols-6">
            {summor.map((rad) => (
              <button
                key={rad.stadium}
                type="button"
                aria-pressed={rad.stadium === detValda.stadium}
                onClick={() => bytStadium(rad.stadium)}
                className="flex min-h-16 min-w-0 flex-col justify-between gap-1 rounded-md border border-faltkant bg-dampad px-2 py-2 text-left transition-colors duration-150 hover:bg-upphojd aria-pressed:border-accent aria-pressed:bg-accent/10"
              >
                <span className="text-sm leading-tight font-medium wrap-break-word">{ord.stadier[rad.stadium]}</span>
                <span className="font-tal text-xs text-svag">{ord.summa(rad.finns, rad.av)}</span>
              </button>
            ))}
          </fieldset>

          {detValda.stadium === 'GIV' ? (
            <div className="mt-4 grid grid-cols-[3rem_repeat(5,minmax(0,1fr))] gap-1 sm:gap-1.5">
              <span aria-hidden className="self-end text-xs text-svag">
                {ord.plats}
              </span>
              {rader[0]?.rutor.map((en) => (
                <span key={en.kort} aria-hidden className="pb-1 text-center text-xs text-svag">
                  {en.kort === 1 ? `${ord.kort} 1` : en.kort}
                </span>
              ))}
              {rader.map(({ plats, rutor }) => (
                <Fragment key={plats}>
                  <span aria-hidden className={klassnamn('self-center font-medium', plats === 'dealer' ? 'text-xs' : 'font-tal text-md')}>
                    {plats === 'dealer' ? ord.dealern : plats}
                  </span>
                  {rutor.map((en) => ruta(en))}
                </Fragment>
              ))}
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {lage.kort.filter((kort) => kort.stadium === detValda.stadium).map((kort) => ruta(kort, <span className="min-w-0 py-2 pl-1 wrap-break-word">{kort.namn}</span>))}
            </div>
          )}
          <Forklaring />
        </div>
        <Hogerruta ref={panelen} onKartan={visaKartan} />
      </div>
      {/* Ingen fyllning: den fyllda knappen på sidan är högerrutans. */}
      <div>
        <Lankknapp href={stegadress('4-gra-studio', scen)} storlek="stor" ikonEfter={<PilHoger aria-hidden />} className="w-full sm:w-auto">
          {ord.vidare}
        </Lankknapp>
      </div>
    </>
  );
}
