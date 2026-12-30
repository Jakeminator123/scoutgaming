'use client';

import { knappklass } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { useEffect, useId, useRef, useState } from 'react';
import { FLUGA } from '../../../delar/scenbild.tsx';
import { studio } from '../../../texter/visning/studio.ts';
import { SLIPS, utseendet } from './dockbild.tsx';
import type { Klippkort, Stalle } from './karta.ts';
import { useSkapa } from './minne.tsx';
import { valdDealer } from './skapa.ts';

const { karta: ord } = studio;
const KRAM = '#f7f5ee';
type Punkt = { x: number; y: number };

// Bilden är 320 gånger 200. Plats 1 ligger närmast skon, till höger.
const VILA = { vanster: { x: 134, y: 117 }, hoger: { x: 186, y: 117 } };
const HAND: Record<Stalle, Punkt> = { A1: VILA.hoger, 'A2.3': { x: 246, y: 106 }, A2M: { x: 164, y: 121 }, S1: { x: 66, y: 116 } };
const PLATSER = [1, 2, 3, 4, 5, 6, 7];
const plats = (nr: number): Punkt => ({ x: 160 + (4 - nr) * 39, y: 174 - (4 - nr) ** 2 * 3.6 });

function malet({ plats: vart, kort }: Klippkort): Punkt | null {
  if (vart === 'dealer') return { x: 130 + (kort ?? 1) * 15, y: 136 };
  if (vart === null) return null;
  const { x, y } = plats(vart);
  return { x: x + ((kort ?? 1) - 1) * 4, y: y - ((kort ?? 1) - 1) * 4 };
}

const mjukt = (t: number) => t * t * (3 - 2 * t);
// Avrundat, så att servern och webbläsaren ritar exakt samma bild.
const jamnt = (tal: number) => Math.round(tal * 10) / 10;
const mellan = (a: Punkt, b: Punkt, t: number): Punkt => ({ x: jamnt(a.x + (b.x - a.x) * t), y: jamnt(a.y + (b.y - a.y) * t) });
/** Handen håller i kortets övre kant, så att kortet syns. */
const HOJD = 10;
/** Fram till målet, en kort stund där, och tillbaka. */
const framOchHem = (t: number) => (t < 0.45 ? mjukt(t / 0.45) : t < 0.6 ? 1 : 1 - mjukt((t - 0.6) / 0.4));

/** Var händerna, huvudet och kortet är när så stor del av klippet har gått. */
function hallning(kort: Klippkort, t: number) {
  const mal = malet(kort);
  const fran = HAND[kort.fran];
  // Mot de tre bortersta platserna, och vid insamlingen, är det den andra handen som arbetar.
  const vanster = kort.fran === 'S1' || (typeof kort.plats === 'number' && kort.plats > 4);
  const borjar = vanster && kort.fran === 'A1' ? VILA.vanster : fran;
  const slutar = vanster && kort.till === 'A1' ? VILA.vanster : HAND[kort.till];
  // Den som pekar når inte ända fram.
  const dit = mal && (kort.stadium === 'SPELARENS TUR' ? mellan(borjar, mal, 0.6) : { x: mal.x, y: mal.y - HOJD });
  const hand = dit ? mellan(t < 0.5 ? borjar : slutar, dit, framOchHem(t)) : mellan(borjar, slutar, mjukt(t));
  const varv = jamnt(Math.sin(t * Math.PI * 2));
  const huvud =
    kort.namn === ord.namn.serSigOm ? { x: varv * 9, y: 0 } : kort.namn === ord.namn.nickar ? { x: 0, y: Math.abs(varv) * 6 } : { x: dit ? jamnt(framOchHem(t) * (dit.x - 160) * 0.04) : 0, y: kort.stadium === 'VILA' ? varv * 1.2 : 0 };
  return { mal, borjar, huvud, hander: vanster ? { ...VILA, vanster: hand } : { ...VILA, hoger: hand }, ligger: mal ? (t < 0.5 ? { x: hand.x, y: hand.y + HOJD } : mal) : null };
}

function Arm({ hand, axel, arm }: { hand: Punkt; axel: Punkt; arm: string }) {
  const armbage = { x: (hand.x + axel.x) / 2 + (axel.x > 160 ? 14 : -14), y: (hand.y + axel.y) / 2 + 8 };
  const vinkel = Math.atan2(hand.y - armbage.y, hand.x - armbage.x);
  const bort = (langd: number): Punkt => ({ x: jamnt(hand.x - Math.cos(vinkel) * langd), y: jamnt(hand.y - Math.sin(vinkel) * langd) });
  const [manschett, arm2] = [bort(8), bort(11)];
  return (
    <g strokeLinecap="round" fill="none">
      <path d={`M${axel.x} ${axel.y}Q${armbage.x} ${armbage.y} ${arm2.x} ${arm2.y}`} stroke="#0a0b0d" strokeOpacity={0.3} strokeWidth={19} transform="translate(1 4)" />
      <path d={`M${axel.x} ${axel.y}Q${armbage.x} ${armbage.y} ${arm2.x} ${arm2.y}`} stroke="#6b7280" strokeWidth={18} />
      <path d={`M${axel.x} ${axel.y}Q${armbage.x} ${armbage.y} ${arm2.x} ${arm2.y}`} stroke={arm} strokeWidth={16} />
      <path d={`M${arm2.x} ${arm2.y}L${manschett.x} ${manschett.y}`} stroke={KRAM} strokeWidth={13} strokeLinecap="butt" />
      <ellipse rx={9} ry={6} transform={`translate(${hand.x} ${hand.y}) rotate(${jamnt((vinkel * 180) / Math.PI)})`} fill="#c9c8c2" />
    </g>
  );
}

function Spelkort({ x, y, bak = false, tomt = false }: Punkt & { bak?: boolean; tomt?: boolean }) {
  const form = 'M-8-7H8L10 8H-10Z';
  return (
    <g transform={`translate(${x} ${y})`}>
      {tomt ? (
        <path d={form} className="fill-accent/15 stroke-accent" strokeWidth={1.5} strokeDasharray="3 2.5" strokeLinejoin="round" />
      ) : (
        <>
          <path d={form} fill="#0a0b0d" opacity={0.35} transform="translate(1 2)" />
          <path d={form} fill={bak ? '#0a0b0d' : KRAM} stroke={bak ? KRAM : '#8a8d92'} strokeWidth={1} strokeLinejoin="round" />
          {bak ? null : <path d="M0-4 4 .5 0 5-4 .5Z" fill="#c4281f" />}
        </>
      )}
    </g>
  );
}

/** Dealern vid bordet när så stor del av klippet har gått. Ett tomt kort visar bara vart det ska. Bilden är prydnad: namnet står alltid bredvid. */
export function Klippruta({ kort, t = 0.5, tomt = false, className }: { kort: Klippkort; t?: number; tomt?: boolean; className?: string }) {
  const id = useId();
  const [skapa] = useSkapa();
  const { har, fram, vast, arm, halsduk } = utseendet(valdDealer(skapa).id);
  const { mal, borjar, huvud, hander, ligger } = hallning(kort, tomt ? 0 : t);
  const ger = kort.stadium === 'GIV';
  return (
    <svg viewBox="0 0 320 200" aria-hidden className={klassnamn('block h-auto w-full', className)}>
      <defs>
        <radialGradient id={`${id}rum`} cx="50%" cy="30%" r="80%">
          <stop offset="0" stopColor="#4a505a" />
          <stop offset="1" stopColor="#15181d" />
        </radialGradient>
        <radialGradient id={`${id}filt`} cx="50%" cy="10%" r="90%">
          <stop offset="0" stopColor="#2f9a6c" />
          <stop offset="1" stopColor="#0f4a35" />
        </radialGradient>
        <linearGradient id={`${id}huvud`} x1="0.2" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#d5d3cb" />
          <stop offset="1" stopColor="#75777a" />
        </linearGradient>
      </defs>
      <rect width={320} height={200} fill={`url(#${id}rum)`} />
      {/* Dealern. Kroppen har samma form som i scenbilden, i halva storleken. */}
      <g transform="scale(0.5) translate(0 -8)">
        <path d="M262 150C226 158 210 184 202 246H438C430 184 414 158 378 150Z" fill={arm} stroke="#6b7280" strokeWidth={2} />
        <path d="M296 136C280 146 262 146 252 154L262 250H378L388 154C378 146 360 146 344 136Z" fill={KRAM} />
        <path d="M284 142C270 147 260 148 252 154L262 250H378L388 154C380 148 370 147 356 142L320 206Z" fill={vast} />
        {halsduk ? <path d={halsduk === 'fluga' ? FLUGA : SLIPS} className="fill-accent" /> : null}
        <g transform={`translate(${huvud.x} ${huvud.y})`}>
          <path d="M303 112H337V138C334 150 306 150 303 138Z" fill="#75777a" />
          <path d="M320 44C344 44 354 62 353 84 352 108 338 126 320 126S288 108 287 84C286 62 296 44 320 44Z" fill={`url(#${id}huvud)`} />
          <path d={fram} fill={har} />
        </g>
      </g>
      <path d="M36 108H284C318 118 340 146 346 206H-26C-20 146 2 118 36 108Z" fill={`url(#${id}filt)`} stroke="#4a2b1a" strokeWidth={6} />
      {PLATSER.map((nr) => (
        <ellipse key={nr} cx={plats(nr).x} cy={plats(nr).y} rx={17} ry={9} fill="none" stroke={KRAM} strokeWidth={1.2} opacity={0.5} />
      ))}
      {/* Skon till höger och de spelade korten till vänster */}
      <path d="M240 112 250 97H280L284 122H240Z" fill="#0a0b0d" />
      <path d="M240 112 250 97H280L270 112Z" fill="#3a3f49" />
      <Spelkort x={52} y={120} bak />
      <Spelkort x={54} y={117} bak />

      {tomt && mal ? <path d={`M${borjar.x} ${borjar.y}L${mal.x} ${mal.y}`} className="stroke-accent" strokeWidth={1.5} strokeDasharray="4 4" /> : null}
      {ger || kort.stadium === 'DEALERNS TUR'
        ? Array.from({ length: (kort.kort ?? 1) - 1 }, (_, nr) => malet({ ...kort, kort: nr + 1 })).map((punkt, nr) => (punkt ? <Spelkort key={nr} {...punkt} /> : null))
        : null}
      {kort.stadium === 'DEALERNS TUR' && mal ? <Spelkort {...mal} bak={t < 0.5 && !tomt} /> : null}
      {ger && mal && tomt ? <Spelkort {...mal} tomt /> : null}
      {ger && ligger && !tomt ? <Spelkort {...ligger} bak={kort.plats === 'dealer' && kort.kort === 2} /> : null}
      {kort.stadium === 'AVSLUT' && ligger && !tomt
        ? [0, 1, 2].map((nr) => <ellipse key={nr} cx={ligger.x} cy={ligger.y - nr * 3} rx={9} ry={4.5} fill={nr % 2 ? KRAM : '#b3261e'} stroke="#0a0b0d" strokeWidth={0.8} />)
        : null}
      {!ger && tomt && mal ? <ellipse cx={mal.x} cy={mal.y} rx={17} ry={9} className="fill-accent/15 stroke-accent" strokeWidth={1.5} strokeDasharray="3 2.5" /> : null}

      <Arm hand={hander.vanster} axel={{ x: 109, y: 88 }} arm={arm} />
      <Arm hand={hander.hoger} axel={{ x: 211, y: 88 }} arm={arm} />
    </svg>
  );
}

/** Klippet i stort, med Spela. Den som valt mindre rörelse får slutbilden i stället för rörelsen. */
export function Klippbild({ kort, sekunder, tomt = false, stilla }: { kort: Klippkort; sekunder?: number; tomt?: boolean; stilla?: number }) {
  const [t, bytT] = useState<number | null>(null);
  const ram = useRef(0);
  useEffect(() => () => cancelAnimationFrame(ram.current), []);
  const stoppa = () => {
    cancelAnimationFrame(ram.current);
    bytT(null);
  };
  const spela = () => {
    const lugnt = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    const steg = (nu: number) => {
      const andel = (nu - start) / ((sekunder ?? 2) * 1000);
      if (andel >= 1) return bytT(null);
      bytT(lugnt ? 1 : Math.max(0, andel));
      ram.current = requestAnimationFrame(steg);
    };
    ram.current = requestAnimationFrame(steg);
  };
  const spelar = t !== null;
  return (
    <div className="relative overflow-hidden rounded-lg border border-linje">
      <Klippruta kort={kort} t={t ?? stilla} tomt={tomt} />
      {tomt || sekunder === undefined ? null : (
        <>
          <button
            type="button"
            onClick={spelar ? stoppa : spela}
            className={knappklass({ className: 'absolute bottom-2.5 left-2.5 rounded-full bg-bakgrund/85 not-disabled:hover:bg-bakgrund' })}
          >
            <svg aria-hidden viewBox="0 0 16 16" fill="currentColor">
              <path d={spelar ? 'M3 3H13V13H3Z' : 'M4 2 14 8 4 14Z'} />
            </svg>
            {spelar ? ord.knappar.stoppa : ord.knappar.spela}
          </button>
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 origin-left bg-accent" style={{ transform: `scaleX(${t ?? 0})` }} />
        </>
      )}
    </div>
  );
}
