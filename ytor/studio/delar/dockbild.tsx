import { useId } from 'react';

// En hand sedd uppifrån, på bordet. Den andra är spegelvänd.
const HAND = 'M-26 20C-34 2-30-10-22-14L-20-40Q-15-46-10-40L-8-18-6-48Q0-54 6-48L6-18 10-44Q16-50 21-43L20-12 26-28Q33-32 36-25L30 6Q26 26 8 30-14 32-26 20Z';
// Hår, kläder och fluga som på dealern i webbens scenbild. Syskon läser inte varandra, så formen står här också.
export const LUGG = 'M282 88C276 54 292 32 322 32 350 32 364 54 358 88 354 74 346 66 334 62 316 68 296 68 288 72 284 76 283 82 282 88Z';
export const FLUGA = 'M320 149 298 139V161ZM320 149 342 139V161Z';
export const SVART = '#0a0b0d';
const ARM = '#23262d';
const RING = { className: 'fill-none stroke-accent', strokeWidth: 3, strokeDasharray: '6 7' };

/** Dockan som en grå figur utan likhet med någon. Ringarna visar det som kontrolleras: ansikte, ögon och händer. */
export function Dockbild({ namn }: { namn: string }) {
  const id = useId();
  const lera = `url(#${id}lera)`;
  return (
    <svg viewBox="0 0 640 480" role="img" aria-label={namn}>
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
      <path d="M120 420C124 300 168 262 262 244H378C472 262 516 300 520 420Z" fill={ARM} stroke="#6b7280" strokeWidth={2} />
      <path d="M224 252 262 244H378L416 252 402 420H238Z" fill={SVART} />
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
      <path d={LUGG} fill={SVART} transform="translate(320 40) scale(2.2 1.9) translate(-320 -44)" />
      <path d={FLUGA} className="fill-accent" transform="translate(320 272) scale(1.5) translate(-320 -150)" />
      {/* Bordet och händerna */}
      <path d="M0 384H640V480H0Z" className="fill-bordsgron" />
      <path d="M0 384H640" stroke={SVART} strokeWidth={4} opacity={0.5} />
      <path d={HAND} transform="translate(206 412) rotate(18)" fill={lera} />
      <path d={HAND} transform="translate(434 412) scale(-1 1) rotate(18)" fill={lera} />

      <ellipse cx={320} cy={137} rx={96} ry={112} {...RING} />
      <rect x={258} y={92} width={124} height={54} rx={27} {...RING} />
      <ellipse cx={206} cy={406} rx={62} ry={56} {...RING} />
      <ellipse cx={434} cy={406} rx={62} ry={56} {...RING} />
    </svg>
  );
}
