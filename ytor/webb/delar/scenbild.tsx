import { type ReactNode, useId } from 'react';

export type Bakgrund = 'gron' | 'salong' | 'studio';
export type Bordsfarg = 'gront' | 'blatt' | 'vinrott';
export type Dealernamn = 'Dealer A' | 'Dealer B' | 'Dealer C';
export type Dealerutseende = { har: string; bak?: string; fram: string; vast: string; arm: string; halsduk?: 'fluga' | 'slips' };

// En scen sedd från spelarens plats: rummet, dealern och bordet. Bara former: ingen person och ingen lokal finns på riktigt.
const BREDD = 640;
const HOJD = 360;
const MITT = BREDD / 2;

// ljus är lampornas färg i rummet. Den ger också dealern sin kant, så att figuren hör ihop med rummet.
const RUM = {
  gron: { vagg: '#2c7a5f', botten: '#0c2a21', ljus: '#ffe2a0' },
  salong: { vagg: '#96432b', botten: '#2a0f0b', ljus: '#ffc27a' },
  studio: { vagg: '#2a4aa8', botten: '#0a1230', ljus: '#8fd0ff' },
} as const;

const BORD = {
  gront: { mitt: '#2f9a6c', kant: '#0f4a35', reling: '#4a2b1a', blank: '#9a6b48' },
  blatt: { mitt: '#2f74d0', kant: '#103267', reling: '#23262d', blank: '#7d8796' },
  vinrott: { mitt: '#b8304f', kant: '#560f22', reling: '#2e1a14', blank: '#a0705a' },
} as const;

const KRAM = '#f7f5ee';
const BLACK = '#0a0b0d';
const MASSING = '#d9a85a';

// Dealern känns igen på hår och kläder. Dockan i studions steg 2 har samma som Dealer A. bak är håret bakom huvudet.
export const DEALER: Record<Dealernamn, Dealerutseende> = {
  'Dealer A': {
    har: BLACK,
    fram: 'M282 88C276 54 292 32 322 32 350 32 364 54 358 88 354 74 346 66 334 62 316 68 296 68 288 72 284 76 283 82 282 88Z',
    vast: BLACK,
    arm: '#23262d',
    halsduk: 'fluga',
  },
  'Dealer B': {
    har: '#7a3b1e',
    bak: 'M320 30C282 30 270 62 273 98 275 124 268 142 258 160H382C372 142 365 124 367 98 370 62 358 30 320 30Z',
    fram: 'M281 98C270 54 292 32 320 32S370 54 359 98C356 78 344 66 316 54 300 64 286 78 281 98Z',
    vast: '#6d1a30',
    arm: '#d9d5c8',
  },
  'Dealer C': {
    har: '#b9b4a6',
    bak: 'M302 24a18 17 0 1 0 36 0a18 17 0 1 0-36 0Z',
    fram: 'M283 86C275 52 294 34 320 34S365 52 357 86C352 68 340 57 320 57S288 68 283 86Z',
    vast: '#1d4d63',
    arm: '#16323f',
    halsduk: 'slips',
  },
};

/** Flugan runt punkten 320, 150. */
export const FLUGA = 'M320 149 298 139V161ZM320 149 342 139V161Z';

// Bordet: rakt där dealern står, och runt och brett mot spelaren. Relingen är samma form med bred linje.
const SKIVA = `M66 232H574C640 252 684 300 700 372H-60C-44 300 0 252 66 232Z`;

/** Varje form två gånger: till vänster, och spegelvänd till höger. */
function Spegel({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <g transform={`matrix(-1 0 0 1 ${BREDD} 0)`}>{children}</g>
    </>
  );
}

/** Höga paneler, växter och mässingslampor. */
function GrontRum() {
  return (
    <Spegel>
      {[24, 124].map((x) => (
        <g key={x}>
          <path d={`M${x} 250V74a42 42 0 0 1 84 0V250Z`} fill="#143f31" />
          <path d={`M${x + 8} 250V76a34 34 0 0 1 68 0V250Z`} fill="none" stroke={MASSING} strokeWidth={2} opacity={0.75} />
        </g>
      ))}
      <path d="M116 0V58" stroke={MASSING} strokeWidth={2} />
      <path d="M98 78a18 20 0 0 1 36 0Z" fill={MASSING} />
      <ellipse cx={116} cy={80} rx={13} ry={5} fill="#fff3cf" />
      {/* Växten i hörnet */}
      <g fill="#3fa06f">
        <path d="M40 236C34 190 14 168-14 160 0 196 10 218 40 236Z" />
        <path d="M42 236C44 186 34 150 12 124 6 170 18 212 42 236Z" fill="#2f845a" />
        <path d="M44 236C52 196 72 172 98 166 92 202 72 224 44 236Z" />
      </g>
    </Spegel>
  );
}

/** Draperier, en rund spegel och två bordslampor. */
function Salong() {
  return (
    <>
      <circle cx={MITT} cy={112} r={98} fill="#3c1710" stroke={MASSING} strokeWidth={6} />
      <circle cx={MITT} cy={112} r={86} fill="none" stroke={MASSING} strokeWidth={1.5} opacity={0.6} />
      <Spegel>
        <path d="M0 0H176C172 84 138 138 70 168L62 250H0Z" fill="#7d1d24" />
        <path d="M0 0H40C40 90 30 150 16 250H0ZM74 0H108C100 80 78 130 48 160 66 110 74 60 74 0ZM138 0H160C152 66 126 116 92 146 122 100 136 56 138 0Z" fill="#b1383a" />
        <path d="M0 168Q40 184 72 164L70 178Q38 196 0 182Z" fill={MASSING} />
        <path d="M176 0H190C186 90 148 146 74 172L70 168C138 138 172 84 176 0Z" fill={MASSING} opacity={0.7} />
        {/* Bordslampan */}
        <path d="M108 236V196" stroke={MASSING} strokeWidth={5} />
        <path d="M86 198 97 168H119L130 198Z" fill="#ffd89a" />
      </Spegel>
    </>
  );
}

/** Ljusrör, en stor ring och strålkastare. */
function Studio() {
  return (
    <>
      <circle cx={MITT} cy={118} r={112} fill="#0d1a47" />
      <circle cx={MITT} cy={118} r={112} fill="none" stroke="#5cc3ff" strokeWidth={16} opacity={0.25} />
      <circle cx={MITT} cy={118} r={112} fill="none" stroke="#c4ecff" strokeWidth={5} />
      <Spegel>
        <path d="M0 0H190L150 250H0Z" fill="#0b1436" opacity={0.6} />
        {[22, 66, 110, 154].map((x, nr) => (
          <g key={x}>
            <path d={`M${x} ${34 + nr * 12}V250`} stroke="#7a5cff" strokeWidth={16} opacity={0.35} strokeLinecap="round" />
            <path d={`M${x} ${34 + nr * 12}V250`} stroke={nr % 2 ? '#b7a5ff' : '#8fdcff'} strokeWidth={5} strokeLinecap="round" />
          </g>
        ))}
        <path d="M0 10H200" stroke="#05091c" strokeWidth={8} />
        <path d="M80 10H112L108 34H84Z" fill="#05091c" />
        <ellipse cx={96} cy={34} rx={12} ry={4} fill="#eaf7ff" />
      </Spegel>
    </>
  );
}

const BAKOM = { gron: GrontRum, salong: Salong, studio: Studio };

/** Dealern som siluett: huvud, hår, skjorta och väst. Inga ansiktsdrag. */
function Dealer({ utseende, ljus, toning }: { utseende: Dealerutseende; ljus: string; toning: string }) {
  const { har, bak, fram, vast, arm, halsduk } = utseende;
  return (
    <g>
      {bak ? <path d={bak} fill={har} stroke={ljus} strokeWidth={3} /> : null}
      {/* Axlarna. Underarmarna ligger på bordet och ritas efter det. */}
      <path d="M262 150C226 158 210 184 202 236H438C430 184 414 158 378 150Z" fill={arm} />
      <path d="M262 150C226 158 210 184 202 236M378 150C414 158 430 184 438 236" fill="none" stroke={ljus} strokeWidth={3} strokeLinecap="round" opacity={0.8} />
      {/* Kroppen */}
      <path d="M296 136C280 146 262 146 252 154L262 250H378L388 154C378 146 360 146 344 136Z" fill={KRAM} />
      <path d="M284 142C270 147 260 148 252 154L262 250H378L388 154C380 148 370 147 356 142L320 206Z" fill={vast} />
      <path d="M284 142 320 206 356 142" fill="none" stroke="#3a3f49" strokeWidth={3} />
      <circle cx={320} cy={220} r={3} fill={MASSING} />
      <circle cx={320} cy={234} r={3} fill={MASSING} />
      {/* Halsen, huvudet och håret */}
      <path d="M303 112H337V138C334 150 306 150 303 138Z" fill="#14161b" />
      <path d="M320 44C344 44 354 62 353 84 352 108 338 126 320 126S288 108 287 84C286 62 296 44 320 44Z" fill={toning} />
      <path d={fram} fill={har} />
      <path d="M282 88C276 54 292 32 322 32 350 32 364 54 358 88" fill="none" stroke={ljus} strokeWidth={3} strokeLinecap="round" />
      {halsduk === 'fluga' ? (
        <>
          <path d={FLUGA} className="fill-accent" />
          <circle cx={320} cy={150} r={4.5} fill={BLACK} />
        </>
      ) : null}
      {halsduk === 'slips' ? <path d="M312 144H328L325 154 331 188 320 202 309 188 315 154Z" className="fill-accent" /> : null}
    </g>
  );
}

/** Ett kort som ligger på bordet. Utan `farg` ligger det med baksidan upp. */
function Kort({ x, y, farg }: { x: number; y: number; farg?: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d="M-17-13H17L21 15H-21Z" fill="#000" opacity={0.3} transform="translate(2 4)" />
      {farg ? (
        <>
          <path d="M-17-13H17L21 15H-21Z" fill={KRAM} stroke={KRAM} strokeWidth={3} strokeLinejoin="round" />
          <path d="M0-8 9 1 0 10-9 1Z" fill={farg} />
        </>
      ) : (
        <path d="M-17-13H17L21 15H-21Z" fill={BLACK} className="stroke-accent" strokeWidth={3} strokeLinejoin="round" />
      )}
    </g>
  );
}

function Marker({ x, y, farger }: { x: number; y: number; farger: readonly string[] }) {
  return (
    <>
      <ellipse cx={x + 3} cy={y + 7} rx={21} ry={10} fill="#000" opacity={0.35} />
      {farger.map((farg, nr) => (
        <g key={nr} transform={`translate(${x} ${y - nr * 7})`}>
          <path d="M-19 0v5a19 9 0 0 0 38 0V0Z" fill={farg} />
          <path d="M-19 0v5a19 9 0 0 0 38 0V0Z" fill="#000" opacity={0.35} />
          <ellipse rx={19} ry={9} fill={farg} />
          <ellipse rx={15.5} ry={7} fill="none" stroke={KRAM} strokeWidth={3.5} strokeDasharray="6 6.2" />
        </g>
      ))}
    </>
  );
}

/**
 * En scen som bild: rummet, bordet och en dealer utan ansiktsdrag.
 * Med `namn` läser en skärmläsare upp bilden, utan `namn` är den prydnad.
 */
export function Scenbild({
  bakgrund,
  bord,
  dealer,
  namn,
  className,
}: {
  bakgrund: Bakgrund;
  bord: Bordsfarg;
  dealer: Dealernamn | Dealerutseende;
  namn?: string;
  className?: string;
}) {
  // Två scener på samma sida får inte dela id.
  const id = useId();
  const rum = RUM[bakgrund];
  const utseende = typeof dealer === 'string' ? DEALER[dealer] : dealer;
  const filt = BORD[bord];
  const Rummet = BAKOM[bakgrund];
  return (
    <svg
      viewBox={`0 0 ${BREDD} ${HOJD}`}
      preserveAspectRatio="xMidYMid slice"
      className={className}
      {...(namn ? { role: 'img', 'aria-label': namn } : { 'aria-hidden': true })}
    >
      <defs>
        <radialGradient id={`${id}vagg`} cx="50%" cy="30%" r="75%">
          <stop offset="0" stopColor={rum.vagg} />
          <stop offset="1" stopColor={rum.botten} />
        </radialGradient>
        <radialGradient id={`${id}sken`}>
          <stop offset="0" stopColor={rum.ljus} stopOpacity={0.6} />
          <stop offset="1" stopColor={rum.ljus} stopOpacity={0} />
        </radialGradient>
        <linearGradient id={`${id}skugga`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={BLACK} stopOpacity={0} />
          <stop offset="1" stopColor={BLACK} stopOpacity={0.6} />
        </linearGradient>
        <linearGradient id={`${id}huvud`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4a4e58" />
          <stop offset="1" stopColor="#1b1d23" />
        </linearGradient>
        <radialGradient id={`${id}filt`} cx="50%" cy="20%" r="70%">
          <stop offset="0" stopColor={filt.mitt} />
          <stop offset="1" stopColor={filt.kant} />
        </radialGradient>
      </defs>

      <rect width={BREDD} height={HOJD} fill={`url(#${id}vagg)`} />
      <Rummet />
      <ellipse cx={MITT} cy={110} rx={210} ry={150} fill={`url(#${id}sken)`} />
      <rect y={120} width={BREDD} height={130} fill={`url(#${id}skugga)`} />

      <Dealer utseende={utseende} ljus={rum.ljus} toning={`url(#${id}huvud)`} />

      {/* Bordet med reling, filt och tryck */}
      <path d={SKIVA} fill={`url(#${id}filt)`} stroke={filt.reling} strokeWidth={20} strokeLinejoin="round" />
      <path d="M62 223H578" stroke={filt.blank} strokeWidth={3} strokeLinecap="round" />
      <path d={SKIVA} fill={`url(#${id}filt)`} />
      <g fill="none" stroke={KRAM}>
        <path d="M120 262Q320 330 520 262" strokeWidth={3} opacity={0.7} />
        <path d="M108 272Q320 344 532 272" strokeWidth={1.5} opacity={0.45} />
        <Spegel>
          <ellipse cx={84} cy={306} rx={30} ry={14} strokeWidth={2.5} opacity={0.7} />
          <ellipse cx={196} cy={334} rx={34} ry={16} strokeWidth={2.5} opacity={0.7} />
        </Spegel>
      </g>

      {/* Händerna, markerna i brickan, skon och korten */}
      <Spegel>
        <path d="M206 262Q240 280 282 268L262 252Z" fill="#000" opacity={0.25} />
        <path d="M202 218C198 240 206 256 224 260L246 262 252 242 234 232Z" fill={utseende.arm} />
        <path d="M202 218C198 240 206 256 224 260L246 262" fill="none" stroke={rum.ljus} strokeWidth={2.5} strokeLinecap="round" opacity={0.7} />
        <path d="M245 241 256 244 251 264 240 262Z" fill={KRAM} />
        <path d="M255 245C266 243 278 248 281 255 282 261 276 266 266 266L251 263Z" fill="#565b67" />
      </Spegel>
      <rect x={262} y={226} width={116} height={15} rx={4} fill={BLACK} />
      {['#b3261e', '#d6ff3a', '#f7f5ee', '#1f8a55', '#b3261e'].map((farg, nr) => (
        <rect key={nr} x={267 + nr * 21.6} y={229} width={19} height={9} rx={2.5} fill={farg} />
      ))}
      <path d="M474 248 458 256 480 262 498 250Z" fill={KRAM} />
      <path d="M474 226 492 200H548L556 250H474Z" fill={BLACK} />
      <path d="M474 226 492 200H548L530 226Z" fill="#3a3f49" />
      <path d="M474 226H530L548 200M530 226V250" fill="none" stroke="#6b7280" strokeWidth={2} strokeLinejoin="round" />
      <path d="M502 231 510 239 502 247 494 239Z" className="fill-accent" />
      <Kort x={300} y={267} farg="#c4281f" />
      <Kort x={342} y={267} />
      <Marker x={196} y={328} farger={['#b3261e', '#b3261e', '#24272d']} />
      <Marker x={444} y={328} farger={['#24272d', '#d6ff3a']} />
      <Marker x={84} y={302} farger={['#24272d']} />
    </svg>
  );
}
