'use client';

import type { Stadium } from '@scout/spel-blackjack/kontrakt/handlingar';
import { Segment, Sektion, Tomt } from '@scout/visning-utseende';
import { useRef, useState } from 'react';
import { klippnyckeln } from '../../../delar/klippforsok.ts';
import { useOsparat } from '../../../delar/klippval.tsx';
import type { Kartdocka } from '../../../klippvalsrutter.ts';
import { kartan as ord } from '../../../texter/kartan.ts';
import type { Spelunderlag } from './dockscen.ts';
import { Flyttyta } from './dra.tsx';
import { Filtren } from './filtren.tsx';
import type { Klippflytt } from './flytt.ts';
import { Hogerruta } from './hogerruta.tsx';
import { handerMedHal, iUrvalet, laget, nivaer, type Ruta, rutnatet, rutorna, type Urval } from './karta.ts';
import { Rundan } from './rundan.tsx';
import { Forklaring } from './ruta.tsx';
import { Rutnat } from './rutnat.tsx';
import { Rutrad } from './rutrad.tsx';
import type { Kartunderlag } from './underlag.ts';
import { UtanRuta } from './utan-ruta.tsx';

/** Samma gräns som lg i klasserna: från den ligger klippkortet bredvid kartan. */
const liggerBredvid = () => matchMedia('(min-width: 64rem)').matches;

type Val = Kartunderlag & {
  spelas: Spelunderlag | null; medSpar: readonly string[];
  /** Dealern vars klipp kartan visar. Null är standardlistan, utan något att välja. */
  dealerId: string | null;
  /** Dealern som en docka att beställa klipp för. Null för en filmdealer och utan dealer. */
  docka?: (Kartdocka & { readonly namn: string }) | null;
  /** Var dealerns klipp får ligga, räknat på servern. */
  flyttar: readonly Klippflytt[];
};

/** Steg 3: rundan överst, rutorna i det valda stadiet, och klippkortet för rutan man har tryckt på. Bara valen på ett klipp och det man skriver sparas. */
export function Kartan({ rutor, utanRuta, skrivna, spelas, medSpar, dealerId, flyttar, docka = null }: Val) {
  const [stadium, setStadium] = useState<Stadium>('giv');
  const [urval, setUrval] = useState<Urval>({ bara: 'kravs', hogstaNiva: null });
  const [baraSaknas, setBaraSaknas] = useState(false);
  const [onskadHand, setHand] = useState(1);
  const [valdId, setVald] = useState<string | null>(null);
  /** Rutan som någon har ändrat något i. Den står kvar fast Bara det som saknas hade dolt den. */
  const [rord, setRord] = useState<string | null>(null);
  /** Klippet som just har flyttats, och rutan det låg på. Kartan följer det till sitt nya kort, och tillbaka om flytten ångras. */
  const [foljer, setFoljer] = useState<{ readonly klipp: string; readonly ruta: string | null } | null>(null);
  const kartan = useRef<HTMLDivElement>(null);
  useOsparat(dealerId);
  const klippkortet = useRef<HTMLDivElement>(null);

  const rutanMed = (nyckel: string): Ruta | null =>
    rutor.find(({ vagar }) => vagar.some(({ klipp }) => klipp.some(({ rad }) => rad !== undefined && klippnyckeln(rad) === nyckel))) ?? null;
  const flyttat = foljer && rutanMed(foljer.klipp);
  if (foljer && flyttat && flyttat.id !== foljer.ruta) {
    // Sidan är omläst, och klippet ligger på ett annat kort. Allt som hade dolt det kortet ger vika.
    setFoljer({ klipp: foljer.klipp, ruta: flyttat.id });
    setVald(flyttat.id);
    setRord(flyttat.id);
    setStadium(flyttat.stadium);
    if (flyttat.mal.hand !== undefined && flyttat.mal.kort !== undefined) setHand(flyttat.mal.hand);
    if (!flyttat.kravs && urval.bara === 'kravs') setUrval({ ...urval, bara: 'allt' });
  }

  const iStadiet = iUrvalet(rutor, urval).filter((ruta) => ruta.stadium === stadium);
  // Bara stadier med kort har en hand att välja. I Delning är handen kolumnen.
  const hander = [...new Set(iStadiet.flatMap(({ mal }) => (mal.kort !== undefined && mal.hand !== undefined ? [mal.hand] : [])))].toSorted((a, b) => a - b);
  const hand = hander.includes(onskadHand) ? onskadHand : (hander[0] ?? 1);

  // Det som finns döljs först i det färdiga nätet, så att varje ruta står kvar på sin plats.
  const syns = (ruta: Ruta) => !baraSaknas || ruta.id === rord || laget(ruta, urval) !== 'finns';
  const { nat: helaNatet, resten: allaOvriga } = rutnatet(iStadiet, stadium, hand);
  const maskat = helaNatet && { ...helaNatet, rader: helaNatet.rader.map((rad) => ({ ...rad, rutor: rad.rutor.map((ruta) => (ruta && syns(ruta) ? ruta : null)) })) };
  const nat = rutorna(maskat).length > 0 ? maskat : null;
  const resten = allaOvriga.filter(syns);
  const andraMedHal = baraSaknas ? handerMedHal(iStadiet, stadium, hander, urval).filter((nr) => nr !== hand) : [];
  // Klippkortet visar aldrig en ruta som inte syns på kartan.
  const vald = [...rutorna(nat), ...resten].find(({ id }) => id === valdId) ?? null;

  const rulla = (till: HTMLElement | null | undefined, block: ScrollLogicalPosition) => {
    till?.focus({ preventScroll: true });
    till?.scrollIntoView({ block, inline: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const valj = (id: string) => {
    setFoljer(null);
    setVald(id);
    if (id !== rord) setRord(null);
    // Nästa bildruta: då har klippkortet sitt nya innehåll.
    if (!liggerBredvid()) requestAnimationFrame(() => rulla(klippkortet.current, 'start'));
  };
  const tillKartan = () => rulla(kartan.current?.querySelector<HTMLElement>('[data-ruta][aria-pressed=true]'), 'center');

  const namn = ord.stadier[stadium];
  const ingetSaknas = andraMedHal.length > 0 ? ord.ingetSaknasPa(hand) : ord.ingetSaknas;
  const tomt = iStadiet.length > 0 ? ingetSaknas : urval.bara === 'kravs' ? ord.kravsInte : ord.tomt;
  return (
    <>
      <Rundan rutor={rutor} urval={urval} valt={stadium} onByt={setStadium}>
        <Filtren urval={urval} nivaer={nivaer(rutor)} baraSaknas={baraSaknas} onUrval={setUrval} onBaraSaknas={(bara) => {
          setBaraSaknas(bara);
          setRord(null);
        }} />
      </Rundan>
      {/* Klippkortet blir bredare medan Justera är öppet, så att det går att sikta. */}
      <Flyttyta flyttar={flyttar} rutor={rutor} synliga={[...rutorna(nat), ...resten].map(({ id }) => id)} onFlyttat={(klipp) => setFoljer({ klipp, ruta: rutanMed(klipp)?.id ?? null })}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_23rem] xl:grid-cols-[minmax(0,1fr)_26rem] lg:has-data-justera:grid-cols-[minmax(0,1fr)_34rem]">
        <div ref={kartan} className="min-w-0">
          <Sektion rubrik={namn} atgarder={<Forklaring />}>
            <div className="flex flex-col gap-6">
              {hander.length > 1 ? (
                <Segment etikett={ord.valjHand} val={hander.map((nr) => ({ varde: String(nr), namn: ord.hand(nr) }))} valt={String(hand)} onByt={(nr) => setHand(Number(nr))} />
              ) : null}
              {andraMedHal.length > 0 ? <p className="text-sm text-pretty text-svag">{ord.andraSaknar(andraMedHal)}</p> : null}
              {nat ? <Rutnat key={stadium} namn={ord.rutnat(namn)} nat={nat} kolumn={stadium === 'delning' ? ord.hand : ord.kort} urval={urval} vald={vald?.id ?? null} onVal={valj} /> : null}
              {resten.length > 0 ? (
                <div>
                  {nat ? <h3 className="mb-3 text-lg">{ord.ovrigt}</h3> : null}
                  <Rutrad namn={nat ? ord.ovrigt : namn} rutor={resten} urval={urval} vald={vald?.id ?? null} onVal={valj} />
                </div>
              ) : null}
              {!nat && resten.length === 0 ? <Tomt rubrik={tomt} /> : null}
              {stadium === 'giv' ? (
                <div className="text-sm text-pretty text-svag">
                  <p>{ord.senareKort}</p>
                  {urval.bara === 'kravs' ? <p className="mt-1">{ord.andraHander}</p> : null}
                </div>
              ) : null}
            </div>
          </Sektion>
        </div>
        <Hogerruta
          ref={klippkortet} ruta={vald} rutor={rutor} urval={urval} spelas={spelas} medSpar={medSpar} dealerId={dealerId} skrivna={skrivna}
          onTillKartan={tillKartan} onRor={() => setRord(valdId)} visaKlipp={foljer?.klipp ?? null} docka={docka}
        />
      </div>
      </Flyttyta>
      <UtanRuta filmer={utanRuta} />
    </>
  );
}
