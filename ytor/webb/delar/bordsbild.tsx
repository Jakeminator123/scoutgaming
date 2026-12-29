import { useId } from 'react';

// Ett blackjackbord sett från spelarnas sida. Bara en bild: inget går att klicka på, och ingen person eller lokal är med.
const BREDD = 1200;
const HOJD = 700;
const MITT = BREDD / 2;
// Bordets raka kant, där dealern står. Allt på filten räknas därifrån.
const KANT = 74;
const FILT = { rx: 556, ry: 560 };
const KORT = { bredd: 66, hojd: 92 };

const FARG = {
  filtMitt: '#1f6a50',
  tryck: '#f0eee6',
  reling: '#2b1a10',
  relingLjus: '#6b4630',
  kort: '#f7f5ee',
  rod: '#b3261e',
  svart: '#16181c',
};
const MARK = {
  rod: { yta: '#b3261e', sida: '#7d1812', kant: '#fbe3df' },
  gron: { yta: '#1f8a55', sida: '#125335', kant: '#e6f4ea' },
  svart: { yta: '#24272d', sida: '#0a0b0d', kant: '#f2f1ed' },
  lime: { yta: '#d6ff3a', sida: '#8fae1d', kant: '#0a0b0d' },
};

// Färgerna ritas som former. Som tecken blir de emojier i vissa telefoner.
const FORM = {
  hjarter: 'M0 10C-4 5-10 1-10-4-10-8-7-10-5-10-2-10 0-8 0-6 0-8 2-10 5-10 7-10 10-8 10-4 10 1 4 5 0 10Z',
  ruter: 'M0-11 8 0 0 11-8 0Z',
  spader: 'M0-11C4-6 10-2 10 3 10 6 8 8 5 8 3 8 2 7 1 6L3 11H-3L-1 6C-2 7-3 8-5 8-8 8-10 6-10 3-10-2-4-6 0-11Z',
  klover:
    'M0-11A4.6 4.6 0 0 1 4-4 4.7 4.7 0 1 1 1 4L3 11H-3L-1 4A4.7 4.7 0 1 1-4-4 4.6 4.6 0 0 1 0-11Z',
};

type Kort = { valor: string; farg: keyof typeof FORM };
type Plats = { kort?: Kort[]; marker?: (keyof typeof MARK)[] };

// Plats 1 är längst till höger, som vid ett riktigt bord.
const PLATSER: Plats[] = [
  { marker: ['rod', 'rod'] },
  { kort: [{ valor: 'A', farg: 'spader' }, { valor: 'K', farg: 'hjarter' }], marker: ['svart', 'gron', 'lime'] },
  {},
  { kort: [{ valor: '10', farg: 'ruter' }, { valor: '8', farg: 'klover' }], marker: ['gron', 'gron', 'rod'] },
  {},
  { kort: [{ valor: '9', farg: 'hjarter' }, { valor: '2', farg: 'spader' }], marker: ['svart', 'lime'] },
  { marker: ['gron'] },
];

/** En punkt på filten. 0 grader är åt höger och 90 rakt ned mot spelaren. */
function punkt(rx: number, ry: number, grader: number) {
  const vinkel = (grader * Math.PI) / 180;
  return { x: Math.round(MITT + rx * Math.cos(vinkel)), y: Math.round(KANT + ry * Math.sin(vinkel)) };
}

const halvcirkel = (rx: number, ry: number) => `M${MITT - rx} ${KANT}A${rx} ${ry} 0 0 0 ${MITT + rx} ${KANT}`;

/** Utan `kort` ligger det med baksidan upp. Ett kort som är `tackt` av nästa har bara tecknen i hörnet. */
function Kortbild({ x, y, vrid = 0, kort, tackt = false }: { x: number; y: number; vrid?: number; kort?: Kort; tackt?: boolean }) {
  const { bredd, hojd } = KORT;
  const farg = kort && (kort.farg === 'hjarter' || kort.farg === 'ruter') ? FARG.rod : FARG.svart;
  return (
    <g transform={`translate(${x} ${y}) rotate(${vrid})`}>
      <rect x={-bredd / 2 + 3} y={-hojd / 2 + 5} width={bredd} height={hojd} rx={8} fill="#000" opacity={0.35} />
      {kort ? (
        <>
          <rect x={-bredd / 2} y={-hojd / 2} width={bredd} height={hojd} rx={8} fill={FARG.kort} />
          <text x={-bredd / 2 + 7} y={-hojd / 2 + 26} fontSize={26} fontWeight={700} letterSpacing={-2} fill={farg} className="font-rubrik">
            {kort.valor}
          </text>
          <path d={FORM[kort.farg]} transform={`translate(${-bredd / 2 + 16} ${-hojd / 2 + 41}) scale(.75)`} fill={farg} />
          {!tackt && <path d={FORM[kort.farg]} transform="translate(10 20) scale(1.7)" fill={farg} />}
        </>
      ) : (
        <>
          <rect x={-bredd / 2} y={-hojd / 2} width={bredd} height={hojd} rx={8} className="fill-bakgrund stroke-accent" strokeWidth={2} />
          <rect x={-bredd / 2 + 7} y={-hojd / 2 + 7} width={bredd - 14} height={hojd - 14} rx={4} fill="none" className="stroke-accent" opacity={0.4} />
          <path d={FORM.spader} transform="scale(1.5)" className="fill-accent" />
        </>
      )}
    </g>
  );
}

function Markstapel({ x, y, marker }: { x: number; y: number; marker: (keyof typeof MARK)[] }) {
  return (
    <>
      <ellipse cx={x + 3} cy={y + 9} rx={32} ry={18} fill="#000" opacity={0.35} />
      {marker.map((slag, nr) => {
        const { yta, sida, kant } = MARK[slag];
        const topp = y - nr * 9;
        return (
          <g key={`${slag}${nr}`}>
            <path d={`M${x - 29} ${topp}v8a29 16 0 0 0 58 0v-8Z`} fill={sida} />
            <ellipse cx={x} cy={topp} rx={29} ry={16} fill={yta} />
            <ellipse cx={x} cy={topp} rx={25.5} ry={13.5} fill="none" stroke={kant} strokeWidth={5} strokeDasharray="9 11.6" />
            <ellipse cx={x} cy={topp} rx={16} ry={8.5} fill="none" stroke={kant} strokeWidth={1.2} opacity={0.7} />
          </g>
        );
      })}
    </>
  );
}

/**
 * Spelbordet som bild. `tryck` är texten på filten.
 * Med `namn` läser en skärmläsare upp bilden, utan `namn` är den prydnad.
 */
export function Bordsbild({ tryck, namn, className }: { tryck: string; namn?: string; className?: string }) {
  // Två bord på samma sida får inte dela id.
  const id = useId();
  const filt = `M${MITT - FILT.rx} ${KANT}H${MITT + FILT.rx}A${FILT.rx} ${FILT.ry} 0 0 1 ${MITT - FILT.rx} ${KANT}Z`;
  return (
    <svg
      viewBox={`0 0 ${BREDD} ${HOJD}`}
      className={className}
      {...(namn ? { role: 'img', 'aria-label': namn } : { 'aria-hidden': true })}
    >
      <defs>
        <radialGradient id={`${id}filt`} cx="50%" cy="12%" r="88%">
          <stop offset="0" stopColor={FARG.filtMitt} />
          <stop offset="1" className="[stop-color:var(--color-bordsgron)]" />
        </radialGradient>
        <radialGradient id={`${id}ljus`} cx="50%" cy="28%" r="52%">
          <stop offset="0" stopColor="#fff6dc" stopOpacity={0.2} />
          <stop offset="1" stopColor="#fff6dc" stopOpacity={0} />
        </radialGradient>
        <path id={`${id}bage`} d={`M${MITT - 375} ${KANT + 131}q375 120 750 0`} />
      </defs>

      {/* Filten och relingen */}
      <path d={filt} fill={`url(#${id}filt)`} />
      <path d={filt} fill={`url(#${id}ljus)`} />
      <path d={halvcirkel(FILT.rx, FILT.ry)} fill="none" stroke={FARG.reling} strokeWidth={48} strokeLinecap="round" />
      <path d={halvcirkel(FILT.rx + 8, FILT.ry + 8)} fill="none" stroke={FARG.relingLjus} strokeWidth={5} opacity={0.6} strokeLinecap="round" />
      <path d={halvcirkel(FILT.rx - 25, FILT.ry - 25)} fill="none" className="stroke-accent" strokeWidth={2} opacity={0.55} />
      <path d={`M${MITT - FILT.rx} ${KANT}H${MITT + FILT.rx}`} stroke={FARG.reling} strokeWidth={16} strokeLinecap="round" />

      {/* Dealerns marker i brickan */}
      <rect x={MITT - 170} y={KANT - 34} width={340} height={52} rx={10} fill="#0a0b0d" stroke={FARG.relingLjus} strokeWidth={2} />
      {(['svart', 'gron', 'rod', 'lime', 'rod', 'gron', 'svart'] as const).map((slag, nr) => (
        <g key={nr}>
          <rect x={MITT - 158 + nr * 46} y={KANT - 26} width={38} height={36} rx={6} fill={MARK[slag].yta} />
          <path d={`M${MITT - 158 + nr * 46} ${KANT - 17}h38m-38 9h38m-38 9h38`} stroke={MARK[slag].kant} strokeWidth={1.5} opacity={0.6} />
        </g>
      ))}

      {/* Trycket på filten */}
      <text fontSize={42} fontWeight={700} letterSpacing={2} fill={FARG.tryck} opacity={0.8} className="font-rubrik">
        <textPath href={`#${id}bage`} startOffset="50%" textAnchor="middle">
          {tryck}
        </textPath>
      </text>

      {/* Dealerns kort: ett öppet och ett dolt */}
      <Kortbild x={MITT - 38} y={KANT + 88} kort={{ valor: '6', farg: 'ruter' }} />
      <Kortbild x={MITT + 38} y={KANT + 88} vrid={3} />

      {/* De sju platserna */}
      {PLATSER.map(({ kort = [], marker = [] }, nr) => {
        const grader = 18 + nr * 24;
        const ring = punkt(462, 462, grader);
        const hand = punkt(356, 366, grader);
        return (
          <g key={nr}>
            <ellipse cx={ring.x} cy={ring.y} rx={48} ry={28} fill="#000" fillOpacity={0.14} stroke={FARG.tryck} strokeOpacity={0.55} strokeWidth={2} />
            {marker.length > 0 && <Markstapel x={ring.x} y={ring.y} marker={marker} />}
            {kort.map((ett, i) => (
              <Kortbild key={ett.valor} x={hand.x - 17 + i * 34} y={hand.y + 6 - i * 14} vrid={(grader - 90) * -0.3} kort={ett} tackt={i < kort.length - 1} />
            ))}
          </g>
        );
      })}
    </svg>
  );
}
