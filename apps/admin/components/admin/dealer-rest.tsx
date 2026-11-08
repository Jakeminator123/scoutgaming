'use client';

// Dealerns vila i scenens bild (scene-list.mjs dealerRest): webbläsaren läser grundloopens första visade ruta, ritar den med
// klippets inramning och klippassning och nycklar bort det gröna som spelet (dealer-framing.mjs), en gång per klipp och sida.
// Rutan tas först när kortet syns, högst två filmer åt gången, och samma dealer på flera kort delar rutan. Den sparas bara i
// sidans minne: filmen är privat och läses om med inloggningen varje gång (private-media-revalidation.mjs). Bara lyckade rutor
// sparas, högst KEEP stycken; den äldsta släpps (och dess bildadress återkallas). En misslyckad läsning försöks igen efter en stund.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { drawDealerFrame, keyGreenPixels, type DealerFraming } from '../../../../packages/presentation/contracts/dealer-framing.mjs';

export type DealerRestSource = { url: string; key: string; framing: DealerFraming; compositing: unknown; sourceFit: unknown; frame: number; time: number };

// Kortets bild är som mest några hundra punkter bred; 640 × 360 räcker även på en skärm med dubbel täthet.
const WIDTH = 640, HEIGHT = 360, PARALLEL = 2, WAIT_MS = 20_000;
/** Högst så många rutor i minnet, nya försök efter RETRY_MS och högst TRIES försök per kort. */
export const DEALER_REST_CACHE = Object.freeze({ KEEP: 32, RETRY_MS: 15_000, TRIES: 3 });
// Pågående och lyckade läsningar, i den ordning de senast användes; ett misslyckande tas bort direkt.
const frames = new Map<string, Promise<string>>();
let running = 0;
const queue: (() => void)[] = [];

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= PARALLEL) await new Promise<void>(resolve => queue.push(resolve));
  running++;
  try { return await work(); } finally { running--; queue.shift()?.(); }
}

function once(video: HTMLVideoElement, event: string) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => done(Error('dealer_rest_timeout')), WAIT_MS);
    const ok = () => done(), failed = () => done(Error('dealer_rest_unreadable'));
    function done(error?: Error) { clearTimeout(timer); video.removeEventListener(event, ok); video.removeEventListener('error', failed); if (error) reject(error); else resolve(); }
    video.addEventListener(event, ok); video.addEventListener('error', failed);
  });
}

async function keyedFrame(source: DealerRestSource): Promise<Blob> {
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.preload = 'auto';
  try {
    const loaded = once(video, 'loadeddata');
    video.src = source.url;
    await loaded;
    if (source.time > 0) { const seeked = once(video, 'seeked'); video.currentTime = source.time; await seeked; }
    const canvas = document.createElement('canvas'); canvas.width = WIDTH; canvas.height = HEIGHT;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw Error('dealer_rest_canvas');
    drawDealerFrame(context, video, WIDTH, HEIGHT, source.framing, false, source.sourceFit as never, source.frame);
    const image = context.getImageData(0, 0, WIDTH, HEIGHT);
    keyGreenPixels(image.data, source.compositing as never); context.putImageData(image, 0, 0);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', .85));
    if (!blob) throw Error('dealer_rest_encode');
    return blob;
  } finally { video.removeAttribute('src'); video.load(); }
}

function remember(key: string, frame: Promise<string>) {
  frames.delete(key); frames.set(key, frame);
  while (frames.size > DEALER_REST_CACHE.KEEP) {
    const [oldest, kept] = frames.entries().next().value as [string, Promise<string>];
    frames.delete(oldest);
    void kept.then(url => URL.revokeObjectURL(url), () => undefined);
  }
}

/** Rutan som bildadress, en gång per klipp och inställningar (source.key); null när filmen inte gick att läsa den här gången. */
export function dealerRestImage(source: DealerRestSource): Promise<string | null> {
  let found = frames.get(source.key);
  if (!found) {
    const reading = inTurn(() => keyedFrame(source)).then(blob => URL.createObjectURL(blob));
    reading.catch(() => { if (frames.get(source.key) === reading) frames.delete(source.key); });
    found = reading;
  }
  remember(source.key, found);
  return found.catch(() => null);
}

/** En del av dealern på sin plats i bilden (style i procent av bilden, clip: kroppen eller händerna vid en delning). */
export function DealerRestLayer({ source, style, clip }: { source: DealerRestSource; style: CSSProperties; clip: string | null }) {
  const marker = useRef<HTMLSpanElement>(null), [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined, tries = 0;
    const node = marker.current, start = () => {
      tries++;
      void dealerRestImage(source).then(url => {
        if (!live) return;
        if (url) setSrc(url); else if (tries < DEALER_REST_CACHE.TRIES) timer = setTimeout(start, DEALER_REST_CACHE.RETRY_MS);
      });
    };
    if (!node || typeof IntersectionObserver === 'undefined') { start(); return () => { live = false; clearTimeout(timer); }; }
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); start(); } }, { rootMargin: '200px' });
    observer.observe(node);
    return () => { live = false; clearTimeout(timer); observer.disconnect(); };
    // source.key bär allt som ändrar rutan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.key]);
  return <>
    <span ref={marker} style={{ ...style, position: 'absolute', pointerEvents: 'none' }} />
    {src ? <img src={src} alt="" decoding="async" data-layer="dealer" style={{ ...style, ...(clip ? { clipPath: clip } : {}) }} /> : null}
  </>;
}
