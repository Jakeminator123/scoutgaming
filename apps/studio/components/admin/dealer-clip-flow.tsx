'use client';

// Dealerns klipp som spelets gång: stegen med linjer emellan, ett klipp i taget till höger, och Spela alla.
// Ordningen och orden kommer ur dealer-clips.mjs. Rutan till höger visar facket: sidan ger den sitt innehåll
// (renderPanel, dealer-slot-panel.tsx), där tagningarna byts, bedöms och laddas upp.
import * as Dialog from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Badge, Btn, PortalRoot, TechnicalDetails, type Tone } from '../portal/ui';
import { dealerReel, nextInReel, reelToPlay, stepStatus } from './dealer-clips.mjs';
import './dealer-clips.css';

export type FlowClip = { key: string; slotId?: string; part?: 'slot' | 'base' | 'variant'; label: string; when: string; clip: { id: string; name: string; url: string; image: boolean } | null; required: boolean };
export type FlowStep = { id: string; title: string; text: string; color: string; loop: boolean; side: boolean; clips: FlowClip[]; bound: number; missing: number };
export type ReelClip = FlowClip & { stepId: string; step: string; color: string };

const MISSING_MS = 1600, IMAGE_MS = 2200;
const chipState = (clip: FlowClip) => clip.clip ? 'ok' : clip.required ? 'missing' : 'optional';
// Tal och klipp i en följd (plats 1 till 7, till och från skon) ritas som en kedja; tal och in och ut är en samling.
const chained = (step: FlowStep) => !step.side && step.clips.length > 1 && step.id !== 'wait';

function StepCard({ step, openKey, onOpen }: { step: FlowStep; openKey: string | null; onOpen: (key: string) => void }) {
  const status = stepStatus(step);
  return <section className="clip-step" style={{ ['--step' as string]: step.color }} aria-label={step.title}>
    <header><span className="clip-step-dot" aria-hidden="true" /><h3>{step.title}</h3><Badge tone={status.tone as Tone}>{status.label}</Badge></header>
    <p className="small muted">{step.text}</p>
    <div className={chained(step) ? 'clip-chips chain' : 'clip-chips'}>{step.clips.map(clip => <button key={clip.key} type="button" className="clip-chip" data-state={chipState(clip)} aria-pressed={openKey === clip.key}
      title={clip.clip ? clip.label : clip.required ? `${clip.label}: klipp saknas` : `${clip.label}: inget klipp, frivilligt`} onClick={() => onOpen(clip.key)}><span className="clip-chip-dot" aria-hidden="true" /><span className="clip-chip-label">{clip.label}</span></button>)}</div>
  </section>;
}

/** Bilden för ett klipp: filmen, stillbilden eller rutan som säger att klippet saknas. */
export function ClipScreen({ row, playing, muted, loop, onEnded, onBlocked, onShape, onFailed }: { row: ReelClip; playing: boolean; muted: boolean; loop: boolean; onEnded?: () => void; onBlocked?: () => void; onShape?: (wide: boolean) => void; onFailed?: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    const node = video.current;
    if (!node) return;
    if (!playing) { node.pause(); return; }
    // En webbläsare som inte tillåter ljud utan ett tryck får spela tyst i stället för att stå still.
    node.play().catch(() => { if (!node.muted) { onBlocked?.(); node.muted = true; node.play().catch(() => {}); } });
  }, [playing, row.key, onBlocked]);
  if (!row.clip) return <div className="clip-screen-empty" role="img" aria-label="Klipp saknas"><b>Klipp saknas</b><span>{row.required ? 'Krävs för spel' : 'Frivilligt'}</span></div>;
  // En film som inte går att läsa säger det, i stället för en svart ruta som aldrig tar slut.
  if (failed === row.clip.url) return <div className="clip-screen-empty" role="img" aria-label="Klippet kunde inte spelas"><b>Klippet kunde inte spelas</b><span>Filen gick inte att läsa</span></div>;
  if (row.clip.image) return <img className="clip-screen-media" src={row.clip.url} alt="" />;
  return <video ref={video} key={row.clip.url} className="clip-screen-media" src={row.clip.url} muted={muted} loop={loop} playsInline preload="auto" onEnded={onEnded}
    onLoadedMetadata={event => onShape?.(event.currentTarget.videoWidth > event.currentTarget.videoHeight)} onError={() => { setFailed(row.clip!.url); onFailed?.(); }} />;
}

function Caption({ row, count }: { row: ReelClip; count?: string }) {
  return <>
    <div className="clip-caption-top"><span className="clip-caption-step" style={{ ['--step' as string]: row.color }}><span className="clip-step-dot" aria-hidden="true" />{row.step}</span>{count ? <span className="clip-caption-count">{count}</span> : null}</div>
    <div className="clip-caption-bottom"><b>{row.label}</b><span>{row.clip ? row.when : `Klipp saknas. ${row.when}`}</span></div>
  </>;
}

/** Rutans innehåll från sidan: klippet, raden med Föregående och Nästa, och facket. */
export type RenderPanel = (row: ReelClip, nav: ReactNode) => ReactNode;

/** Ett klipp till höger: filmen och en mening om när det används. Sidan kan ge rutan sitt eget innehåll (facket). */
function ClipPanel({ row, renderPanel, onClose, onStep }: { row: ReelClip; renderPanel?: RenderPanel; onClose: () => void; onStep: (delta: number) => void }) {
  const nav = <div className="actions">
    <Btn small icon aria-label="Föregående klipp" onClick={() => onStep(-1)}><ChevronLeft size={16} aria-hidden="true" /></Btn>
    <Btn small icon aria-label="Nästa klipp" onClick={() => onStep(1)}><ChevronRight size={16} aria-hidden="true" /></Btn>
  </div>;
  return <aside className="clip-panel" aria-label={`Klipp: ${row.label}`}>
    <div className="clip-panel-head"><span className="clip-caption-step" style={{ ['--step' as string]: row.color }}><span className="clip-step-dot" aria-hidden="true" />{row.step}</span>
      <button type="button" className="btn icon small" aria-label="Stäng" onClick={onClose}><X size={16} aria-hidden="true" /></button></div>
    {renderPanel ? renderPanel(row, nav) : <>
      <div className="clip-screen"><ClipScreen row={row} playing muted loop /></div>
      <h3>{row.label}</h3>
      <p className="clip-panel-when">{row.when}</p>
      {nav}
      {row.clip ? <TechnicalDetails items={[['Fil', row.clip.name], ['Klippets id', row.clip.id]]} /> : null}
    </>}
  </aside>;
}

/** Alla klipp i ett svep över hela sidan, med texten om när klippet används över bilden. */
function Reel({ reel, start, onClose }: { reel: ReelClip[]; start: number; onClose: () => void }) {
  const container = useContext(PortalRoot) ?? undefined;
  const [index, setIndex] = useState(start), [playing, setPlaying] = useState(true), [muted, setMuted] = useState(false), [wide, setWide] = useState(false), [failed, setFailed] = useState('');
  const row = reel[index];
  const go = useCallback((next: number) => { if (next >= 0 && next < reel.length) setIndex(next); }, [reel.length]);
  const advance = useCallback(() => { const next = nextInReel(reel, index); if (next < 0) setPlaying(false); else setIndex(next); }, [reel, index]);
  const back = useCallback(() => go(index - 1), [go, index]);
  // Ett klipp som saknas eller inte går att läsa, och en stillbild, står kvar en kort stund och går sedan vidare.
  const still = !row.clip || row.clip.image || failed === row.key;
  useEffect(() => {
    if (!playing || !still) return;
    const timer = setTimeout(advance, row.clip?.image ? IMAGE_MS : MISSING_MS);
    return () => clearTimeout(timer);
  }, [playing, still, row, advance]);
  const keys = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowRight') { event.preventDefault(); advance(); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); back(); }
    else if (event.key === ' ' && (event.target as HTMLElement).tagName !== 'BUTTON') { event.preventDefault(); setPlaying(value => !value); }
  };
  const groups = useMemo(() => reel.reduce<{ step: string; color: string; rows: number[] }[]>((list, clip, at) => {
    const last = list.at(-1);
    if (last && last.step === clip.step) last.rows.push(at); else list.push({ step: clip.step, color: clip.color, rows: [at] });
    return list;
  }, []), [reel]);
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal container={container}><Dialog.Overlay className="clip-reel-backdrop" />
      <Dialog.Content className="clip-reel" aria-describedby={undefined} onKeyDown={keys}>
        <Dialog.Title className="sr-only">Alla klipp</Dialog.Title>
        {/* In och ut är helscensklipp på bredden; dealerns egna klipp står på höjden. Ett klipp som saknas behåller formen. */}
        <div className="clip-reel-stage"><div className="clip-reel-frame" data-shape={wide ? 'wide' : undefined}><ClipScreen row={row} playing={playing} muted={muted} loop={false} onEnded={advance} onBlocked={() => setMuted(true)} onShape={setWide} onFailed={() => setFailed(row.key)} /><Caption row={row} count={`${index + 1} / ${reel.length}`} /></div></div>
        <div className="clip-reel-rail" role="group" aria-label="Klippen i ordning">{groups.map(group => <div key={group.step + group.rows[0]} className="clip-reel-group" style={{ ['--step' as string]: group.color }}>
          <span>{group.step}</span><div>{group.rows.map(at => <button key={reel[at].key} type="button" className="clip-reel-dot" data-state={chipState(reel[at])} aria-current={at === index ? 'true' : undefined} aria-label={`${reel[at].step}: ${reel[at].label}`} title={reel[at].label} onClick={() => go(at)} />)}</div></div>)}</div>
        <div className="clip-reel-controls">
          <Btn icon aria-label="Föregående klipp" onClick={back}><ChevronLeft size={18} aria-hidden="true" /></Btn>
          <Btn tone="primary" onClick={() => { if (!playing && index === reel.length - 1) setIndex(0); setPlaying(value => !value); }}>{playing ? <><Pause size={16} aria-hidden="true" />Paus</> : <><Play size={16} aria-hidden="true" />Spela</>}</Btn>
          <Btn icon aria-label="Nästa klipp" onClick={advance}><ChevronRight size={18} aria-hidden="true" /></Btn>
          <Btn icon aria-label={muted ? 'Slå på ljudet' : 'Stäng av ljudet'} onClick={() => setMuted(value => !value)}>{muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}</Btn>
          <Dialog.Close asChild><Btn>Stäng</Btn></Dialog.Close>
        </div>
      </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}

export function ClipFlowView({ flow, renderPanel }: { flow: FlowStep[]; renderPanel?: RenderPanel }) {
  const reel = useMemo(() => dealerReel(flow) as ReelClip[], [flow]);
  const [openKey, setOpenKey] = useState<string | null>(null), [reelAt, setReelAt] = useState<number | null>(null);
  const at = reel.findIndex(row => row.key === openKey), selected = at < 0 ? null : reel[at];
  const round = flow.filter(step => !step.side), around = flow.filter(step => step.side);
  // Spela alla visar det som finns och det som krävs men saknas. Frivilliga luckor hoppas över.
  const play = useMemo(() => reelToPlay(reel) as ReelClip[], [reel]);
  const any = reel.some(row => row.clip);
  return <div className="clip-flow" data-panel={selected ? 'open' : undefined}><div className="clip-flow-main">
    <div className="clip-flow-bar">
      <div className="clip-flow-lead"><p className="small muted">En runda går från vänster till höger och börjar sedan om i vilan. Tryck på ett klipp för att se det.</p>
        <p className="clip-legend small muted" aria-label="Så läser du klippen"><span data-state="ok"><i aria-hidden="true" />Klipp finns</span><span data-state="missing"><i aria-hidden="true" />Saknas och krävs</span><span data-state="optional"><i aria-hidden="true" />Frivilligt, inget klipp</span></p></div>
      <Btn tone="primary" disabled={!any} onClick={() => { setOpenKey(null); setReelAt(Math.max(0, play.findIndex(row => row.key === openKey))); }}><Play size={16} aria-hidden="true" />Spela alla klipp</Btn>
    </div>
    <ol className="clip-round" aria-label="Rundans gång">{round.map(step => <li key={step.id}><StepCard step={step} openKey={openKey} onOpen={setOpenKey} /></li>)}</ol>
    {round.some(step => step.loop) ? <div className="clip-loop" aria-hidden="true"><span>Rundan är slut: tillbaka till vilan</span></div> : null}
    {around.length ? <div className="clip-around" role="group" aria-label="Runt rundan">{around.map(step => <StepCard key={step.id} step={step} openKey={openKey} onOpen={setOpenKey} />)}</div> : null}
    </div>
    {selected ? <ClipPanel key={selected.key} row={selected} renderPanel={renderPanel} onClose={() => setOpenKey(null)} onStep={delta => setOpenKey(reel[(at + delta + reel.length) % reel.length].key)} /> : null}
    {reelAt !== null ? <Reel reel={play} start={reelAt} onClose={() => setReelAt(null)} /> : null}
  </div>;
}
