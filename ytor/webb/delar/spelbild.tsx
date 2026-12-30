import { useId } from 'react';
import { bildton } from './bildton.ts';

const BREDD = 640;
const HOJD = 360;
const MITT = BREDD / 2;

// Bordet sett från spelarens stol: rakt där dealern står och runt mot spelaren.
const FILT = 'M52 196H588C646 214 684 268 696 372H-56C-44 268-6 214 52 196Z';

const RELING = '#2b1a10';
const RELINGLJUS = '#6b4630';
const KRAM = '#f7f5ee';
const MARKER = ['#b3261e', '#24272d', '#1f8a55'];

function Kort({ x, y, vrid, dolt = false }: { x: number; y: number; vrid: number; dolt?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${vrid}) skewX(-4)`}>
      <rect x={-17} y={-22} width={38} height={50} rx={5} fill="#000" opacity={0.35} />
      <rect x={-19} y={-25} width={38} height={50} rx={5} fill={dolt ? 'var(--color-bakgrund)' : KRAM} stroke={dolt ? 'var(--color-accent)' : 'none'} strokeWidth={1.5} />
      <path d="M0-12 9 0 0 12-9 0Z" fill={dolt ? 'var(--color-accent)' : MARKER[0]} />
    </g>
  );
}

function Stapel({ x, y, antal }: { x: number; y: number; antal: number }) {
  return (
    <g>
      <ellipse cx={x + 3} cy={y + 8} rx={22} ry={11} fill="#000" opacity={0.35} />
      {Array.from({ length: antal }, (_, nr) => (
        <g key={nr}>
          <path d={`M${x - 20} ${y - nr * 7}v6a20 10 0 0 0 40 0v-6Z`} fill={MARKER[nr % MARKER.length]} />
          <ellipse cx={x} cy={y - nr * 7} rx={20} ry={10} fill={MARKER[nr % MARKER.length]} />
          <ellipse cx={x} cy={y - nr * 7} rx={16.5} ry={7.8} fill="none" stroke={KRAM} strokeWidth={3} strokeDasharray="6 7" opacity={0.85} />
        </g>
      ))}
    </g>
  );
}

/** Ett tomt spelbord i sitt rum. Samma ton ger alltid samma ljus. Prydnad: namnet står bredvid, och ingen person är med. */
export function Spelbild({ ton }: { ton: string }) {
  const id = useId();
  const grad = bildton(ton);
  const rum = (ljus: number, farg: number) => `oklch(${ljus} ${farg} ${grad})`;
  return (
    <svg viewBox={`0 0 ${BREDD} ${HOJD}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <radialGradient id={`${id}rum`} cx="50%" cy="34%" r="76%">
          <stop offset="0" stopColor={rum(0.52, 0.13)} />
          <stop offset="0.55" stopColor={rum(0.28, 0.08)} />
          <stop offset="1" stopColor={rum(0.13, 0.03)} />
        </radialGradient>
        <radialGradient id={`${id}filt`} cx="50%" cy="8%" r="88%">
          <stop offset="0" stopColor="#1f6a50" />
          <stop offset="1" stopColor="var(--color-bordsgron)" />
        </radialGradient>
        <linearGradient id={`${id}ljus`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff6dc" stopOpacity={0.34} />
          <stop offset="1" stopColor="#fff6dc" stopOpacity={0} />
        </linearGradient>
      </defs>

      {/* Rummet: paneler och en lampa */}
      <rect width={BREDD} height={HOJD} fill={`url(#${id}rum)`} />
      {[28, 128, 428, 528].map((x) => (
        <path key={x} d={`M${x} 200V70a42 42 0 0 1 84 0V200`} fill="#000" fillOpacity={0.16} stroke={rum(0.72, 0.12)} strokeOpacity={0.45} strokeWidth={2} />
      ))}
      <path d={`M${MITT - 46} 104H${MITT + 46}L${MITT + 230} ${HOJD}H${MITT - 230}Z`} fill={`url(#${id}ljus)`} />
      <path d={`M${MITT} 0V76`} stroke={RELINGLJUS} strokeWidth={3} />
      <path d={`M${MITT - 46} 104C${MITT - 42} 84 ${MITT - 22} 76 ${MITT} 76S${MITT + 42} 84 ${MITT + 46} 104Z`} fill="var(--color-bakgrund)" stroke={RELINGLJUS} strokeWidth={2} />
      <ellipse cx={MITT} cy={104} rx={46} ry={5} fill="#fff6dc" />

      {/* Bordet */}
      <path d={FILT} fill={`url(#${id}filt)`} stroke={RELING} strokeWidth={22} strokeLinejoin="round" />
      <path d="M50 186H590" stroke={RELINGLJUS} strokeWidth={3} opacity={0.8} strokeLinecap="round" />
      <path d="M118 236Q320 296 522 236" fill="none" stroke="var(--color-accent)" strokeWidth={2} opacity={0.55} />
      {[104, 212, 320, 428, 536].map((x) => (
        <ellipse key={x} cx={x} cy={318 - Math.abs(x - MITT) * 0.09} rx={30} ry={14} fill="#000" fillOpacity={0.14} stroke={KRAM} strokeOpacity={0.55} strokeWidth={2} />
      ))}
      <Kort x={MITT - 23} y={222} vrid={-2} />
      <Kort x={MITT + 23} y={222} vrid={3} dolt />
      <Stapel x={212} y={306} antal={3} />
      <Stapel x={428} y={306} antal={2} />
    </svg>
  );
}
