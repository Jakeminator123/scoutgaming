'use client';
// Tidslinjen: klippkartans sekvens (ett block per fack), linjal, händelser och spelhuvud.
// Live loopar dealern i idle.ready/; Fast tid visar exakt bildruta, med samma klocka som exporten.
// Varje block visar variantens suffix (bas, -i, -v, -iv) och poskedjan VILA/REDO. Ett klick väljer
// blocket som genereringens fack. Där kedjan bryts får blocket en markering med text, inte bara färg.
// En fackvariant (klippkartans role: variant, t.ex. ett vilobeteende) får chippet "variant".
import type { Timeline as TimelineData, TimelineItem } from '../timeline.mjs';
import type { ScheduledEvent } from '../clock.mjs';
import { eventById } from '../events.mjs';
import { Segmented } from './fields';

type Props = {
  timeline: TimelineData; schedule: ScheduledEvent[]; labels?: Record<string, string>; mode: 'live' | 'fixed'; onMode: (mode: 'live' | 'fixed') => void;
  timeMs: number; onTime: (ms: number) => void; playing: boolean; onPlaying: (playing: boolean) => void; hasDealer: boolean;
  /** Valt block (index i tidslinjen), genereringens fack. */
  selected?: number | null; onSelect?: (index: number | null) => void;
};
export const formatTime = (ms: number) => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')},${String(Math.floor(ms % 1000 / 10)).padStart(2, '0')}`;
const tone = (slot: string) => slot.startsWith('idle.') ? 'vila' : slot.startsWith('reveal.') ? 'vand' : slot.startsWith('speak.') ? 'tal' : slot.startsWith('transition.scene/') ? 'scen' : 'giv';
const pose = (item: TimelineItem) => item.poses ? `${item.poses.start}→${item.poses.end}` : item.fullScene ? 'helscen' : item.slot;
/** Variantens suffix som i klippnamnet: bas har inget suffix. Fack utan varianter visar inget. */
export const variantText = (item: Pick<TimelineItem, 'variant'>) => item.variant === null ? null : item.variant === 'base' ? 'bas' : `-${item.variant}`;
/** Fackvariant (klippkartans role): bara varianter märks; standard är förval och visas inte. */
export const roleText = (item: Pick<TimelineItem, 'role'>) => item.role === 'variant' ? 'variant' : null;
const fileName = (path: string) => path.split('/').at(-1) ?? path;
const breakText = (item: TimelineItem) => item.chainBreak ? `Poskedjan bryts: föregående klipp slutar i ${item.chainBreak.from}, ${item.label} börjar i ${item.chainBreak.to}` : '';

export function TimelinePanel({ timeline, schedule, labels, mode, onMode, timeMs, onTime, playing, onPlaying, hasDealer, selected = null, onSelect }: Props) {
  const total = Math.max(1, timeline.durationMs), frameMs = 1000 / timeline.fps;
  const step = total > 60000 ? 10000 : total > 20000 ? 5000 : 1000;
  const ticks = Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step);
  const at = (ms: number) => `${Math.min(100, ms / total * 100)}%`;
  const play = () => { if (mode !== 'fixed') onMode('fixed'); onPlaying(!(mode === 'fixed' && playing)); };
  const breaks = timeline.items.filter(item => item.chainBreak);
  const chosen = selected !== null ? timeline.items[selected] ?? null : null;
  return <section className="vs-timeline" aria-label="Tidslinje">
    <div className="vs-timeline-head">
      <button type="button" className="vs-play" aria-label={mode === 'fixed' && playing ? 'Pausa sekvensen' : 'Spela sekvensen'} aria-pressed={mode === 'fixed' && playing} onClick={play} disabled={!timeline.items.length}>
        {mode === 'fixed' && playing ? <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z" /></svg> : <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M7 5l12 7-12 7z" /></svg>}
      </button>
      <span className="vs-timecode">{mode === 'live' ? <><span className="vs-tally" aria-hidden="true" />Live</> : formatTime(timeMs)}</span>
      <span className="vs-timeline-title">Tidslinje</span>
      <span className="vs-muted vs-small-text">{timeline.items.length} klipp · {timeline.fps} fps{timeline.blendFrames ? ` · övergång ${timeline.blendFrames} rutor` : ''}</span>
      {breaks.length > 0 && <span className="vs-chain-warning" role="status"><span aria-hidden="true">!</span>Poskedjan bryts {breaks.length === 1 ? 'på ett ställe' : `på ${breaks.length} ställen`}</span>}
      <span className="vs-grow" />
      {mode === 'fixed' && <>
        <button type="button" className="vs-btn vs-btn-small" aria-label="Föregående bildruta" onClick={() => onTime(Math.max(0, (Math.round(timeMs / frameMs) - 1) * frameMs))}>−1 ruta</button>
        <button type="button" className="vs-btn vs-btn-small" aria-label="Nästa bildruta" onClick={() => onTime(Math.min(total, (Math.round(timeMs / frameMs) + 1) * frameMs))}>+1 ruta</button>
      </>}
      <Segmented label="Klocka" value={mode} onChange={onMode} options={[{ value: 'live', label: 'Live' }, { value: 'fixed', label: 'Fast tid' }]} />
    </div>
    <div className="vs-ruler vs-mono" aria-hidden="true">{ticks.map(t => <span key={t} style={{ left: at(t) }}>{t / 1000} s</span>)}</div>
    <div className="vs-tracks">
      <div className="vs-track-row">
        <span className="vs-track-label">Dealer</span>
        <ol className="vs-track" aria-label="Klipp i sekvensen">
          {timeline.items.map((item, i) => { const suffix = variantText(item), role = roleText(item); return <li key={i} className="vs-block" data-tone={tone(item.slot)} data-active={mode === 'fixed' && timeMs >= item.startMs && timeMs < item.endMs || undefined}
            data-selected={selected === i || undefined} data-break={item.chainBreak ? '' : undefined} data-role={item.role} style={{ left: at(item.startMs), width: at(item.endMs - item.startMs) }}>
            <button type="button" aria-pressed={selected === i} title={`${item.slot}${suffix ? ` · ${suffix}` : ''}${role ? ` · ${role} ${fileName(item.path)}` : ''} · ${pose(item)} · ${item.path}${item.chainBreak ? `\n${breakText(item)}` : ''}`}
              aria-label={`${item.label}${suffix ? `, variant ${suffix}` : ''}${role ? `, fackvariant ${fileName(item.path)}` : ''}, ${pose(item)}${item.chainBreak ? `. ${breakText(item)}` : ''}. Välj som fack för generering`}
              onClick={() => { onSelect?.(i); onMode('fixed'); onPlaying(false); onTime(item.startMs); }}>
              <span className="vs-block-label">{item.label || item.slot}{suffix && <span className="vs-block-variant vs-mono">{suffix}</span>}{role && <span className="vs-block-role">{role}</span>}</span>
              <span className="vs-block-pose vs-mono">{pose(item)}{item.loops > 1 ? ` · ${item.loops}×` : ''}{item.sourceFit ? ' · passning' : ''}</span>
            </button>
            {item.chainBreak && <span className="vs-block-break" aria-hidden="true" title={breakText(item)}>!</span>}
          </li>; })}
          {!timeline.items.length && <li className="vs-track-empty">{hasDealer ? 'Dealern saknar klipp för sekvensens fack.' : 'Välj en dealer för att se klippen.'}</li>}
        </ol>
      </div>
      <div className="vs-track-row">
        <span className="vs-track-label">Bakgrund</span>
        <ol className="vs-track vs-track-thin" aria-label="Händelser">
          {schedule.filter(item => item.startMs < total).map((item, i) => <li key={i} className="vs-event-chip" style={{ left: at(item.startMs), maxWidth: at(Math.min(item.durationMs, total - item.startMs)) }} title={labels?.[item.id] ?? eventById(item.id)?.label}>{labels?.[item.id] ?? eventById(item.id)?.label}</li>)}
          {!schedule.some(item => item.startMs < total) && <li className="vs-track-empty">Inga händelser i den här tiden.</li>}
        </ol>
      </div>
      {mode === 'fixed' && <div className="vs-playhead" aria-hidden="true" style={{ left: `calc(var(--vs-track-label) + (100% - var(--vs-track-label)) * ${Math.min(1, timeMs / total)})` }} />}
    </div>
    <input className="vs-scrub" type="range" min={0} max={total} step={frameMs} value={Math.min(mode === 'fixed' ? timeMs : 0, total)} aria-label="Spelhuvud"
      aria-valuetext={formatTime(timeMs)} onChange={event => { onMode('fixed'); onTime(Number(event.target.value)); }} />
    {chosen && <p className="vs-note vs-timeline-chosen" role="status">Valt fack för generering: <strong>{chosen.label}</strong> <span className="vs-mono">{chosen.slot}{variantText(chosen) ? ` · ${variantText(chosen)}` : ''} · {pose(chosen)}</span>
      {roleText(chosen) && <> <span className="vs-chip" data-tone="variant">variant</span> <span className="vs-mono">{fileName(chosen.path)}</span></>}
      {onSelect && <button type="button" className="vs-btn vs-btn-small" onClick={() => onSelect(null)}>Avmarkera</button>}</p>}
    {timeline.warnings.length > 0 && <ul className="vs-warnings">{timeline.warnings.map((warning, i) => <li key={i} className="vs-note" data-error="" data-code={warning.code}>{warning.code === 'pose-chain' && <strong>Poskedjan bryts. </strong>}{warning.message}</li>)}</ul>}
  </section>;
}
