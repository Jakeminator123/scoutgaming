import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { useId } from 'react';
import { DEALER, FLUGA } from '../../../delar/scenbild.tsx';
import { DIN_DEALER } from '../scen.ts';

export type Del = 'ansikte' | 'ogon' | 'hander';

// En hand sedd uppifrån, på bordet. Den andra är spegelvänd.
const HAND = 'M-26 20C-34 2-30-10-22-14L-20-40Q-15-46-10-40L-8-18-6-48Q0-54 6-48L6-18 10-44Q16-50 21-43L20-12 26-28Q33-32 36-25L30 6Q26 26 8 30-14 32-26 20Z';

const { har, fram, vast, arm } = DEALER[DIN_DEALER];

/** Dockan som en grå figur utan likhet med någon, med samma hår och kläder som dealern i steg 4. Det som är godkänt får en ring i lime. */
export function Dockbild({ klart, namn, className }: { klart: Record<Del, boolean>; namn: string; className?: string }) {
  const id = useId();
  const ring = (del: Del) => klassnamn('fill-none transition-[stroke] duration-200', klart[del] ? 'stroke-accent' : 'stroke-faltkant');
  // Streckad tills den är godkänd, så att läget inte bara är en färg.
  const streck = (del: Del) => ({ strokeWidth: klart[del] ? 4 : 2, strokeDasharray: klart[del] ? undefined : '6 7' });
  const lera = `url(#${id}lera)`;
  return (
    <svg viewBox="0 0 640 480" role="img" aria-label={namn} className={className}>
      <defs>
        <radialGradient id={`${id}rum`} cx="50%" cy="35%" r="75%">
          <stop offset="0" stopColor="#3a3f47" />
          <stop offset="1" stopColor="#15181d" />
        </radialGradient>
        <linearGradient id={`${id}lera`} x1="0.2" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#d5d3cb" />
          <stop offset="1" stopColor="#75777a" />
        </linearGradient>
      </defs>
      <rect width={640} height={480} fill={`url(#${id}rum)`} />
      {/* Överkroppen, halsen och huvudet */}
      <path d="M120 420C124 300 168 262 262 244H378C472 262 516 300 520 420Z" fill={arm} stroke="#6b7280" strokeWidth={2} />
      <path d="M224 252 262 244H378L416 252 402 420H238Z" fill={vast} />
      <path d="M262 244 320 330 378 244Z" fill="#f7f5ee" />
      <path d="M284 196H356V240Q320 276 284 240Z" fill="#85878a" />
      <path d="M246 126C246 68 278 44 320 44S394 68 394 126C394 184 358 230 320 230S246 184 246 126Z" fill={lera} />
      <path d="M322 124 312 164Q320 171 330 165M298 194Q320 203 342 194" fill="none" stroke="#5c5e62" strokeWidth={4} strokeLinecap="round" />
      {[290, 350].map((x) => (
        <g key={x}>
          <ellipse cx={x} cy={126} rx={15} ry={9} fill="#f2f1ed" />
          <circle cx={x} cy={126} r={6.5} fill="#24272d" />
          <path d={`M${x - 17} 106Q${x} 98 ${x + 17} 106`} fill="none" stroke="#5c5e62" strokeWidth={4} strokeLinecap="round" />
        </g>
      ))}
      <path d={fram} fill={har} transform="translate(320 40) scale(2.2 1.9) translate(-320 -44)" />
      <path d={FLUGA} className="fill-accent" transform="translate(320 272) scale(1.5) translate(-320 -150)" />
      {/* Bordet och händerna */}
      <path d="M0 384H640V480H0Z" className="fill-bordsgron" />
      <path d="M0 384H640" stroke="#0a0b0d" strokeWidth={4} opacity={0.5} />
      <path d={HAND} transform="translate(206 412) rotate(18)" fill={lera} />
      <path d={HAND} transform="translate(434 412) scale(-1 1) rotate(18)" fill={lera} />

      <ellipse cx={320} cy={137} rx={96} ry={112} className={ring('ansikte')} {...streck('ansikte')} />
      <rect x={258} y={92} width={124} height={54} rx={27} className={ring('ogon')} {...streck('ogon')} />
      {[206, 434].map((x) => (
        <ellipse key={x} cx={x} cy={406} rx={62} ry={56} className={ring('hander')} {...streck('hander')} />
      ))}
    </svg>
  );
}
