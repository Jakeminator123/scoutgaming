'use client';

import type { Niva, Uppspelare } from '@scout/visning-scen3d';
import { Fel, Knapp, Segment, Tomt, Vantar } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { useEffect, useMemo, useRef, useState } from 'react';
import { graStudio as ord } from '../../../texter/gra-studio.ts';
import type { Utbud } from '../../../utbud.ts';
import type { Scenval } from '../../../valen.ts';
import { delarna, forstaScenen } from './delarna.ts';

const NIVAER = (['dator', 'telefon', 'enkel'] as const).map((varde) => ({ varde, namn: ord.nivaer[varde] }));

/** Sökarens hörn runt bilden. En telefon är smal, och då sluter sig hörnen om den. Rutan har alltid samma höjd, så att inget under den hoppar. På en smal skärm glider de inte: då hade de stuckit ut medan fönstret byter storlek. */
const HORNEN = {
  bred: 'inset-x-3 lg:-inset-x-3',
  smal: 'inset-x-[calc(50cqw-28.125cqh+0.75rem)] lg:inset-x-[calc(50cqw-28.125cqh-0.75rem)]',
} as const;

/** Scenens egna fel går att visa som de är. */
const meningen = (fel: unknown): string => (fel instanceof Error && fel.message ? fel.message : ord.ingenScen);

type Lage = { slag: 'laddar' } | { slag: 'klar' } | { slag: 'fel'; mening: string };

type Scenens = { val: Scenval; utbud: Utbud; bordsfil: string | null; niva: Niva; vidScen: (uppspelare: Uppspelare | null) => void };

/** Ritytan och scenen på den. En ny nivå eller ett nytt försök är en ny komponent, med en ny yta. */
function Ritad({ val, utbud, bordsfil, niva, vidScen, igen }: Omit<Scenens, 'bordsfil'> & { bordsfil: string; igen: () => void }) {
  const duk = useRef<HTMLCanvasElement>(null);
  const { visning, bakgrundsnamn, bord, sko, slask } = useMemo(() => delarna(val, utbud), [val, utbud]);
  const [lage, setLage] = useState<Lage>({ slag: 'laddar' });
  const [uppspelare, setUppspelare] = useState<Uppspelare | null>(null);
  /** Bakgrunden som syns just nu. Den förra ligger kvar tills ett nytt rum är hämtat. */
  const [syns, setSyns] = useState<string>();
  const [rumsfel, setRumsfel] = useState<{ id: string; mening: string } | null>(null);
  const [rumsforsok, setRumsforsok] = useState(0);

  // Bakgrunden läggs på efteråt, av samma kod som vid ett byte. Då går det att veta när rummet syns.
  const [borjan] = useState(() => forstaScenen({ bord, sko, slask }));

  useEffect(() => {
    let kvar = true;
    let egen: Uppspelare | null = null;
    const slut = (mening: string): void => {
      if (!kvar) return;
      setUppspelare(null);
      setLage({ slag: 'fel', mening });
    };
    const starta = async (): Promise<void> => {
      // 3D-koden är stor och hämtas först här. Webbläsarens eget fel är på engelska och visas inte.
      const dorr = await import('@scout/visning-scen3d').catch(() => null);
      if (!kvar || !duk.current) return;
      if (!dorr) return slut(ord.ingenScen);
      try {
        egen = dorr.skapaUppspelare({ yta: duk.current, scen: borjan, filer: { bord: bordsfil }, niva, fel: slut });
        setUppspelare(egen);
        await egen.klar;
        if (kvar) setLage((nu) => (nu.slag === 'fel' ? nu : { slag: 'klar' }));
      } catch (fel) {
        slut(meningen(fel));
      }
    };
    void starta();
    return () => {
      kvar = false;
      egen?.stang();
    };
  }, [borjan, bordsfil, niva]);

  const klar = lage.slag === 'klar' ? uppspelare : null;
  useEffect(() => (vidScen(klar), () => vidScen(null)), [vidScen, klar]);
  useEffect(() => uppspelare?.bytBord(bord), [uppspelare, bord]);
  useEffect(() => uppspelare?.bytTillbehor({ sko, slask }), [uppspelare, sko, slask]);
  useEffect(() => {
    if (!uppspelare) return;
    let kvar = true;
    const byt = async (): Promise<void> => {
      try {
        await uppspelare.bytBakgrund(visning, visning.slag === 'rum' ? visning.bild : undefined);
        if (!kvar) return;
        setSyns(val.bakgrund);
        setRumsfel(null);
      } catch (fel) {
        if (kvar) setRumsfel({ id: val.bakgrund, mening: meningen(fel) });
      }
    };
    void byt();
    return () => {
      kvar = false;
    };
  }, [uppspelare, visning, val.bakgrund, rumsforsok]);

  const felet = rumsfel?.id === val.bakgrund ? rumsfel.mening : null;
  const hamtar = uppspelare !== null && syns !== val.bakgrund;
  const rad = lage.slag === 'klar' ? (felet ?? (hamtar ? ord.hamtarRummet : null)) : null;
  return (
    <figure
      aria-label={ord.bilden(bord.namn, bakgrundsnamn)}
      className={klassnamn('relative mx-auto h-full overflow-hidden bg-yta lg:rounded-sm', niva === 'telefon' ? 'aspect-9/16' : 'w-full')}
    >
      <canvas ref={duk} data-scen={lage.slag} data-bakgrund={syns} className="absolute inset-0 block size-full" />
      {lage.slag === 'klar' ? null : (
        <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-yta">
          {lage.slag === 'laddar' ? <Vantar namn={ord.hamtarScenen} /> : <Fel rubrik={lage.mening} atgard={<Knapp onClick={igen}>{ord.igen}</Knapp>} />}
        </div>
      )}
      {/* Ligger på bilden, så att sidan inte hoppar när ett rum hämtas. */}
      <div className="absolute inset-x-5 bottom-5 flex">
        <div className={rad ? 'glas flex min-w-0 animate-tona-in flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5' : undefined}>
          <output className="min-w-0 text-base">{rad}</output>
          {felet && rad ? (
            <Knapp
              onClick={() => {
                setRumsfel(null);
                setRumsforsok(rumsforsok + 1);
              }}
            >
              {ord.igen}
            </Knapp>
          ) : null}
        </div>
      </div>
    </figure>
  );
}

/**
 * Bordet i 3D, samma kod som i spelet, i sökarens hörn. `vidScen` får scenen när den är klar, och null när den stängs. På en smal skärm
 * följer bilden med medan man väljer, och får därför ta mindre än halva höjden.
 */
export function Scen({ bordsfil, ...resten }: Scenens) {
  const [forsok, setForsok] = useState(0);
  return (
    <div className="@container-size relative h-[max(38svh,16rem)] w-full liggande:h-[calc(100svh-5.5rem)] lg:aspect-video lg:h-auto">
      {bordsfil === null ? (
        <div className="grid size-full place-items-center bg-yta lg:rounded-sm">
          <Tomt rubrik={ord.ingetBord}>{ord.ingetBordRad}</Tomt>
        </div>
      ) : (
        <Ritad key={`${resten.niva} ${forsok}`} {...resten} bordsfil={bordsfil} igen={() => setForsok(forsok + 1)} />
      )}
      <span
        aria-hidden
        className={klassnamn(
          'sokarhorn pointer-events-none absolute! inset-y-3 lg:-inset-y-3 lg:transition-[left,right] lg:duration-500 lg:ease-mjuk',
          HORNEN[resten.niva === 'telefon' ? 'smal' : 'bred'],
        )}
      />
    </div>
  );
}

/** Nivån gäller bara den som tittar och följer inte med i länken. Frågan syns inte: de tre orden säger den. */
export const VisaSom = ({ niva, onByt }: { niva: Niva; onByt: (niva: Niva) => void }) => (
  <div className="w-full max-w-sm min-w-0 [&_legend]:sr-only">
    <Segment etikett={ord.visaSom} val={NIVAER} valt={niva} onByt={onByt} />
    {niva === 'enkel' ? <p className="mt-2 text-sm text-svag">{ord.enkel}</p> : null}
  </div>
);
