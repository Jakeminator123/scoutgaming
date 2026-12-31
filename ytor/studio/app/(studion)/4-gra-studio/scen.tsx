'use client';

import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import type { Bordsscen } from '@scout/innehall-scener/format';
import type { Niva, Uppspelare } from '@scout/visning-scen3d';
import { Fel, Knapp, Segment, Tomt, Vantar } from '@scout/visning-utseende';
import { useEffect, useMemo, useRef, useState } from 'react';
import { graStudio as ord } from '../../../texter/gra-studio.ts';
import type { Utbud } from '../../../utbud.ts';
import { type Scenval, visningen } from '../../../valen.ts';

const NIVAER = (['dator', 'telefon', 'enkel'] as const).map((varde) => ({ varde, namn: ord.nivaer[varde] }));

/** Ytans form. På en smal skärm följer den med medan man väljer, och får därför ta knappt halva höjden. */
const FORM: Readonly<Record<Niva, string>> = {
  dator: 'w-full max-lg:h-[45svh] lg:aspect-video',
  telefon: 'mx-auto aspect-[9/16] max-lg:h-[45svh] lg:w-full lg:max-w-80',
  enkel: 'w-full max-lg:h-[45svh] lg:aspect-video',
};

/** Scenens egna fel går att visa som de är. */
const meningen = (fel: unknown): string => (fel instanceof Error && fel.message ? fel.message : ord.ingenScen);

function delarna({ bakgrund, bord, sko, slask }: Scenval, utbud: Utbud) {
  const urLista = <T extends { readonly id: string }>(lista: readonly T[], id: string): T => lista.find((rad) => rad.id === id) ?? lista[0]!;
  return {
    visning: visningen(bakgrund, utbud) ?? { slag: 'studio' as const },
    bakgrundsnamn: utbud.bakgrunder.find(({ id }) => id === bakgrund)?.namn ?? ord.egenFarg,
    bord: urLista(utbud.bord, bord),
    sko: urLista(utbud.skor, sko),
    slask: urLista(utbud.slaskar, slask),
  };
}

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
  const [borjan] = useState<Bordsscen>(() => ({
    sceneId: 'studion', version: 1, dealer: { slag: 'stillbild' }, bord, mattversion: MATT.version, platsversion: PLATSVERSION,
    bakgrund: { slag: 'studio' }, sko, slask, stol: null, stillbild: null,
  }));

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
  return (
    <div className="min-w-0">
      <figure
        aria-label={ord.bilden(bord.namn, bakgrundsnamn)}
        className={`relative overflow-hidden rounded-xl border border-linje bg-yta ${FORM[niva]}`}
      >
        <canvas ref={duk} data-scen={lage.slag} data-bakgrund={syns} className="absolute inset-0 block size-full" />
        {lage.slag === 'klar' ? null : (
          <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-yta">
            {lage.slag === 'laddar' ? <Vantar namn={ord.hamtarScenen} /> : <Fel rubrik={lage.mening} atgard={<Knapp onClick={igen}>{ord.igen}</Knapp>} />}
          </div>
        )}
      </figure>
      {/* Raden har alltid sin höjd, så att sidan inte hoppar när ett rum hämtas. */}
      <div className="mt-2 flex min-h-6 flex-wrap items-center gap-x-4 gap-y-2">
        <output className="text-base text-svag">{lage.slag === 'klar' ? (felet ?? (hamtar ? ord.hamtarRummet : null)) : null}</output>
        {lage.slag === 'klar' && felet ? (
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
  );
}

/** Bordet i 3D, samma kod som i spelet. `vidScen` får scenen när den är klar, och null när den stängs. */
export function Scen({ bordsfil, ...resten }: Scenens) {
  const [forsok, setForsok] = useState(0);
  if (bordsfil === null) {
    return (
      <div className="rounded-xl border border-linje bg-yta">
        <Tomt rubrik={ord.ingetBord}>{ord.ingetBordRad}</Tomt>
      </div>
    );
  }
  return <Ritad key={`${resten.niva} ${forsok}`} {...resten} bordsfil={bordsfil} igen={() => setForsok(forsok + 1)} />;
}

/** Nivån gäller bara den som tittar och följer inte med i länken. */
export const VisaSom = ({ niva, onByt }: { niva: Niva; onByt: (niva: Niva) => void }) => (
  <div className="flex min-w-0 flex-col gap-3">
    <Segment etikett={ord.visaSom} val={NIVAER} valt={niva} onByt={onByt} />
    <p className="text-sm text-svag">{ord.enkel}</p>
  </div>
);
