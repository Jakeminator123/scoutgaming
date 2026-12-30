import { type ReactNode, useId } from 'react';
import { FLUGA, LUGG, SVART } from './dockbild.tsx';

// Samma scen som i webbens förhandsvisning, med färre former. Syskon läser inte varandra. Leveransen som bygger steg 4 byter ut bilden mot scenen.
const KRAM = '#f7f5ee';
const MASSING = '#d9a85a';
const LJUS = '#ffe2a0';
const ARM = '#23262d';
// Rakt där dealern står, och runt och brett mot spelaren.
const SKIVA = 'M66 232H574C640 252 684 300 700 372H-60C-44 300 0 252 66 232Z';

/** Varje form två gånger: till vänster, och spegelvänd till höger. */
const Spegel = ({ children }: { children: ReactNode }) => (
  <>
    {children}
    <g transform="matrix(-1 0 0 1 640 0)">{children}</g>
  </>
);

/** En färdig scen: rummet, bordet och en dealer utan ansiktsdrag. Ingen person och ingen lokal finns på riktigt. */
export function Scenbild({ namn }: { namn: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 640 360" role="img" aria-label={namn}>
      <defs>
        <radialGradient id={`${id}vagg`} cx="50%" cy="30%" r="75%">
          <stop offset="0" stopColor="#2c7a5f" />
          <stop offset="1" stopColor="#0c2a21" />
        </radialGradient>
        <radialGradient id={`${id}sken`}>
          <stop offset="0" stopColor={LJUS} stopOpacity={0.6} />
          <stop offset="1" stopColor={LJUS} stopOpacity={0} />
        </radialGradient>
        <radialGradient id={`${id}filt`} cx="50%" cy="20%" r="70%">
          <stop offset="0" stopColor="#2f9a6c" />
          <stop offset="1" stopColor="#0f4a35" />
        </radialGradient>
      </defs>
      {/* Rummet: paneler och lampor */}
      <rect width={640} height={360} fill={`url(#${id}vagg)`} />
      <Spegel>
        {[24, 124].map((x) => (
          <g key={x}>
            <path d={`M${x} 250V74a42 42 0 0 1 84 0V250Z`} fill="#143f31" />
            <path d={`M${x + 8} 250V76a34 34 0 0 1 68 0V250Z`} fill="none" stroke={MASSING} strokeWidth={2} opacity={0.75} />
          </g>
        ))}
        <path d="M116 0V58M98 78a18 20 0 0 1 36 0Z" fill={MASSING} stroke={MASSING} strokeWidth={2} />
      </Spegel>
      <ellipse cx={320} cy={110} rx={210} ry={150} fill={`url(#${id}sken)`} />
      {/* Dealern: axlar, skjorta, väst, huvud och hår */}
      <path d="M262 150C226 158 210 184 202 236H438C430 184 414 158 378 150Z" fill={ARM} stroke={LJUS} strokeWidth={3} strokeOpacity={0.6} />
      <path d="M296 136C280 146 262 146 252 154L262 250H378L388 154C378 146 360 146 344 136Z" fill={KRAM} />
      <path d="M284 142C270 147 260 148 252 154L262 250H378L388 154C380 148 370 147 356 142L320 206Z" fill={SVART} />
      <path d="M303 112H337V138C334 150 306 150 303 138Z" fill="#14161b" />
      <path d="M320 44C344 44 354 62 353 84 352 108 338 126 320 126S288 108 287 84C286 62 296 44 320 44Z" fill="#33363f" />
      <path d={LUGG} fill={SVART} stroke={LJUS} strokeWidth={2} strokeOpacity={0.6} />
      <path d={FLUGA} className="fill-accent" />
      {/* Bordet med reling, filt och tryck */}
      <path d={SKIVA} fill="none" stroke="#4a2b1a" strokeWidth={20} strokeLinejoin="round" />
      <path d={SKIVA} fill={`url(#${id}filt)`} />
      <path d="M120 262Q320 330 520 262" fill="none" stroke={KRAM} strokeWidth={3} opacity={0.7} />
      <Spegel>
        <ellipse cx={196} cy={334} rx={34} ry={16} fill="none" stroke={KRAM} strokeWidth={2.5} opacity={0.7} />
        {/* Underarmen och handen på bordet */}
        <path d="M202 218C198 240 206 256 224 260L246 262 252 242 234 232Z" fill={ARM} />
        <path d="M245 241 256 244 251 264 240 262Z" fill={KRAM} />
        <path d="M255 245C266 243 278 248 281 255 282 261 276 266 266 266L251 263Z" fill="#565b67" />
      </Spegel>
      {/* Skon och två kort */}
      <path d="M474 226 492 200H548L556 250H474Z" fill={SVART} stroke="#6b7280" strokeWidth={2} />
      <path d="M283 254H317L321 282H279Z" fill={KRAM} />
      <path d="M300 259 309 268 300 277 291 268Z" fill="#c4281f" />
      <path d="M325 254H359L363 282H321Z" fill={SVART} className="stroke-accent" strokeWidth={3} />
    </svg>
  );
}
