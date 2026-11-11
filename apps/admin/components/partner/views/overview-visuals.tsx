// Översiktens levande delar: trendlinjen och förändringen i stat-rutorna, och diagrammet per dag med verktygstips,
// markör och klick på en dag. En axel i taget (rundor eller netto), aldrig två skalor i samma diagram.
// Färgerna är portalens --sg-* (components/portal/portal.css); stilarna ligger i overview-visuals.css.
import { useId, type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts';
import './overview-visuals.css';

/** En liten trendlinje över perioden (dekoration; siffran och förändringen bär innehållet). Tom period: ingen linje. */
export function Sparkline({ values, tone = 'accent' }: { values: number[]; tone?: 'accent' | 'muted' }) {
  const id = useId().replace(/:/g, '');
  if (values.length < 2 || values.every(value => value === 0)) return null;
  const low = Math.min(0, ...values), high = Math.max(...values), span = high - low || 1;
  const points = values.map((value, index) => [(index / (values.length - 1)) * 100, 26 - ((value - low) / span) * 22] as const);
  const line = points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const [lastX, lastY] = points[points.length - 1];
  return <span className="ov-spark" data-tone={tone} aria-hidden="true">
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" focusable="false">
      <defs><linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".28" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
      <polygon points={`0,28 ${line} 100,28`} fill={`url(#spark-${id})`} />
      <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
    <span className="ov-spark-dot" style={{ left: `${lastX}%`, top: `${(lastY / 28) * 100}%` }} />
  </span>;
}

/** Förändringen mot perioden före: pil och tecken i text, inte bara färg. null: ingenting visas. */
export function Delta({ value, versus }: { value: number | null; versus: string }) {
  if (value === null || !Number.isFinite(value)) return null;
  const direction = value > 0 ? 'up' : value < 0 ? 'down' : 'flat';
  const Icon = direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : Minus;
  const text = `${value > 0 ? '+' : value < 0 ? '−' : '±'}${Math.abs(value)} %`;
  return <span className="ov-delta" data-direction={direction} title={versus}><Icon size={13} aria-hidden="true" /><b>{text}</b><span className="ov-delta-versus">{versus}</span></span>;
}

/** Stat-rutans fot: trendlinjen och förändringen. */
export function StatTrend({ children }: { children: ReactNode }) {
  return <span className="ov-trend">{children}</span>;
}

type Day = { day: string; label: string; rounds: number; staked: number; net: number };
type Metric = 'rounds' | 'net';
type TooltipRow = { payload?: Day };

/** Rundor eller netto per dag. Hovring visar dagens alla tal; ett klick väljer dagen (onPick med dagens nyckel). */
export function DayChart({ data, metric, picked, onPick, money, rounds, label, height = 240, words }: {
  data: Day[]; metric: Metric; picked: string | null; onPick: (day: string) => void; money: (value: number) => string; rounds: (value: number) => string;
  label: string; height?: number; words: { rounds: string; staked: string; net: string; long: (day: string) => string; pick: string };
}) {
  const axis = { tickLine: false, axisLine: false, tick: { fill: 'var(--sg-faint)', fontSize: 11 } };
  const negative = metric === 'net' && data.some(day => day.net < 0);
  const tip = ({ active, payload }: { active?: boolean; payload?: readonly TooltipRow[] }) => {
    const day = active ? payload?.[0]?.payload : undefined;
    if (!day) return null;
    return <div className="ov-tip">
      <div className="ov-tip-day">{words.long(day.day)}</div>
      <dl>
        <div data-on={metric === 'rounds' ? 'true' : undefined}><dt>{words.rounds}</dt><dd>{rounds(day.rounds)}</dd></div>
        <div><dt>{words.staked}</dt><dd>{money(day.staked)}</dd></div>
        <div data-on={metric === 'net' ? 'true' : undefined}><dt>{words.net}</dt><dd>{money(day.net)}</dd></div>
      </dl>
      <div className="ov-tip-hint">{words.pick}</div>
    </div>;
  };
  return <div className="ov-chart" style={{ height }} role="group" aria-label={label} data-metric={metric}>
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap={data.length > 14 ? '18%' : '28%'}
        onClick={state => { const row = data[Number(state?.activeTooltipIndex)]; if (row?.day) onPick(row.day); }}>
        <CartesianGrid vertical={false} stroke="var(--sg-line-2)" />
        <XAxis dataKey="label" {...axis} interval="preserveStartEnd" minTickGap={18} />
        <YAxis {...axis} allowDecimals={false} width={metric === 'net' ? 76 : 36} tickFormatter={value => metric === 'net' ? money(Number(value)) : rounds(Number(value))} />
        {negative ? <ReferenceLine y={0} stroke="var(--sg-border)" /> : null}
        <ChartTooltip cursor={{ fill: 'var(--sg-surface-2)', radius: 6 } as object} content={tip} isAnimationActive={false} wrapperStyle={{ outline: 'none', zIndex: 3 }} />
        <Bar dataKey={metric} radius={[4, 4, 0, 0]} isAnimationActive={false} cursor="pointer" activeBar={{ fillOpacity: 1 }}>
          {data.map(day => <Cell key={day.day || day.label} fill={metric === 'net' && day.net < 0 ? 'var(--ov-bar-low)' : 'var(--ov-bar)'}
            fillOpacity={picked && day.day !== picked ? 0.42 : 1} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  </div>;
}
