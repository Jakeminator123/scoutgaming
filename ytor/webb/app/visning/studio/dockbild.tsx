'use client';

import { Knapp } from '@scout/visning-utseende';
import { PilHoger } from '@scout/visning-utseende/ikoner';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { DEALER, type Dealerutseende, FLUGA } from '../../../delar/scenbild.tsx';
import { studio } from '../../../texter/visning/studio.ts';
import type { Del, Hand, Stopp, Vinkel } from './skapa.ts';

// De tre första ser ut som i scenerna. En ny dealer har samma utseende från kameran till listan.
const NY: Dealerutseende = { har: '#3a2418', fram: DEALER['Dealer B'].fram, vast: '#1f4a3d', arm: '#cfcbbf', halsduk: 'slips' };
const UTSEENDE: Record<string, Dealerutseende> = {
  'dealer-1': DEALER['Dealer A'],
  'dealer-2': DEALER['Dealer B'],
  'dealer-3': DEALER['Dealer C'],
  'dealer-4': { har: '#8a5a2b', fram: DEALER['Dealer C'].fram, vast: '#3b2a55', arm: '#565b67', halsduk: 'fluga' },
};
/** Hur dealern ser ut, överallt i studion. Utan id är det den nya dealern. */
export const utseendet = (id = ''): Dealerutseende => UTSEENDE[id] ?? NY;
export const SLIPS = 'M312 144H328L325 154 331 188 320 202 309 188 315 154Z';

const UTSNITT = { hel: '0 0 640 480', portratt: '80 -45 480 360', ansikte: '120 -25 400 300', ogon: '236 63 168 126', hander: '200 325 240 180' } as const;
const VRID: Record<Vinkel, number> = { fram: 0, hoger: 1, 'langt-hoger': 2, vanster: -1, 'langt-vanster': -2 };
const HANDEN: Record<Hand, number> = { liten: 0.86, mellan: 1, stor: 1.16 };

const HUVUD = 'M246 126C246 68 278 44 320 44S394 68 394 126C394 184 358 230 320 230S246 184 246 126Z';
const NACKE = 'M246 126C246 68 278 44 320 44S394 68 394 126C394 162 386 188 366 200Q320 214 274 200C254 188 246 162 246 126Z';
const SOM_HARET = 'translate(320 40) scale(2.2 1.9) translate(-320 -44)';
const FINGRAR = 'M-17 28-22 57M-6 30-8 67M7 30 8 68M18 28 22 59M16 8Q34 18 36 36';
const LINJE = { fill: 'none', stroke: '#5c5e62', strokeWidth: 4, strokeLinecap: 'round' } as const;

/** Dockan som en grå figur utan likhet med någon. Utsnittet är en närbild, och vinkeln vrider på huvudet. Utan namn är bilden prydnad. */
export function Dockbild({
  dealer,
  utsnitt = 'hel',
  vinkel = 'fram',
  hand = 'mellan',
  blundar = false,
  mork = false,
  namn,
  className,
}: {
  /** Dealerns id. Utan det ritas den nya dealern. */
  dealer?: string;
  utsnitt?: 'hel' | 'portratt' | Del;
  vinkel?: Vinkel | 'bak';
  hand?: Hand;
  blundar?: boolean;
  mork?: boolean;
  namn?: string;
  className?: string;
}) {
  const id = useId();
  const { har, bak, fram, vast, arm, halsduk } = utseendet(dealer);
  const bakifran = vinkel === 'bak';
  const vrid = bakifran ? 0 : VRID[vinkel];
  const snett = Math.abs(vrid);
  const lera = `url(#${id}lera)`;
  // I närbilden ligger händerna närmare varandra, så att båda syns stort.
  const fran = utsnitt === 'hander' ? 58 : 114;
  return (
    <svg
      viewBox={UTSNITT[utsnitt]}
      preserveAspectRatio="xMidYMid slice"
      className={className}
      {...(namn ? { role: 'img', 'aria-label': namn } : { 'aria-hidden': true })}
    >
      <defs>
        <radialGradient id={`${id}rum`} cx="50%" cy="35%" r="70%">
          <stop offset="0" stopColor="#4a515c" />
          <stop offset="1" stopColor="#15181d" />
        </radialGradient>
        <linearGradient id={`${id}lera`} x1="0.2" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#d5d3cb" />
          <stop offset="1" stopColor="#75777a" />
        </linearGradient>
        <clipPath id={`${id}huvud`}>
          <path d={HUVUD} />
        </clipPath>
      </defs>
      <rect x={-100} y={-100} width={840} height={700} fill={`url(#${id}rum)`} />
      {bak ? <path d={bak} fill={har} transform={SOM_HARET} /> : null}
      {/* Överkroppen, halsen och huvudet */}
      <path d="M120 420C124 300 168 262 262 244H378C472 262 516 300 520 420Z" fill={arm} stroke="#6b7280" strokeWidth={2} />
      <path d="M224 252 262 244H378L416 252 402 420H238Z" fill={vast} />
      <path d={bakifran ? 'M270 238Q320 258 370 238L378 252Q320 276 262 252Z' : 'M262 244 320 330 378 244Z'} fill="#f7f5ee" />
      <path d="M284 196H356V240Q320 276 284 240Z" fill="#85878a" />
      {/* Örat på den sida som vrids fram flyttar in över kinden, och det andra göms. */}
      {vrid < 0 ? null : <ellipse cx={246} cy={138} rx={11} ry={19} fill="#a5a5a1" />}
      {vrid > 0 ? null : <ellipse cx={394} cy={138} rx={11} ry={19} fill="#85878a" />}
      {bakifran ? <path d={NACKE} fill={har} /> : <path d={HUVUD} fill={lera} />}
      {bakifran ? null : (
        <g clipPath={`url(#${id}huvud)`}>
          {vrid === 0 ? null : <ellipse cx={320 - Math.sign(vrid) * (74 - snett * 20)} cy={138} rx={snett * 6} ry={19} fill="#8f8f8c" />}
          {/* Ritat vridet åt höger, och spegelvänt åt vänster. Långt åt sidan göms det bortre ögat. */}
          <g transform={`translate(${vrid * 24} 0)${vrid < 0 ? ' translate(640 0) scale(-1 1)' : ''}`}>
            <path d={`M322 124 ${312 + snett * 9} 164Q${320 + snett * 5} 171 330 165M298 194Q320 203 342 194`} {...LINJE} />
            {(snett === 2 ? [290] : [290, 350]).map((x) => (
              <g key={x}>
                {blundar ? (
                  <path d={`M${x - 15} 126Q${x} 135 ${x + 15} 126`} {...LINJE} />
                ) : (
                  <>
                    <path d={`M${x - 17} 127Q${x} 109 ${x + 17} 127 ${x} 141 ${x - 17} 127Z`} fill="#f2f1ed" stroke="#5c5e62" strokeWidth={1.5} />
                    <circle cx={x + snett * 2} cy={125.5} r={7.5} fill="#5d7f78" />
                    <circle cx={x + snett * 2} cy={125.5} r={3.8} fill="#15181d" />
                    <circle cx={x + snett * 2 + 2.6} cy={122.6} r={1.6} fill="#fff" />
                  </>
                )}
                <path d={`M${x - 17} 106Q${x} 98 ${x + 17} 106`} {...LINJE} />
              </g>
            ))}
          </g>
        </g>
      )}
      <path d={fram} fill={har} transform={`translate(${vrid * 5} 0) ${SOM_HARET}`} />
      {halsduk && !bakifran ? (
        <path
          d={halsduk === 'fluga' ? FLUGA : SLIPS}
          className="fill-accent"
          transform="translate(320 272) scale(1.5) translate(-320 -150)"
        />
      ) : null}
      {/* Bordet, och händerna med fingrarna mot spelaren */}
      <path d="M-100 384H740V600H-100Z" className="fill-bordsgron" />
      <path d="M-100 384H740" stroke="#0a0b0d" strokeWidth={4} opacity={0.5} />
      {[1, -1].map((sida) => (
        <g key={sida} transform={`translate(${320 - sida * fran} 394) scale(${sida} 1)`}>
          <path d="M-26-50H24L18-12H-18Z" fill={arm} />
          <path d="M-18-13H18V-3H-18Z" fill="#f7f5ee" />
          <g transform={`scale(${HANDEN[hand]})`} strokeLinecap="round">
            <path d={FINGRAR} fill="none" stroke="#4d5054" strokeWidth={13.5} />
            <path d="M-15-3H15Q27 12 24 32H-24Q-26 12-15-3Z" fill="#a9a9a5" stroke="#4d5054" strokeWidth={1.5} />
            <path d={FINGRAR} fill="none" stroke="#b9b8b2" strokeWidth={11} />
            <path d="M-22.4 57-22.8 60M-8.1 67-8.2 70M8 68 8.1 71M22.4 59 22.9 62M36 35V38" stroke="#e6e4dc" strokeWidth={6} />
          </g>
        </g>
      ))}
      {mork ? <rect x={-100} y={-100} width={840} height={700} fill="#0a0b0d" opacity={0.55} /> : null}
    </svg>
  );
}

// Rubriken som senast visades. Sidan man öppnar tar inte fokus, bara den skärm man går vidare till.
let senast: string | null = null;

/** En skärm i Skapa dealer. Knappen man tryckte på är borta när skärmen byts, så rubriken får fokus och läses upp. */
export function Skarmen({
  rubrik,
  rad,
  nyckel = rubrik,
  onTillbaka,
  atgard,
  children,
}: {
  rubrik: string;
  rad?: string;
  /** Rubriken får fokus när nyckeln byts. */
  nyckel?: string;
  onTillbaka?: () => void;
  atgard?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (senast !== null && senast !== nyckel) ref.current?.focus();
    senast = nyckel;
  }, [nyckel]);
  return (
    <section className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          {onTillbaka ? (
            <Knapp slag="tyst" className="mb-1 -ml-4" ikon={<PilHoger aria-hidden className="rotate-180" />} onClick={onTillbaka}>
              {studio.input.tillbaka}
            </Knapp>
          ) : null}
          <h2 ref={ref} tabIndex={-1} className="scroll-mt-6 text-2xl outline-none">
            {rubrik}
          </h2>
          {rad ? <p className="mt-2 text-md text-pretty text-svag">{rad}</p> : null}
        </div>
        {atgard}
      </header>
      {children}
    </section>
  );
}

/** Den fyllda knappen. Går den inte att trycka på än säger den varför. */
export function Nasta({ stoppad, onTryck, children }: { stoppad: Stopp | null; onTryck: () => void; children: ReactNode }) {
  const [forsokt, forsok] = useState(false);
  // En person utan samtycke är ett val man just har gjort, så där syns skälet direkt.
  const varfor = stoppad && (forsokt || stoppad === 'samtycke') ? studio.input.stopp[stoppad] : null;
  return (
    <div className="min-w-0">
      <Knapp slag="primar" storlek="stor" className="w-full sm:w-auto" onClick={() => (stoppad ? forsok(true) : onTryck())}>
        {children}
      </Knapp>
      <output className="mt-2 block text-base text-varning not-empty:mb-2">{varfor}</output>
    </div>
  );
}
