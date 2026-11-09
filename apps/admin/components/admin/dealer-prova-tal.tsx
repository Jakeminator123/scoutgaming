'use client';

// Prova talet på dealerns sida Röst och persona: en fråga till dealern (OpenClaw svarar med dealerns persona) eller en
// exakt replik, genom samma kedja som vid bordet (lib/speech-trial.mjs). Repots spelare lägger munlagret över dealerns
// viloklipp i en canvas; sidan mäter talstart, rutor per sekund och tappade rutor och spelar in provet som webm.
import React, { useEffect, useId, useRef, useState } from 'react';
import type { Workspace } from './lib/admin-client.mjs';
import { createFrameMeter, endSpeechTrial, SPEECH_TRIAL_LIMIT, SPEECH_TRIAL_TEXT_MAX, speechTrialCost, speechTrialErrorText,
  speechTrialMetricsLine, startSpeechTrial, type SpeechTrialResult } from './lib/speech-trial.mjs';
import { speechTrialRoom } from './dealer-page.mjs';
import { Btn, Note } from '../portal/ui';

type Mode = 'ask' | 'say';
type Phase = 'idle' | 'preparing' | 'playing';
type Presented = { speechFrame?: number } | undefined;
type Source = CanvasImageSource & { videoWidth?: number; videoHeight?: number; width?: number; height?: number };
type Layer = { paint(source: Source, presented: Presented): Source } | null;
type Player = { playMovingSpeech(value: unknown, options: Record<string, unknown>, dependencies?: Record<string, unknown>): Promise<void> };

const STAGES: Record<string, string> = { text: 'Dealern tänker…', 'video-queue': 'Rösten och bilden förbereds…', ready: 'Spelar upp…' };
const recorderType = () => ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
  .find(type => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) ?? null;

export function DealerProvaTal({ dealerId, workspace }: { dealerId: string; workspace: Workspace }) {
  const room = speechTrialRoom(workspace.catalog, dealerId);
  const moving = Boolean(workspace.catalog.movingSpeech?.dealerIds?.includes(dealerId));
  const [text, setText] = useState(''), [phase, setPhase] = useState<Phase>('idle'), [stage, setStage] = useState('');
  const [error, setError] = useState(''), [spoken, setSpoken] = useState(''), [line, setLine] = useState(''), [cost, setCost] = useState('');
  const [remaining, setRemaining] = useState<number | null>(null), [recording, setRecording] = useState<Blob | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null), running = useRef<AbortController | null>(null), trial = useRef<string | null>(null);
  const id = useId();
  // Lämnar sidan mitt i ett prov: provet stoppas och dealern frigörs.
  useEffect(() => () => { running.current?.abort(); void endSpeechTrial(trial.current); }, []);

  if (!moving) return <Note role="status">Dealern har inget rörligt tal än.</Note>;
  if (!room) return <Note role="status">Dealern finns inte på något öppet spelbord. Publicera ett spelbord med dealern först.</Note>;
  const busy = phase !== 'idle', tooLong = text.trim().length > SPEECH_TRIAL_TEXT_MAX;

  async function run(mode: Mode) {
    if (busy || !text.trim() || !room || !canvas.current) return;
    const controller = new AbortController(); running.current = controller;
    const clickedAt = performance.now(), meter = createFrameMeter(), view = canvas.current;
    setPhase('preparing'); setStage(STAGES.text); setError(''); setSpoken(''); setLine(''); setCost(''); setRecording(null);
    // Ljudet går genom en AudioContext så att inspelningen får både bild och ljud.
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    const audioContext = AudioCtx ? new AudioCtx() : null; void audioContext?.resume();
    const tap = audioContext?.createMediaStreamDestination() ?? null;
    let recorder: MediaRecorder | null = null, startMs: number | null = null, result: SpeechTrialResult | null = null;
    const chunks: Blob[] = [];
    try {
      result = await startSpeechTrial({ dealerId, mode, text: text.trim(), room }, { signal: controller.signal, onFrame: frame => {
        if (frame.type === 'accepted') { trial.current = frame.trialId; setRemaining(frame.remaining); }
        else if (frame.type === 'progress' && STAGES[frame.stage]) setStage(STAGES[frame.stage]);
        else if (frame.type === 'preview') setSpoken(frame.exactText);
      } });
      setSpoken(result.exactText); setRemaining(result.remaining); setCost(speechTrialCost(result.reservedUsd));
      setLine(speechTrialMetricsLine({ modelMs: result.metrics.modelMs }));
      setPhase('playing'); setStage(STAGES.ready);
      const type = recorderType();
      if (type && tap && typeof view.captureStream === 'function') {
        recorder = new MediaRecorder(new MediaStream([...view.captureStream(24).getVideoTracks(), ...tap.stream.getAudioTracks()]), { mimeType: type });
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.start(250);
      }
      const context = view.getContext('2d');
      let layer: Layer = null;
      const player = await import('../../../../packages/presentation/runtime/moving-speech-player.mjs') as unknown as Player;
      await player.playMovingSpeech(result.speechStream, { exactText: result.exactText, dealerId, requestId: result.requestId, signal: controller.signal,
        prepareRendering: async () => {},
        setMovingSpeechLayer: (value: Layer) => { layer = value; },
        renderFrame: (source: Source, presented: Presented) => {
          meter.frame(presented?.speechFrame);
          const image = presented && layer ? layer.paint(source, presented) : source;
          const width = source.videoWidth || Number(source.width) || 0, height = source.videoHeight || Number(source.height) || 0;
          if (!context || !width || !height) return false;
          if (view.width !== width || view.height !== height) { view.width = width; view.height = height; }
          context.drawImage(image, 0, 0, width, height);
          return true;
        },
        onStart: () => { startMs = performance.now() - clickedAt; },
      }, { document: { createElement: (tag: string) => {
        const element = document.createElement(tag);
        // Spelarens eget ljudelement: hörs som vanligt och går samtidigt till inspelningen.
        if (tag === 'audio' && audioContext && tap) { const source = audioContext.createMediaElementSource(element as HTMLAudioElement); source.connect(audioContext.destination); source.connect(tap); }
        return element;
      } } });
    } catch (cause) {
      const code = controller.signal.aborted ? 'speech_trial_cancelled' : (cause as { code?: string })?.code ?? (cause as Error)?.message;
      setError(speechTrialErrorText(code));
    } finally {
      const summary = meter.summary();
      if (result) setLine(speechTrialMetricsLine({ modelMs: result.metrics.modelMs, startMs, fps: summary.fps, dropped: summary.shown ? summary.dropped : null }));
      if (recorder && recorder.state !== 'inactive') {
        await new Promise<void>(resolve => { recorder!.onstop = () => resolve(); recorder!.stop(); });
        if (chunks.length) setRecording(new Blob(chunks, { type: 'video/webm' }));
      }
      void audioContext?.close();
      void endSpeechTrial(trial.current); trial.current = null;
      if (running.current === controller) running.current = null;
      setPhase('idle'); setStage('');
    }
  }
  function save() {
    if (!recording) return;
    const url = URL.createObjectURL(recording), link = document.createElement('a');
    link.href = url; link.download = `prova-talet-${dealerId}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <div className="speech-trial" data-field="speech-trial">
    <p className="small muted">Talar vid {room.name}. Varje prov drar från dealerns provbudget.</p>
    <div className="field"><label htmlFor={id}>Fråga eller replik</label>
      <textarea id={id} className="input" data-field="speech-trial-text" rows={2} maxLength={1000} value={text} disabled={busy}
        placeholder="Till exempel: Hur mår du i kväll?" onChange={event => { setText(event.target.value); setError(''); }} /></div>
    <div className="actions">
      <Btn tone="primary" data-action="speech-trial-ask" disabled={busy || !text.trim() || remaining === 0} onClick={() => void run('ask')}>Fråga dealern</Btn>
      <Btn data-action="speech-trial-say" disabled={busy || !text.trim() || tooLong || remaining === 0} onClick={() => void run('say')}>Säg exakt</Btn>
      {busy ? <Btn data-action="speech-trial-cancel" onClick={() => running.current?.abort()}>Avbryt</Btn> : null}
      {recording && !busy ? <Btn data-action="speech-trial-save" onClick={save}>Spara inspelning</Btn> : null}
    </div>
    {tooLong ? <p className="small muted" role="status">En exakt replik får vara högst {SPEECH_TRIAL_TEXT_MAX} tecken.</p> : null}
    <canvas ref={canvas} className="speech-trial-view" data-field="speech-trial-view" aria-label="Dealern under provet"
      style={{ display: busy || line ? 'block' : 'none', maxWidth: '100%', maxHeight: '60vh', background: 'var(--sg-ink, #111)' }} />
    {stage ? <p className="small" role="status">{stage}</p> : null}
    {spoken ? <p className="small" data-field="speech-trial-spoken">Dealern säger: <q>{spoken}</q></p> : null}
    {line ? <p className="small" data-field="speech-trial-metrics">{line}</p> : null}
    {cost ? <p className="small muted" data-field="speech-trial-cost">Reserverat för provet: {cost}</p> : null}
    <p className="small muted" data-field="speech-trial-remaining">{remaining === null ? `Högst ${SPEECH_TRIAL_LIMIT} prov per inloggning.` : `Kvar: ${remaining} av ${SPEECH_TRIAL_LIMIT} prov.`}</p>
    {error ? <Note tone="danger" role="alert">{error}</Note> : null}
  </div>;
}
