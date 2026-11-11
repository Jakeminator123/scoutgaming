'use client';

// Dealerns bild på ett kort (Admins Dealers och Partnerportalens Dealers): lobbystillbilden, och när muspekaren vilar på
// kortet dealerns korta, tysta vilo-loop (lobbyns loop, packages/presentation/contracts/lobby-media.mjs). Videon laddas
// först vid hovring, spelas tyst och inline, och kortet växlar tillbaka till stillbilden när pekaren lämnar det.
// Bara med en riktig pekare (hover och fin pekare), aldrig vid minskad rörelse eller sparat data; telefoner och svaga
// enheter får stillbilden. Utan loop, eller när loopen inte går att spela, stannar kortet på stillbilden.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import './dealer-media.css';

const POINTER = '(hover: hover) and (pointer: fine)', CALM = '(prefers-reduced-motion: reduce)';
/** Hur länge pekaren vilar innan loopen hämtas: ett svep över listan laddar ingen video. */
export const DEALER_LOOP_REST_MS = 140;

type MediaWindow = { matchMedia?: (query: string) => { matches: boolean }; navigator?: { connection?: { saveData?: boolean } } };

/** Om enheten får loopen: en pekare som kan hovra, ingen minskad rörelse och inget sparat data. Läses bara i webbläsaren. */
export function dealerLoopAllowed(view: MediaWindow | undefined = typeof window === 'undefined' ? undefined : window as unknown as MediaWindow) {
  if (typeof view?.matchMedia !== 'function') return false;
  if (!view.matchMedia(POINTER).matches || view.matchMedia(CALM).matches) return false;
  return view.navigator?.connection?.saveData !== true;
}

export function DealerMedia({ still, loop = null, className, mediaClassName = 'layer', card = '.room-card', onStillError, children }: {
  /** Stillbildens adress; utan den ritas bara `children` (till exempel initialerna). */
  still: string | null; loop?: string | null; className?: string; mediaClassName?: string;
  /** Kortet som pekaren vilar på; närmaste förälder som matchar, annars bilden själv. */
  card?: string; onStillError?: () => void; children?: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null), video = useRef<HTMLVideoElement>(null);
  const [armed, setArmed] = useState(false), [hover, setHover] = useState(false), [playing, setPlaying] = useState(false), [broken, setBroken] = useState(false);
  const usable = Boolean(still && loop && !broken);
  useEffect(() => {
    const node = root.current;
    if (!usable || !node) return;
    const target = node.closest<HTMLElement>(card) ?? node;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !dealerLoopAllowed()) return;
      clearTimeout(timer);
      timer = setTimeout(() => { setArmed(true); setHover(true); }, DEALER_LOOP_REST_MS);
    };
    const leave = () => { clearTimeout(timer); setHover(false); };
    target.addEventListener('pointerenter', enter);
    target.addEventListener('pointerleave', leave);
    return () => { clearTimeout(timer); target.removeEventListener('pointerenter', enter); target.removeEventListener('pointerleave', leave); };
  }, [usable, card]);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (hover) {
      element.muted = true;
      void element.play()?.catch(() => setPlaying(false));
    } else {
      element.pause();
      setPlaying(false);
    }
  }, [hover, armed]);
  const live = usable && hover && playing;
  return <div ref={root} className={clsx(className, 'dealer-media')} data-live={live ? 'true' : undefined} aria-hidden="true">
    {still ? <img className={clsx(mediaClassName, 'dealer-media-still')} src={still} alt="" loading="lazy" decoding="async" onError={onStillError} /> : null}
    {armed && usable && loop ? <video ref={video} className={clsx(mediaClassName, 'dealer-media-loop')} src={loop} muted playsInline loop preload="auto"
      disablePictureInPicture disableRemotePlayback tabIndex={-1} onPlaying={() => setPlaying(true)} onError={() => { setBroken(true); setPlaying(false); }} /> : null}
    {children}
  </div>;
}
