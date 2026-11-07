'use client';
// Port av Palma Lounges 2,5D-fotoscen (lounge-photo-scene.tsx och lounge-photo-features.tsx).
// Generaliserad: rummet, ankarna och utseendet kommer ur bakgrundens koordinatfil, och allt som
// rör sig räknas ur scenens tid (inga CSS-animationer, ingen väggklocka).
// Panorering (bakgrundsfilens `pan`, README §4): live dras bilden i sidled med spelets pekarhantering
// (runtime/background-pan.mjs) och geometri (scene/pan.mjs); i fast tid och export står den i mitten.
import { useEffect, useId, useRef, useState } from 'react';
import type { BackgroundDoc, InteractiveState, Layout, Point, Rect } from '../lib/coordinates/types.mjs';
import { createBackgroundPan } from '../../../packages/presentation/runtime/background-pan.mjs';
import { sceneDims } from './geometry.mjs';
import { activePan, panTransform, panTravel, type Look } from './pan.mjs';
import type { SceneEvent } from './clock.mjs';
import { chairSwayDegrees, chairMoving, projectorPhase } from './clock.mjs';
import { envelope, guestMotion, legPose } from './motion.mjs';

export type InteractAction = 'lamp' | 'music' | 'projector' | 'chair' | 'curtains';
type Props = {
  background: BackgroundDoc; src: string; event: SceneEvent | null; interactive: InteractiveState;
  timeMs: number; clockDegrees: number; onInteract?: (action: InteractAction) => void; showGuides?: boolean;
  /** Ritas direkt över stillbilden och under effekterna: bakgrundsloopen (BackgroundLoop), om filen har en. */
  base?: React.ReactNode;
  /** Scenens vy och läge: panoreringen följer vyns räckvidd och dras bara live. */
  layout?: Layout; mode?: 'live' | 'fixed';
  /** Blicken när den ändras, så att scenen kan flytta bordsplanet med djupet (scenePanShift), som spelet. */
  onLook?: (look: Look) => void;
};
const CENTRE: Look = { lookX: 0, lookY: 0 };
const degrees = (r: number) => r * 180 / Math.PI;
const has = (e: SceneEvent | null, kind: string) => e?.kind === kind;
const pulse = (e: SceneEvent | null, kind: string) => (e && e.kind === kind ? envelope(e.progress) : 0);

/** Dra i bilden (eller vänster-/högerpil när bakgrunden har fokus) för att panorera; Home centrerar. */
function usePan(background: BackgroundDoc, layout: Layout, live: boolean, onLook?: (look: Look) => void) {
  const report = useRef(onLook); report.current = onLook;
  const pan = activePan(background), panKey = JSON.stringify(pan), host = useRef<SVGGElement>(null);
  const [look, setLook] = useState<Look>(CENTRE);
  const { width, height } = background.frame;
  useEffect(() => {
    const node = host.current;
    if (!pan || !live || !node) return;
    const control = createBackgroundPan(node, pan, {
      travelPixels: () => {
        const svg = node.closest('svg.vs-scene-svg'), box = svg?.getBoundingClientRect(), dims = sceneDims(layout);
        const scale = box ? Math.min(box.width / dims[0], box.height / dims[1]) : 0, travel = panTravel({ width, height }, layout, pan);
        return { x: travel.x * scale, y: travel.y * scale };
      },
      reducedMotion: () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
      onChange: (next: Look) => { setLook(next); report.current?.(next); },
    });
    control.keyboard(node);
    return () => { control.close(); setLook(CENTRE); report.current?.(CENTRE); };
    // The pan's content and the frame decide the controller, not object identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panKey, live, layout, width, height]);
  return { host, active: Boolean(pan && live), transform: panTransform(background.frame, layout, pan, live ? look : CENTRE)?.transform };
}

export function PhotoBackground({ background, src, event, interactive, timeMs, clockDegrees, onInteract, showGuides = false, base, layout = 'desktop', mode = 'live', onLook }: Props) {
  const id = useId().replaceAll(':', '');
  const view = usePan(background, layout, mode === 'live', onLook);
  const { width: W, height: H } = background.frame;
  // Palmas konstanter är satta i 1672 × 941; skalas till ramen.
  const kx = W / 1672, ky = H / 941;
  const a = background.anchors ?? {};
  const shadowGuests = background.look?.guests === 'shadow';
  const progress = event?.progress ?? 0;
  const shade = interactive.lampOn ? pulse(event, 'lamp') * (event?.id === 'lamp-rests' ? .95 : .46) : .95;
  const warm = pulse(event, 'window');
  const curtain = pulse(event, 'curtain') * Math.sin(progress * Math.PI * 4);
  const leaves = pulse(event, 'plant') * Math.sin(progress * Math.PI * 3);
  const jukebox = pulse(event, 'jukebox') * .62 + pulse(event, 'sign') * .4;
  const record = pulse(event, 'record');
  const clockProgress = has(event, 'clock') ? progress : 0;
  const clothRect = event?.id === 'right-curtain' ? a.curtainRight : a.curtainLeft;
  const tone = event?.id === 'moonlight' ? 'cool' : 'amber';
  const click = (action: InteractAction) => onInteract ? (e: React.MouseEvent) => { if (e.detail < 2) onInteract(action); } : undefined;

  return <g data-layer="background" data-renderer="image" ref={view.host}><g transform={view.transform}>
    <defs>
      {a.guestQuad && <clipPath id={`${id}-door`}><polygon points={a.guestQuad.map(point => point.join(',')).join(' ')} /></clipPath>}
      <radialGradient id={`${id}-amber`}><stop stopColor="#ffc76b" stopOpacity=".6" /><stop offset="1" stopColor="#efac4d" stopOpacity="0" /></radialGradient>
      <radialGradient id={`${id}-cool`}><stop stopColor="#adcde9" stopOpacity=".48" /><stop offset="1" stopColor="#9bb9dd" stopOpacity="0" /></radialGradient>
      <radialGradient id={`${id}-dial`}><stop stopColor="#b9a47b" /><stop offset="1" stopColor="#897651" /></radialGradient>
      <radialGradient id={`${id}-lamp-mask`}><stop stopColor="white" /><stop offset=".35" stopColor="white" /><stop offset="1" stopColor="black" /></radialGradient>
      {a.lamp && a.lampPool && <mask id={`${id}-lamp`}><ellipse cx={a.lamp[0]} cy={a.lamp[1]} rx={100 * kx} ry={140 * ky} fill={`url(#${id}-lamp-mask)`} /><ellipse cx={a.lampPool[0]} cy={a.lampPool[1]} rx={153 * kx} ry={211 * ky} fill={`url(#${id}-lamp-mask)`} /></mask>}
      <filter id={`${id}-dim`} colorInterpolationFilters="sRGB"><feComponentTransfer><feFuncR type="linear" slope=".24" /><feFuncG type="linear" slope=".29" /><feFuncB type="linear" slope=".34" /></feComponentTransfer></filter>
      {clothRect && <>
        <mask id={`${id}-curtain`}><rect x={clothRect[0]} y={clothRect[1]} width={clothRect[2]} height={clothRect[3]} fill="white" stroke="black" strokeWidth="10" /></mask>
        <filter id={`${id}-fabric`} filterUnits="userSpaceOnUse" x={clothRect[0] - 16} y={clothRect[1] - 16} width={clothRect[2] + 32} height={clothRect[3] + 32}><feTurbulence type="fractalNoise" baseFrequency=".008 .004" numOctaves={1} seed={7} /><feDisplacementMap in="SourceGraphic" scale={curtain * 32} xChannelSelector="R" yChannelSelector="G" /></filter>
      </>}
      {a.leaves && <mask id={`${id}-leaves`}><rect x={a.leaves[0]} y={a.leaves[1]} width={a.leaves[2]} height={a.leaves[3]} fill="white" stroke="black" strokeWidth="9" /></mask>}
      <filter id={`${id}-soft`}><feColorMatrix type="saturate" values=".15" /><feComponentTransfer><feFuncR type="linear" slope=".42" /><feFuncG type="linear" slope=".36" /><feFuncB type="linear" slope=".3" /></feComponentTransfer><feGaussianBlur stdDeviation=".65" /></filter>
    </defs>
    {/* The scene's images take no pointer (studio.css); this surface under the picture and its hotspots takes the drag. */}
    {view.active && <rect width={W} height={H} fill="none" pointerEvents="all" data-pan-surface="" />}
    <image href={src} width={W} height={H} />
    {base}
    {has(event, 'person') && a.guestQuad && a.guestOrigin && a.guestScale && <g clipPath={`url(#${id}-door)`} filter={`url(#${id}-soft)`} opacity={shadowGuests ? .3 : 1} style={shadowGuests ? { mixBlendMode: 'multiply' } : undefined}>
      <g transform={`translate(${a.guestOrigin.join(' ')}) scale(${a.guestScale})`}>
        {Array.from({ length: event!.id === 'two-friends' ? 2 : 1 }, (_, index) => <Guest key={`${event!.seed}-${index}`} event={event!} index={index} />)}
      </g>
    </g>}
    {a.lamp && a.lampPool && <image href={src} width={W} height={H} mask={`url(#${id}-lamp)`} filter={`url(#${id}-dim)`} opacity={shade} />}
    {warm > 0 && a.lamp && <g opacity={warm} style={{ mixBlendMode: 'screen' }}>
      <ellipse cx={a.lamp[0]} cy={297 * ky} rx={150 * kx} ry={350 * ky} fill={`url(#${id}-${tone})`} />
      <ellipse cx={1000 * kx} cy={754 * ky} rx={450 * kx} ry={120 * ky} fill={`url(#${id}-${tone})`} />
    </g>}
    {has(event, 'curtain') && clothRect && <g mask={`url(#${id}-curtain)`}><image href={src} width={W} height={H} filter={`url(#${id}-fabric)`} /></g>}
    {has(event, 'plant') && a.leaves && <g mask={`url(#${id}-leaves)`}><image href={src} width={W} height={H} transform={`translate(${leaves * 2.2},${Math.abs(leaves) * .7})`} /></g>}
    {a.music && <g opacity={jukebox + (interactive.musicOn ? .16 : 0) + record * .18} style={{ mixBlendMode: 'screen' }}>
      <ellipse cx={a.music[0]} cy={a.music[1]} rx={124 * kx} ry={221 * ky} fill={`url(#${id}-amber)`} />
      <ellipse cx={a.music[0] - 37 * kx} cy={a.music[1] + 245 * ky} rx={190 * kx} ry={64 * ky} fill={`url(#${id}-amber)`} />
    </g>}
    {record > 0 && a.record && <g opacity={record * .7} transform={`translate(${a.record[0]} ${a.record[1]}) rotate(${progress * 720})`}><ellipse rx="38" ry="9" fill="none" stroke="#fff1bf" strokeWidth="1.6" strokeDasharray="11 26" /></g>}
    {background.look?.clock === 'dial' && a.mirror && <g transform={`translate(${a.mirror[0]} ${a.mirror[1]}) rotate(-7)`} aria-hidden="true">
      <ellipse rx="26" ry="29" fill={`url(#${id}-dial)`} />
      {Array.from({ length: 12 }, (_, i) => <path key={i} d="M0 -23V-20" stroke="#242015" strokeWidth={i % 3 ? 1 : 1.7} transform={`rotate(${i * 30})`} />)}
      <path d="M0 3V-15" stroke="#252016" strokeWidth="1.8" strokeLinecap="round" transform="rotate(126)" />
      <path d="M0 4V-23" stroke="#252016" strokeWidth="1.4" strokeLinecap="round" transform={`rotate(${290 + clockDegrees})`} /><circle r="2.4" fill="#242016" />
    </g>}
    {background.look?.clock !== 'dial' && has(event, 'clock') && a.mirror && <ellipse cx={a.mirror[0] + clockProgress * 25} cy={a.mirror[1]} rx="45" ry="78" opacity={pulse(event, 'clock') * .65} fill={`url(#${id}-cool)`} style={{ mixBlendMode: 'screen' }} />}
    {has(event, 'dust') && a.dust && <g opacity={pulse(event, 'dust') * .6}>{Array.from({ length: 26 }, (_, i) => <circle key={i} cx={a.dust![0] + ((i * 71) % 340) + progress * 11} cy={a.dust![1] + ((i * 37) % 235) - progress * 19} r={i % 3 ? 1 : 1.5} fill="#ffe0a0" />)}</g>}
    <PhotoFeatures background={background} src={src} interactive={interactive} timeMs={timeMs} onInteract={onInteract} />
    {onInteract && a.musicHit && <Hotspot rect={a.musicHit} label={interactive.musicOn ? 'Släck skivspelaren' : 'Tänd skivspelaren'} pressed={interactive.musicOn} onClick={click('music')} />}
    {onInteract && a.lampHit && <Hotspot rect={a.lampHit} label={interactive.lampOn ? 'Släck lampan' : 'Tänd lampan'} pressed={interactive.lampOn} onClick={click('lamp')} />}
    {showGuides && <BackgroundGuides background={background} />}
  </g></g>;
}

function Hotspot({ rect, label, pressed, onClick }: { rect: Rect; label: string; pressed?: boolean; onClick?: (e: React.MouseEvent) => void }) {
  return <foreignObject x={rect[0]} y={rect[1]} width={rect[2]} height={rect[3]} className="vs-hotspot-box">
    <button className="vs-hotspot" type="button" aria-label={label} aria-pressed={pressed} onClick={onClick}><span>{label}</span></button>
  </foreignObject>;
}

function PhotoFeatures({ background, src, interactive, timeMs, onInteract }: { background: BackgroundDoc; src: string; interactive: InteractiveState; timeMs: number; onInteract?: (action: InteractAction) => void }) {
  const id = useId().replaceAll(':', '');
  const { width: W, height: H } = background.frame;
  const projector = background.anchors?.projector, chair = background.anchors?.chair;
  const tint = interactive.neon !== 0 && <rect width={W} height={H} fill={interactive.neon === 1 ? '#6e19cf' : '#f28b3b'} opacity=".16" style={{ mixBlendMode: 'soft-light' }} pointerEvents="none" />;
  if (!projector && !chair) return <>{tint}</>;
  const sway = chairSwayDegrees(interactive.chairSwings, timeMs);
  return <g data-photo-features="" data-projector={interactive.projectorOn}>
    <defs>
      <linearGradient id={`${id}-screen`} x2="1" y2="1"><stop stopColor="#15192f" /><stop offset="1" stopColor="#244462" /></linearGradient>
      <linearGradient id={`${id}-wave`}><stop stopColor="#c44a8d" /><stop offset="1" stopColor="#7ca9b5" /></linearGradient>
      {projector && <clipPath id={`${id}-screen-clip`}><rect x={projector.screen[0]} y={projector.screen[1]} width={projector.screen[2]} height={projector.screen[3]} /></clipPath>}
      <radialGradient id={`${id}-chair-mask`}><stop offset=".74" stopColor="white" /><stop offset="1" stopColor="black" /></radialGradient>
      {chair && <mask id={`${id}-chair`}><ellipse cx={chair[0] + chair[2] / 2} cy={chair[1] + chair[3] / 2} rx={chair[2] * .58} ry={chair[3] * .58} fill={`url(#${id}-chair-mask)`} /></mask>}
    </defs>
    {tint}
    {chair && chairMoving(interactive.chairSwings, timeMs) && <g mask={`url(#${id}-chair)`} pointerEvents="none">
      <image href={src} width={W} height={H} transform={`rotate(${sway} ${chair[0] + chair[2] / 2} ${chair[1] + chair[3] * .84})`} />
    </g>}
    {projector && interactive.projectorOn && <ProjectorScreen projector={projector} id={id} phase={projectorPhase(timeMs)} />}
    {onInteract && projector && <Hotspot rect={projector.hit} label="Projektor" pressed={interactive.projectorOn} onClick={() => onInteract('projector')} />}
    {onInteract && chair && <Hotspot rect={chair} label="Gunga stolen" onClick={() => onInteract('chair')} />}
  </g>;
}

function ProjectorScreen({ projector, id, phase }: { projector: { hit: Rect; screen: Rect; lens: Point }; id: string; phase: number }) {
  const [sx, sy, sw, sh] = projector.screen;
  return <g pointerEvents="none">
    <path d={`M${projector.lens.join(' ')}L${sx} ${sy + sh}H${sx + sw}L${sx + sw} ${sy}Z`} fill="#b3bbd2" opacity=".035" />
    <rect x={sx - 3} y={sy - 3} width={sw + 6} height={sh + 6} fill="#b6a6a5" />
    <rect x={sx} y={sy} width={sw} height={sh} fill={`url(#${id}-screen)`} />
    <g clipPath={`url(#${id}-screen-clip)`}><g transform={`translate(${phase * sw} 0)`}>
      {[0, 1, 2].map(i => <path key={i} d={`M${sx - sw + i * sw} ${sy + sh * .55}q${sw * .25} ${-sh * .5} ${sw * .5} 0t${sw * .5} 0`} fill="none" stroke={`url(#${id}-wave)`} strokeWidth="7" opacity=".8" />)}
    </g></g>
    <circle cx={projector.lens[0]} cy={projector.lens[1]} r="5" fill="#b6bed9" opacity=".7" />
  </g>;
}

/** Mått: klickytor och effektmasker (rektanglar) och effektursprung (punkter) i bakgrundsramen. */
function BackgroundGuides({ background }: { background: BackgroundDoc }) {
  const a = background.anchors ?? {};
  const rects = ([['lampHit', a.lampHit], ['musicHit', a.musicHit], ['curtainLeft', a.curtainLeft], ['curtainRight', a.curtainRight], ['leaves', a.leaves], ['chair', a.chair],
    ['projector.hit', a.projector?.hit], ['projector.screen', a.projector?.screen]] as [string, Rect | undefined][]).filter((entry): entry is [string, Rect] => Boolean(entry[1]));
  const points = ([['lamp', a.lamp], ['lampPool', a.lampPool], ['music', a.music], ['record', a.record], ['mirror', a.mirror], ['dust', a.dust], ['lens', a.projector?.lens]] as [string, Point | undefined][])
    .filter((entry): entry is [string, Point] => Boolean(entry[1]));
  const k = background.frame.width / 1672;
  return <g pointerEvents="none" data-guides="background" className="vs-guide-anchor">
    {rects.map(([name, r]) => <g key={name}><rect x={r[0]} y={r[1]} width={r[2]} height={r[3]} fill="none" strokeWidth={2 * k} /><text x={r[0] + 4 * k} y={r[1] + 16 * k} fontSize={13 * k}>{name}</text></g>)}
    {points.map(([name, p]) => <g key={name}><circle cx={p[0]} cy={p[1]} r={6 * k} fill="none" strokeWidth={2 * k} /><text x={p[0] + 9 * k} y={p[1] - 6 * k} fontSize={13 * k}>{name}</text></g>)}
    {a.guestQuad && <polygon points={a.guestQuad.map(p => p.join(',')).join(' ')} fill="none" strokeDasharray={`${6 * k} ${6 * k}`} strokeWidth={2 * k} />}
  </g>;
}

function Guest({ event, index }: { event: SceneEvent; index: number }) {
  const peek = event.id === 'guest-looks-in' || event.id === 'host-greets';
  const pose = guestMotion(event.progress, peek, event.seed + (event.id === 'guest-leaves' ? 1 : 0), index);
  const scale = (event.id === 'distant-guest' ? .62 : .91) + (event.seed % 3) * .035 - index * .06;
  const x = peek ? -55 + (pose.x + 9.5) * 86 : 130 + (pose.x + 7.25) * 75;
  const direction = pose.turn < 0 ? -1 : 1;
  const coat = event.id === 'coat-passes';
  const hat = event.id === 'hat-at-the-door' || event.id === 'porter-with-case';
  const wave = event.id === 'host-greets';
  const tray = event.id === 'server-with-tray';
  const book = event.id === 'reader-passes';
  const carry = tray || book || event.id === 'porter-with-case' || event.id === 'musician-passes';
  return <g transform={`translate(${x} ${515 + pose.bob * 95 - index * 9}) scale(${scale * direction} ${scale})`} opacity=".94">
    <ellipse cy="2" rx="24" ry="3.2" fill="#17130e" opacity=".35" />
    {[-1, 1].map(side => { const leg = legPose(pose.cycle, side); return <g key={side} transform={`translate(${side * 5} -79) rotate(${degrees(leg.hip) * .72})`} fill={side < 0 ? '#292924' : '#1b211e'}><path d="M-7 -3Q-9 17 -6 41H6L8 0Z" /><g transform={`translate(0 39) rotate(${degrees(leg.knee) * .65})`}><path d="M-6 0L-5 36H5L7 0Z" /><path d="M-5 32Q0 32 6 37L16 39Q17 45 11 45H-7Z" /></g></g>; })}
    <path d={coat ? 'M-17 -137Q0 -145 19 -136L22 -102L28 -56Q0 -50 -26 -57L-18 -108Z' : 'M-17 -137Q0 -146 19 -136L18 -86Q0 -77 -17 -86Z'} fill={event.seed % 3 === 0 ? '#3b3930' : '#222b27'} />
    <path d="M-5 -149V-138H6V-149" fill="#554939" /><ellipse cx="0" cy="-160" rx="11" ry="15" fill="#4a4134" />
    <path d="M-11 -161Q-15 -179 2 -178Q14 -176 11 -163L5 -169Z" fill="#191d18" />
    <path d="M9 -164L14 -157L9 -154" fill="#4a4134" />
    {hat && <path d="M-15 -174H17V-170H-15ZM-10 -175L-8 -187H8L12 -175Z" fill="#272c23" />}
    {[-1, 1].map(side => {
      const angle = wave && side > 0 ? -100 - envelope(event.progress) * 35 : carry && side > 0 ? -34 : Math.sin(pose.cycle * Math.PI * 2 + side * Math.PI / 2) * 24;
      return <g key={side} transform={`translate(${side * 15} -132) rotate(${angle})`}><path d="M-6 -2Q-10 14 -6 31L5 32L7 0Z" fill={side > 0 ? '#29302a' : '#363a30'} /><g transform={`translate(0 30) rotate(${carry && side > 0 ? -61 : -12})`}><path d="M-5 0L-4 28H4L6 0Z" fill="#29302a" /><ellipse cy="31" rx="4.2" ry="6" fill="#594b38" /></g></g>;
    })}
    {tray && <g transform="translate(36 -112)"><ellipse rx="25" ry="3" fill="#95805a" />{[-12, 5].map(px => <path key={px} d={`M${px} -2V-11m-5 -11h10l-2 10h-6Z`} stroke="#b1a98c" fill="#887e5f" strokeWidth="1.5" />)}</g>}
    {book && <g transform="translate(30 -116) rotate(-12)"><path d="M-18 -10Q0 -14 2 -9Q13 -14 20 -10V13Q5 9 2 13Q-8 8 -18 13Z" fill="#ac9f7d" /></g>}
    {event.id === 'porter-with-case' && <g transform="translate(31 -52)"><rect x="-6" y="-18" width="26" height="37" rx="3" fill="#68533b" /><path d="M1 -18V-24H12V-18" fill="none" stroke="#463b2b" strokeWidth="3" /></g>}
    {event.id === 'musician-passes' && <g transform="translate(21 -92) rotate(-24)"><ellipse rx="18" ry="24" fill="#77623e" /><ellipse cy="-25" rx="12" ry="16" fill="#77623e" /><rect x="-3" y="-76" width="6" height="57" fill="#3f3827" /><circle cy="-15" r="5" fill="#211f17" /></g>}
  </g>;
}
