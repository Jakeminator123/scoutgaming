'use client';

import { DOCKDELAR, type Dockdel, type Granskning } from '@scout/innehall-dockor/format';
import { Bekrafta, Knapp, Lankknapp, Snurra } from '@scout/visning-utseende';
import { Bock, Klarikon } from '@scout/visning-utseende/ikoner';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useId, useRef, useState, useTransition } from 'react';
import { Storyta } from '../../../delar/arbetssida.tsx';
import { Felmening } from '../../../delar/felmening.tsx';
import type { Granskafraga } from '../../../dockrutter.ts';
import { studioadress } from '../../../steg.ts';
import { granska as ord } from '../../../texter/granska.ts';
import type { Bordet } from './dockan.tsx';
import { type Granskafel, skapaGranskning } from './granskaforsok.ts';
import { Lagesmarke } from './lagesmarke.tsx';
import { Rorelseprovet } from './rorelseprovet.tsx';

/** Granskningen så som webbläsaren får den: tiden som text, och aldrig något konto. */
export type Granskad = Pick<Granskning, 'version' | 'lage' | 'rorelser'> & { nar: string | null; bockar: readonly Dockdel[] };

/** Det som trycktes: en bock, eller ett av besluten. */
type Tryckt = Dockdel | 'godkann' | 'godkann-inte';

/**
 * Den senaste versionen av dockan: rörelseprovet med sina bockar, Godkänn dealern och Godkänn inte. Allt som står här kommer ur
 * `granskning`, som servern läste. Inget visas som sparat för att någon tryckte. `utanProv` säger varför provet saknas, när det gör det.
 * Provet står stort, och beslutet bredvid. `stilla` är dockan innan provet finns, `over` står över bilden och `under` under beslutet.
 */
export function Granska({ id, docka, granskning, utanProv, bordet, over, stilla, under }: {
  id: string;
  docka: string;
  granskning: Granskad;
  utanProv: string;
  bordet: Bordet;
  over: ReactNode;
  stilla: ReactNode;
  under: ReactNode;
}) {
  const { version, lage, nar, rorelser, bockar } = granskning;
  const router = useRouter();
  const [laserOm, lasOm] = useTransition();
  const [svara] = useState(() => skapaGranskning(id, () => lasOm(() => router.refresh())));
  const [tryckt, setTryckt] = useState<Tryckt | null>(null);
  const [skickar, setSkickar] = useState(false);
  // Står kvar när en ny version visas, för då säger det varför bockarna är borta.
  const [fel, setFel] = useState<Granskafel | null>(null);
  /** Versionen som frågan om Godkänn inte gäller. En annan version stänger den. */
  const [fragar, setFragar] = useState<number | null>(null);
  const sparasDirekt = useId();

  // Knappen som trycktes finns inte efter ett beslut. Då får raden om läget fokus, och skärmläsaren läser den.
  const rad = useRef<HTMLOutputElement>(null);
  const visat = useRef(`${version} ${lage}`);
  useEffect(() => {
    const nu = `${version} ${lage}`;
    if (visat.current !== nu && document.activeElement === document.body) rad.current?.focus();
    visat.current = nu;
  }, [version, lage]);

  const upptagen = skickar || laserOm;
  const arbetarMed = (vad: Tryckt): boolean => upptagen && tryckt === vad;
  const tryck = async (vad: Tryckt, fraga: Granskafraga): Promise<void> => {
    if (upptagen) return;
    setFel(null);
    setTryckt(vad);
    setSkickar(true);
    const utfall = await svara(fraga);
    if (utfall.lage === 'pagar') return;
    setSkickar(false);
    setFragar(null);
    if (utfall.lage === 'fel') setFel(utfall.fel);
  };

  const vantar = lage === 'vantar';
  const alla = bockar.length === DOCKDELAR.length;
  const [mening, resten] =
    lage === 'godkand' ? [ord.upplast, ord.upplastRad]
    : lage === 'underkand' ? [ord.nekad, ord.nekadRad]
    : rorelser === null ? [ord.ingetProv, utanProv]
    : [ord.bockarna(bockar.length, DOCKDELAR.length), alla ? null : ord.titta];
  // Felet står där man tryckte, för på en telefon är det långt mellan bockarna och knapparna.
  const felet = fel === null ? null : <Felmening>{ord.fel[fel]}</Felmening>;
  const vidBocken = vantar && rorelser !== null && DOCKDELAR.some((del) => del === tryckt);

  const provet = rorelser === null ? stilla : (
    <Rorelseprovet
      key={version}
      docka={docka}
      rorelser={rorelser}
      bordet={bordet}
      under={(del, syns) => (
        <>
          <Bocken
            del={del}
            satt={bockar.includes(del)}
            syns={syns}
            lasning={!vantar}
            upptagen={upptagen}
            sparar={arbetarMed(del)}
            beskrivs={sparasDirekt}
            onBocka={() => void tryck(del, { version, gor: 'bocka', del, filer: rorelser.map(({ fil }) => fil) })}
          />
          {vidBocken && tryckt === del ? felet : null}
        </>
      )}
    />
  );

  return (
    <div data-granskning={lage} className="min-w-0">
      <Storyta yta={<>{over}{provet}</>}>
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex min-w-0 flex-col items-start gap-3">
            <output ref={rad} tabIndex={-1} className="flex min-w-0 flex-col items-start gap-3 font-rubrik text-2xl leading-tight font-medium text-pretty">
              <Lagesmarke lage={lage} />
              <span className="min-w-0">{mening}</span>
            </output>
            {resten === null ? null : <p className="text-md text-pretty text-svag">{resten}</p>}
            {vantar && rorelser !== null ? <p id={sparasDirekt} className="text-base text-svag">{ord.sparasDirekt}</p> : null}
            {vantar || nar === null ? null : <p className="text-base text-svag">{ord.svarade(new Date(nar))}</p>}
            {vantar ? null : (
              <Lankknapp href={studioadress(lage === 'godkand' ? '/3-rorelser' : '/1-input')} className="mt-1">
                {lage === 'godkand' ? ord.tillRorelser : ord.tillInput}
              </Lankknapp>
            )}
          </div>
          {vantar ? (
            <div className="flex min-w-0 flex-col items-start gap-3">
              {rorelser === null || alla ? null : <p className="text-base text-pretty text-svag">{ord.kraver}</p>}
              <div className="flex flex-wrap gap-2">
                {rorelser === null ? null : (
                  <Knapp slag="primar" storlek="stor" disabled={!alla} laddar={arbetarMed('godkann')} onClick={() => void tryck('godkann', { version, gor: 'godkann' })}>
                    {ord.godkann}
                  </Knapp>
                )}
                <Knapp storlek="stor" laddar={arbetarMed('godkann-inte')} onClick={() => (upptagen ? undefined : setFragar(version))}>
                  {ord.inte}
                </Knapp>
              </div>
              <p className="text-sm text-pretty text-svag">{ord.inteRad}</p>
            </div>
          ) : null}
          {vidBocken ? null : felet}
        </div>
        {under}
      </Storyta>

      <Bekrafta
        oppen={vantar && fragar === version}
        rubrik={ord.fraga}
        foljder={ord.foljder}
        knapp={ord.inte}
        slag="fara"
        arbetar={skickar}
        onJa={() => void tryck('godkann-inte', { version, gor: 'godkann-inte' })}
        onAvbryt={() => setFragar(null)}
      />
    </div>
  );
}

/**
 * Bocken under en närbild. Hela raden är en inbyggd kryssruta. Låst är den aria-disabled och inte disabled, så att fokus står kvar när
 * bocken är sparad. `satt` är serverns svar: ett tryck ändrar aldrig rutan själv. Efter ett beslut finns bara raden kvar.
 */
function Bocken({ del, satt, syns, lasning, upptagen, sparar, beskrivs, onBocka }: {
  del: Dockdel;
  satt: boolean;
  syns: boolean;
  lasning: boolean;
  upptagen: boolean;
  sparar: boolean;
  beskrivs: string;
  onBocka(): void;
}) {
  const id = useId();
  if (lasning) {
    return satt ? (
      <p className="flex min-w-0 items-center gap-2 text-md">
        <Klarikon aria-hidden className="size-5 shrink-0 text-godkant" />
        <span className="min-w-0">{ord.bocka[del]}</span>
      </p>
    ) : null;
  }
  const last = satt || !syns || upptagen;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {/* Med htmlFor: Snurran är ett <output>, och utan hade den tagit etiketten från kryssrutan medan bocken sparas. */}
      <label htmlFor={id} className="relative flex min-h-14 min-w-0 items-center gap-3 rounded-lg bg-dampad px-4 py-3">
        <span
          aria-hidden
          className={`grid size-6 shrink-0 place-items-center rounded-sm border-2 [&_svg]:size-4 ${satt ? 'border-accent bg-accent text-pa-accent' : 'border-faltkant'}`}
        >
          {satt ? <Bock strokeWidth={3} /> : sparar ? <Snurra className="size-4" /> : null}
        </span>
        <span className="min-w-0 text-md font-medium text-pretty">{ord.bocka[del]}</span>
        {/* Över hela raden, som bolagen i steg 5: bär ramen, fokus och tryckytan. */}
        <input
          id={id}
          type="checkbox"
          checked={satt}
          aria-disabled={last || undefined}
          aria-busy={sparar || undefined}
          aria-describedby={beskrivs}
          onChange={() => (last ? undefined : onBocka())}
          className={
            'absolute inset-0 size-full cursor-pointer appearance-none rounded-lg border border-faltkant transition-colors duration-150 ' +
            'not-aria-disabled:hover:border-skrift checked:border-accent aria-disabled:cursor-not-allowed'
          }
        />
      </label>
      <p className="min-h-5 text-sm text-svag">{satt ? ord.satt : syns ? null : ord.vantaPaDockan}</p>
    </div>
  );
}
