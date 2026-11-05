'use client';
// Bakgrundsloopen (README §5): bakgrundsfilens `loop` ritas direkt över stillbilden i bakgrundsramen,
// med cover som bilden, under effekter, klickytor och ankare. Stillbilden syns tills första rutan finns.
// Fast tid (export och spelhuvud): rutan loopFrameAt(loop, timeMs) seekas och ritas i en 2D-duk innan
// lagret räknas som klart i barriären, samma mönster som DealerLayer. Live: <video loop>, alltid utan
// ljud. Minskad rörelse (prefers-reduced-motion eller paused) i live: bara stillbilden.
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { BackgroundLoop as Loop } from '../lib/coordinates/types.mjs';
import { mediaUrl, MEDIA_LOAD_MS, useBarrier } from './barrier';
import { coverRect, loopFrameAt, loopSeekSeconds } from './loop.mjs';

const REDUCED = '(prefers-reduced-motion: reduce)';
const subscribe = (notify: () => void) => { const q = window.matchMedia(REDUCED); q.addEventListener('change', notify); return () => q.removeEventListener('change', notify); };
const useReducedMotion = () => useSyncExternalStore(subscribe, () => window.matchMedia(REDUCED).matches, () => false);

const waitFor = (target: EventTarget, name: string, ms = 10000) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => { cleanup(); reject(new Error(`${name} kom inte inom ${ms} ms`)); }, ms);
  const done = () => { cleanup(); resolve(); };
  const fail = () => { cleanup(); reject(new Error('Bakgrundsloopen kunde inte laddas')); };
  const cleanup = () => { clearTimeout(timer); target.removeEventListener(name, done); target.removeEventListener('error', fail); };
  target.addEventListener(name, done, { once: true }); target.addEventListener('error', fail, { once: true });
});
/** Ljudet stängs alltid av, även om filen skulle ha ett ljudspår (validatorn kräver hasAudio: false). */
function silence(video: HTMLVideoElement) { video.muted = true; video.defaultMuted = true; video.volume = 0; }

type Props = { loop: Loop; frame: { width: number; height: number }; mode: 'live' | 'fixed'; timeMs: number; paused?: boolean };

export function BackgroundLoop({ loop, frame, mode, timeMs, paused = false }: Props) {
  const reduced = useReducedMotion();
  const url = mediaUrl(loop.path, loop.sha256);
  if (mode === 'live' && (paused || reduced)) return null;
  return <foreignObject width={frame.width} height={frame.height} pointerEvents="none" data-layer="background-loop" data-loop-mode={mode}
    data-loop-frame={mode === 'fixed' ? loopFrameAt(loop, timeMs) : undefined}>
    {mode === 'fixed'
      ? <LoopFixed key={url} loop={loop} url={url} width={frame.width} height={frame.height} timeMs={timeMs} />
      : <LoopLive key={url} url={url} />}
  </foreignObject>;
}

const fill = { display: 'block', width: '100%', height: '100%' } as const;

/** Fast tid: exakt bildruta, seekad och ritad innan barriären släpper setTime. */
function LoopFixed({ loop, url, width, height, timeMs }: { loop: Loop; url: string; width: number; height: number; timeMs: number }) {
  const video = useRef<HTMLVideoElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const barrier = useBarrier();
  const [status, setStatus] = useState('');
  const generation = useRef(0), drawn = useRef('');
  const frame = loopFrameAt(loop, timeMs);
  useLayoutEffect(() => {
    const key = `${frame}#${width}x${height}`;
    if (drawn.current === key) return; // samma ruta är redan ritad
    const run = ++generation.current;
    const v = video.current!, c = canvas.current!;
    const job = (async () => {
      silence(v); v.pause();
      if (v.dataset.src !== url || v.error) { v.dataset.src = url; v.src = url; v.load(); }
      if (v.readyState < 2) await waitFor(v, 'loadeddata', MEDIA_LOAD_MS);
      const target = loopSeekSeconds(frame, loop.fps, v.duration);
      if (Math.abs(v.currentTime - target) > 1e-4) { const seeked = waitFor(v, 'seeked'); v.currentTime = target; await seeked; }
      if (typeof v.requestVideoFrameCallback === 'function') {
        await Promise.race([new Promise<void>(resolve => v.requestVideoFrameCallback(() => resolve())), new Promise<void>(resolve => setTimeout(resolve, 200))]);
      }
      if (run !== generation.current) return; // en senare ruta har tagit över
      const context = c.getContext('2d', { alpha: true });
      if (!context) throw new Error('Ingen 2D-duk för bakgrundsloopen');
      const [x, y, w, h] = coverRect(v.videoWidth || loop.width, v.videoHeight || loop.height, c.width, c.height);
      context.imageSmoothingQuality = 'high';
      context.drawImage(v, x, y, w, h);
      drawn.current = key;
      setStatus('');
    })();
    job.catch(error => setStatus(error instanceof Error ? error.message : 'Bakgrundsloopen kunde inte visas.'));
    barrier?.track('bakgrundsloop', job);
  }, [url, frame, width, height, loop.fps, loop.width, loop.height, barrier]);
  return <div style={{ ...fill, position: 'relative' }}>
    <video ref={video} muted playsInline preload="auto" crossOrigin="anonymous" hidden aria-hidden="true" />
    <canvas ref={canvas} width={width} height={height} style={fill} aria-hidden="true" />
    {status && <span className="vs-layer-status" role="status">{status}</span>}
  </div>;
}

/** Live: videon spelar i loop utan ljud; den visas först när första rutan finns. */
function LoopLive({ url }: { url: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const v = video.current!;
    silence(v); v.loop = true;
    void v.play().catch(() => {}); // autoplay utan ljud tillåts; annars står stillbilden kvar
    return () => v.pause();
  }, []);
  return <video ref={video} src={url} muted loop autoPlay playsInline preload="auto" aria-hidden="true"
    onLoadedData={() => setReady(true)} style={{ ...fill, objectFit: 'cover', opacity: ready ? 1 : 0 }} />;
}
