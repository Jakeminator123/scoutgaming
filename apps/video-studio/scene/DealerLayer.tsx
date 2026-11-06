'use client';
// Grönnycklad dealer i WebGL (port av Palma Lounges lounge-dealer-video.tsx, samma dominansband och
// femtapsmatte som produktens kompositör). Generaliserad: dealerplan, nyckel och beskärning kommer
// ur dealerfilen, och `sourceFit` flyttar dealerns pixlar per bildruta (fittedDealerRect).
// Live: klippen i facket idle.ready/ spelas i tur och ordning. Fast tid: exakt bildruta seekas och
// ritas innan lagret räknas som klart. Spela sekvensen (fast tid med `playback`): klippen spelas med
// play() mot sekvensens klocka och ritas per videoruta som live; glidning över en ruta rättas med
// hastigheten eller en enstaka spolning (playback.mjs). Exakt spolning bara när klockan står still
// (paus, spelhuvudet, stegning) och i exporten, som aldrig får `playback`.
// Övertoning (blendIn, TRANSITION_BLEND_FRAMES = 3 rutor): det nya klippet tonas in över föregående
// klipps sista ruta med vikterna 1/4, 2/4, 3/4 (blendWeight). Fast tid får vikten ur tidslinjen
// (samma ruta ger samma bild); live räknar rutan ur klippets mediatid. Helscen klipps hårt.
// Två videoelement: det ena visar klippet, det andra håller föregående klipps sista ruta och laddar
// sedan nästa klipp i förväg (live och Spela). Adressen bär klippets sha256 (?v=), så att webbläsaren cachar den.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DealerClip, DealerDoc } from '../lib/coordinates/types.mjs';
import type { DealerPlacement } from './geometry.mjs';
import { dealerDrawRect, sourceFitFrame } from './geometry.mjs';
import { blendWeight, idleRotation, TRANSITION_BLEND_FRAMES, type Timeline, type TimelineItem } from './timeline.mjs';
import { dealerClockMode, playbackAt, preloadItem, stepChange, syncCorrection, SYNC_CHECK_MS, SYNC_TOLERANCE_FRAMES, type PlaybackTarget } from './playback.mjs';
import { useBarrier, mediaUrl, MEDIA_LOAD_MS } from './barrier';

const vertex = `attribute vec2 point; uniform vec4 place; varying vec2 uv;
void main(){uv=point;vec2 p=place.xy+point*place.zw;gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);}`;
const fragment = `precision highp float;
varying vec2 uv; uniform sampler2D image; uniform vec2 band; uniform vec2 propCut; uniform float propOn; uniform float keyOn; uniform float opacity;
float solid(vec2 p){vec3 c=texture2D(image,p).rgb;float k=smoothstep(band.x,band.x+band.y,(c.g-max(c.r,c.b))/max(c.g,.001))*smoothstep(.012,.065,c.g);return clamp((1.-k-.04)/.92,0.,1.);}
void main(){vec4 c=texture2D(image,uv);if(keyOn<.5){gl_FragColor=vec4(c.rgb,1.)*opacity;return;}vec2 d=vec2(1.5/1080.,1.5/1920.);
float a=.4*solid(uv)+.15*(solid(uv+vec2(d.x,0.))+solid(uv-vec2(d.x,0.))+solid(uv+vec2(0.,d.y))+solid(uv-vec2(0.,d.y)));
if(propOn>.5&&uv.x>propCut.x&&uv.y>propCut.y)a=0.;
float edge=1.-smoothstep(.75,1.,a);c.g=min(c.g,mix(max(c.r,c.b)+.02,(c.r+c.b)*.5,edge));
c.rgb*=vec3(.96,.94,.91);gl_FragColor=vec4(c.rgb*a,a)*opacity;}`;

type Gl = { gl: WebGLRenderingContext; program: WebGLProgram; texture: WebGLTexture; buffer: WebGLBuffer; u: Record<string, WebGLUniformLocation | null> };
function setup(canvas: HTMLCanvasElement, preserve: boolean): Gl | null {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: preserve, powerPreference: 'low-power' });
  if (!gl) return null;
  const shader = (type: number, source: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, source); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error('Dealerns shader kompilerades inte'); return s; };
  const program = gl.createProgram()!;
  gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex)); gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment)); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Dealerns shader länkades inte');
  gl.useProgram(program);
  const buffer = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
  const point = gl.getAttribLocation(program, 'point'); gl.enableVertexAttribArray(point); gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);
  const texture = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const u = Object.fromEntries(['image', 'band', 'propCut', 'propOn', 'keyOn', 'place', 'opacity'].map(name => [name, gl.getUniformLocation(program, name)]));
  gl.uniform1i(u.image, 0);
  // Förmultiplicerade lager adderas: vikterna (1 − w) och w ger en linjär övertoning, och ett ensamt
  // lager med vikten 1 ritas exakt som förut över den rensade duken.
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  return { gl, program, texture, buffer, u };
}

/** Ett lager i duken: videobilden, var den hamnar ([x, y, b, h] normaliserat mot duken, y nedåt) och vikten. */
type Layer = { video: HTMLVideoElement; place: number[]; opacity: number };
function paint(state: Gl, layers: Layer[], dealer: DealerDoc, key: boolean) {
  const { gl, u } = state;
  gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform2f(u.band, dealer.chroma.threshold, dealer.chroma.softness);
  gl.uniform1f(u.keyOn, key ? 1 : 0);
  gl.uniform1f(u.propOn, dealer.chroma.propCut ? 1 : 0);
  gl.uniform2f(u.propCut, dealer.chroma.propCut?.x ?? 2, dealer.chroma.propCut?.y ?? 2);
  for (const layer of layers) {
    if (!(layer.opacity > 0)) continue;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, layer.video);
    gl.uniform4f(u.place, layer.place[0], layer.place[1], layer.place[2], layer.place[3]);
    gl.uniform1f(u.opacity, Math.min(1, layer.opacity));
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}

/** Spela: ett klipp som inte kunde startas försöks igen efter så lång tid (ms). */
const PLAY_RETRY_MS = 1000;
const waitFor = (target: EventTarget, name: string, ms = 10000) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => { cleanup(); reject(new Error(`${name} kom inte inom ${ms} ms`)); }, ms);
  const done = () => { cleanup(); resolve(); };
  const fail = () => { cleanup(); reject(new Error('Klippet kunde inte laddas')); };
  const cleanup = () => { clearTimeout(timer); target.removeEventListener(name, done); target.removeEventListener('error', fail); };
  target.addEventListener(name, done, { once: true }); target.addEventListener('error', fail, { once: true });
});
/** Klippets första ruta. `onWait` anropas bara när rutan inte redan finns (t.ex. förladdad). Ett element
 *  vars förladdning misslyckades laddas om. */
async function ensureLoaded(video: HTMLVideoElement, url: string, onWait?: () => void) {
  if (video.dataset.src !== url || video.error) { video.dataset.src = url; video.src = url; video.load(); }
  if (video.readyState < 2) { onWait?.(); await waitFor(video, 'loadeddata', MEDIA_LOAD_MS); }
}
/** Seek till mitten av bildrutan (robust mot avrundning) och vänta tills den är avkodad. */
async function seekFrame(video: HTMLVideoElement, frame: number, fps: number) {
  const target = Math.min((frame + .5) / fps, Math.max(0, (video.duration || Infinity) - .5 / fps));
  if (Math.abs(video.currentTime - target) > 1e-4) {
    const seeked = waitFor(video, 'seeked');
    video.currentTime = target;
    await seeked;
  }
  if (typeof video.requestVideoFrameCallback === 'function') {
    await Promise.race([new Promise<void>(resolve => video.requestVideoFrameCallback(() => resolve())), new Promise<void>(resolve => setTimeout(resolve, 200))]);
  }
}

/** Fast tid: klippet och rutan, och under övertoningen föregående klipp med det nya klippets vikt. */
export type DealerFixed = { clip: DealerClip; frame: number; fullScene: boolean; blend?: { clip: DealerClip; frame: number; weight: number } | null };
/** Spela sekvensen: tidslinjen och klockan (ms på sekvensen; löper medan Spela är på). */
export type DealerPlayback = { timeline: Timeline; clock: () => number };
type Props = {
  dealer: DealerDoc; placement: DealerPlacement; mode: 'live' | 'fixed';
  fixed?: DealerFixed | null;
  /** Bara i studion medan Spela är på; exporten och en stillastående klocka ritar exakt bildruta. */
  playback?: DealerPlayback | null;
  /** Hela scenens mått, för helscensklipp (entré och utgång). */
  sceneDims: [number, number]; paused?: boolean; preserveDrawingBuffer?: boolean;
};

export function DealerLayer({ dealer, placement, mode, fixed, playback = null, sceneDims, paused = false, preserveDrawingBuffer = false }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), videoA = useRef<HTMLVideoElement>(null), videoB = useRef<HTMLVideoElement>(null), gl = useRef<Gl | null>(null);
  const [status, setStatus] = useState('');
  const barrier = useBarrier();
  const fps = dealer.plane.fps;
  const fullScene = mode === 'fixed' && Boolean(fixed?.fullScene);
  const crop = Math.min(dealer.body.cropHeight, dealer.plane.height);
  // Duken täcker dealerplanet ned till beskärningen (Palma), eller hela scenen för helscen.
  const box = fullScene ? [0, 0, sceneDims[0], sceneDims[1]] : [placement.x, placement.y, placement.width, crop * placement.s];
  const pixels = [Math.max(2, Math.round(box[2] * (mode === 'live' ? .75 : 1))), Math.max(2, Math.round(box[3] * (mode === 'live' ? .75 : 1)))];
  // Senaste geometrin, så att live-ritningen (som lever mellan renderingar) alltid ritar på rätt ställe.
  const geo = useRef({ placement, box, fullScene });
  geo.current = { placement, box, fullScene };
  const pool = () => [videoA.current!, videoB.current!];

  useEffect(() => {
    const el = canvas.current!;
    try { gl.current = setup(el, preserveDrawingBuffer); if (!gl.current) setStatus('Dealern kräver WebGL.'); }
    catch (error) { setStatus(error instanceof Error ? error.message : 'Dealergrafiken stöds inte.'); }
    return () => { const state = gl.current; gl.current = null; if (state) { state.gl.deleteTexture(state.texture); state.gl.deleteBuffer(state.buffer); state.gl.deleteProgram(state.program); } };
  }, [preserveDrawingBuffer]);

  /** Var källbilden hamnar i duken, med klippassningen för just den bildrutan. */
  const placeFor = (clip: DealerClip | null, frame: number, v: HTMLVideoElement) => {
    const g = geo.current;
    if (g.fullScene) return [0, 0, 1, 1];
    const rect = dealerDrawRect(g.placement, clip, frame, v.videoWidth || dealer.plane.width, v.videoHeight || dealer.plane.height);
    return [(rect[0] - g.box[0]) / g.box[2], (rect[1] - g.box[1]) / g.box[3], rect[2] / g.box[2], rect[3] / g.box[3]];
  };
  /** Ett videoelement per adress; ett element som redan har filen återanvänds, så att en övertoning inte laddar om. */
  const claim = (urls: string[]) => {
    const videos = pool(), taken = new Set<number>(), out: HTMLVideoElement[] = new Array(urls.length);
    urls.forEach((url, i) => { const k = videos.findIndex((v, j) => !taken.has(j) && v.dataset.src === url); if (k >= 0) { taken.add(k); out[i] = videos[k]; } });
    urls.forEach((_, i) => { if (out[i]) return; const k = videos.findIndex((__, j) => !taken.has(j)); taken.add(k); out[i] = videos[k]; });
    return out;
  };

  // Fast tid: seeka och rita exakt bildruta (och föregående klipps sista ruta under övertoningen); barriären väntar in det.
  // Bara när klockan står still (clock 'exact'); under Spela tar uppspelningen nedan över.
  const clock = dealerClockMode(mode, Boolean(playback));
  const generation = useRef(0);
  const blend = fixed && !fixed.fullScene && fixed.blend && fixed.blend.weight < 1 ? fixed.blend : null;
  const fixedKey = mode === 'fixed' && fixed ? [fixed.clip.path, fixed.frame, blend?.clip.path ?? '', blend?.frame ?? '', blend?.weight ?? '', box.join(',')].join('#') : '';
  useLayoutEffect(() => {
    if (clock !== 'exact' || !fixed) return;
    const run = ++generation.current;
    const urls = [mediaUrl(fixed.clip.path, fixed.clip.sha256), ...(blend ? [mediaUrl(blend.clip.path, blend.clip.sha256)] : [])];
    const [v, from] = claim(urls);
    const job = (async () => {
      for (const element of pool()) element.pause();
      await Promise.all([
        ensureLoaded(v, urls[0]).then(() => seekFrame(v, fixed.frame, fps)),
        blend ? ensureLoaded(from, urls[1]).then(() => seekFrame(from, blend.frame, fps)) : null,
      ]);
      if (run !== generation.current) return; // en senare ruta har tagit över
      if (!gl.current) throw new Error('Ingen WebGL för dealern');
      const layers: Layer[] = [];
      if (blend) layers.push({ video: from, place: placeFor(blend.clip, blend.frame, from), opacity: 1 - blend.weight });
      layers.push({ video: v, place: placeFor(fixed.clip, fixed.frame, v), opacity: blend ? blend.weight : 1 });
      paint(gl.current, layers, dealer, !fixed.fullScene);
      setStatus('');
    })();
    job.catch(error => setStatus(error instanceof Error ? error.message : 'Dealerklippet kunde inte visas.'));
    barrier?.track('dealer', job);
    // placeFor läser geo, och blend, placement och box ingår i fixedKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixedKey, clock]);

  // Spela sekvensen: klippet spelas med play() från klockans läge och ritas per videoruta (rVFC), som
  // live. En animationsruta i taget läser klockan: ett nytt steg byter till det andra videoelementet
  // (förladdat med nästa steg, playback.mjs preloadItem), med övertoning över föregående klipps sista
  // ruta; annars jämförs videons tid med klockan var SYNC_CHECK_MS och glidning över en ruta rättas
  // med hastigheten, en större med en enstaka spolning (syncCorrection). Ingen spolning per ruta.
  // Uppspelningen startar om bara när sekvensens klipp ändras (playKey); en ny tidslinje med samma
  // klipp (t.ex. när dealern flyttas) och dealerns nyckel läses ur `latest` vid varje ruta.
  const play = clock === 'play' ? playback : null;
  const latest = useRef({ play, dealer });
  latest.current = { play, dealer };
  const playKey = play ? [play.timeline.durationFrames, ...play.timeline.items.map(item => `${item.path}@${item.startFrame}-${item.endFrame}`)].join('|') : '';
  const redraw = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!latest.current.play) return;
    generation.current += 1; // en pågående exakt ruta ritas inte över uppspelningen
    const videos = pool();
    let alive = true, raf = 0;
    const handles = new Map<HTMLVideoElement, number>();
    const st = {
      index: -1, ms: 0, at: 0, cur: 0, item: null as TimelineItem | null, run: 0, busy: false, lastCheck: 0, lastSeek: -Infinity, failedAt: 0,
      prev: null as { video: HTMLVideoElement; item: TimelineItem; frame: number } | null,
    };
    const urlOf = (item: TimelineItem) => mediaUrl(item.path, item.sha256);
    const frameOf = (item: TimelineItem, mediaTime: number) => item.sourceFit ? sourceFitFrame(item.sourceFit, mediaTime) : Math.round(mediaTime * fps);
    /** Början av rutan som visas vid videons tid (ett stoppat element visar rutan vid currentTime). */
    const shownTime = (v: HTMLVideoElement, frames: number) => Math.min(frames - 1, Math.max(0, Math.floor(v.currentTime * fps + 1e-6))) / fps;
    const cancel = (v: HTMLVideoElement) => {
      const handle = handles.get(v);
      if (handle === undefined) return;
      handles.delete(v);
      if (typeof v.cancelVideoFrameCallback === 'function') v.cancelVideoFrameCallback(handle); else clearTimeout(handle);
    };
    // Nästa steg laddas i det andra elementet medan det här spelar. Under övertoningen håller det
    // elementet föregående klipps sista ruta; då väntar förladdningen. Samma klipp igen: från början.
    const preload = () => {
      const timeline = latest.current.play?.timeline;
      if (!alive || !timeline || st.prev || st.index < 0) return;
      const next = preloadItem(timeline, st.index);
      if (!next) return;
      const other = videos[1 - st.cur], url = urlOf(next);
      if (other.dataset.src !== url || other.error) { other.dataset.src = url; other.src = url; other.load(); }
      else if (other.currentTime > .5 / fps && !other.seeking) other.currentTime = 0;
    };
    const draw = (v: HTMLVideoElement, mediaTime: number) => {
      const item = st.item;
      if (!gl.current || !item || v !== videos[st.cur] || v.readyState < 2) return;
      if (item.fullScene !== geo.current.fullScene) return; // duken byter mått i nästa rendering (redraw)
      const prev = st.prev, layers: Layer[] = [];
      const weight = prev && item.blendIn ? blendWeight(Math.floor(mediaTime * fps + 1e-6), item.blendIn.frames) : 1;
      if (prev && weight < 1 && prev.video.readyState >= 2) layers.push({ video: prev.video, place: placeFor(prev.item, prev.frame, prev.video), opacity: 1 - weight });
      layers.push({ video: v, place: placeFor(item, frameOf(item, mediaTime), v), opacity: layers.length ? weight : 1 });
      paint(gl.current, layers, latest.current.dealer, !item.fullScene);
      if (weight >= 1 && st.prev) { st.prev = null; preload(); }
    };
    // Ny geometri (flyttad dealer, helscen in eller ut): duken ritas om direkt, innan den visas tom.
    redraw.current = () => { const v = videos[st.cur]; if (st.item) draw(v, shownTime(v, st.item.frames)); };
    const queue = (v: HTMLVideoElement) => {
      if (!alive || v !== videos[st.cur]) return;
      if (typeof v.requestVideoFrameCallback === 'function') handles.set(v, v.requestVideoFrameCallback((_, meta) => { draw(v, meta.mediaTime); queue(v); }));
      else handles.set(v, window.setTimeout(() => { draw(v, v.currentTime); queue(v); }, 1000 / fps));
    };
    /** Byt till steget: förladdat element (övertoning) eller det som redan har filen närmast rätt tid (hopp). */
    const start = async (target: PlaybackTarget, blend: boolean) => {
      const run = ++st.run, url = urlOf(target.item), old = videos[st.cur], oldItem = st.item;
      let k = 1 - st.cur;
      if (!blend || !oldItem) {
        const near = videos.map((v, i) => ({ i, d: v.dataset.src === url && !v.error ? Math.abs(v.currentTime - target.mediaSec) : Infinity })).sort((a, b) => a.d - b.d)[0];
        if (near.d < Infinity) k = near.i;
      }
      const next = videos[k];
      for (const v of videos) { cancel(v); if (v !== next) v.pause(); }
      // Föregående klipp hålls på rutan där det stannade (inom en ruta från sista rutan), med den rutans passning.
      st.prev = blend && oldItem && old !== next ? { video: old, item: oldItem, frame: frameOf(oldItem, shownTime(old, oldItem.frames)) } : null;
      st.cur = k; st.item = target.item; st.busy = true; st.failedAt = 0;
      next.pause(); next.playbackRate = 1; next.loop = target.looping;
      try {
        await ensureLoaded(next, url, () => { if (alive && run === st.run) setStatus('Laddar klipp …'); });
        if (!alive || run !== st.run) return;
        // Klockan har gått medan klippet laddades: en enstaka spolning om videon ligger mer än en ruta fel.
        const live = latest.current.play, at = live ? playbackAt(live.timeline, live.clock()) : null;
        const mediaSec = at && at.index === target.index ? at.mediaSec : target.mediaSec;
        if (Math.abs(next.currentTime - mediaSec) > SYNC_TOLERANCE_FRAMES / fps) {
          const seeked = waitFor(next, 'seeked'); next.currentTime = mediaSec; st.lastSeek = performance.now(); await seeked;
          if (!alive || run !== st.run) return;
        }
        // Rutan som redan är avkodad ritas direkt (rVFC kommer först med nästa ruta, cirka 50 ms efter
        // play()), och rutans anrop köas före play(), så att ingen ruta missas vid bytet.
        draw(next, shownTime(next, target.item.frames));
        const started = next.play();
        queue(next);
        await started;
        if (!alive || run !== st.run) return;
        st.busy = false; setStatus(''); preload();
      } catch {
        // Nytt försök efter PLAY_RETRY_MS (tick), så att ett tillfälligt fel inte fryser dealern till nästa steg.
        if (alive && run === st.run) { st.busy = false; st.failedAt = performance.now(); setStatus('Dealerklippet kunde inte spelas.'); }
      }
    };
    const tick = () => {
      if (!alive) return;
      raf = requestAnimationFrame(tick);
      const live = latest.current.play;
      if (!live) return;
      const t = performance.now(), ms = live.clock(), target = playbackAt(live.timeline, ms);
      if (!target) return;
      if (st.failedAt && t - st.failedAt >= PLAY_RETRY_MS) { st.failedAt = 0; st.index = -1; }
      const change = stepChange(st.index < 0 ? null : { index: st.index, ms: st.ms }, target, ms, t - st.at);
      st.ms = ms; st.at = t;
      if (change.switch) { st.index = target.index; void start(target, change.blend); return; }
      const v = videos[st.cur];
      // En video som väntar på data (readyState < 3) jämförs inte; den rättas när den spelar igen.
      if (st.busy || v.seeking || v.paused || v.readyState < 3 || t - st.lastCheck < SYNC_CHECK_MS) return;
      st.lastCheck = t;
      const fix = syncCorrection({ expectedSec: target.mediaSec, actualSec: v.currentTime, clipSec: target.clipSec, looping: target.looping, fps, rate: v.playbackRate, sinceSeekMs: t - st.lastSeek });
      if (fix.seekTo !== null) { st.lastSeek = t; v.playbackRate = 1; v.currentTime = fix.seekTo; }
      else if (fix.rate !== v.playbackRate) v.playbackRate = fix.rate;
    };
    for (const v of videos) v.pause();
    raf = requestAnimationFrame(tick);
    return () => {
      alive = false; cancelAnimationFrame(raf); redraw.current = null;
      for (const v of videos) { cancel(v); v.pause(); v.playbackRate = 1; v.loop = false; }
    };
    // placeFor läser geo; tidslinjen, klockan och dealern läses ur latest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playKey]);
  useLayoutEffect(() => { redraw.current?.(); }, [box.join(','), pixels.join(',')]);

  // Live: facket idle.ready/ i tur och ordning, med övertoning vid varje klippbyte (ett ensamt klipp loopar utan).
  // Med fackvarianter (role: variant) loopar standardvilan och en variant spelas efter var tredje varv (idleRotation).
  const idle = useMemo(() => idleRotation(dealer.clips), [dealer.clips]);
  const idleKey = idle.map(clip => clip.path).join('|');
  const live = useRef<{ index: number; cur: number; prev: { video: HTMLVideoElement; clip: DealerClip; frame: number } | null }>({ index: 0, cur: 0, prev: null });
  useEffect(() => {
    if (mode !== 'live') return;
    const videos = pool(), state = live.current;
    if (!idle.length) { setStatus('Dealern har inget klipp i facket idle.ready/.'); return; }
    let alive = true;
    const handles = new Map<HTMLVideoElement, number>();
    const clipNow = () => idle[state.index % idle.length];
    const urlOf = (clip: DealerClip) => mediaUrl(clip.path, clip.sha256);
    // Nästa klipp laddas i förväg i det andra elementet medan det här spelar, så att bytet inte väntar
    // på nätet. Under övertoningen håller det elementet föregående klipps sista ruta; då väntar förladdningen.
    const preloadNext = () => {
      if (!alive || idle.length < 2 || state.prev) return;
      const other = videos[1 - state.cur], url = urlOf(idle[(state.index + 1) % idle.length]);
      if (other.dataset.src !== url) { other.dataset.src = url; other.src = url; other.load(); }
    };
    const frameOf = (clip: DealerClip, mediaTime: number) => clip.sourceFit ? sourceFitFrame(clip.sourceFit, mediaTime) : Math.round(mediaTime * fps);
    const draw = (v: HTMLVideoElement, mediaTime: number) => {
      if (!gl.current || v.readyState < 2) return;
      const clip = clipNow(), prev = state.prev, layers: Layer[] = [];
      const weight = prev ? blendWeight(Math.floor(mediaTime * fps + 1e-6), TRANSITION_BLEND_FRAMES) : 1;
      if (prev && weight < 1 && prev.video.readyState >= 2) layers.push({ video: prev.video, place: placeFor(prev.clip, prev.frame, prev.video), opacity: 1 - weight });
      layers.push({ video: v, place: placeFor(clip, frameOf(clip, mediaTime), v), opacity: layers.length ? weight : 1 });
      paint(gl.current, layers, dealer, true);
      if (weight >= 1 && state.prev) { state.prev = null; preloadNext(); }
    };
    const queue = (v: HTMLVideoElement) => {
      if (!alive || v !== videos[state.cur]) return;
      if (typeof v.requestVideoFrameCallback === 'function') handles.set(v, v.requestVideoFrameCallback((_, meta) => { draw(v, meta.mediaTime); queue(v); }));
      else handles.set(v, window.setTimeout(() => { draw(v, v.currentTime); queue(v); }, 1000 / fps));
    };
    const start = async () => {
      const v = videos[state.cur], clip = clipNow();
      try {
        v.loop = idle.length === 1;
        // Under väntan visas att klippet laddas; felet först när väntetiden (MEDIA_LOAD_MS) gått ut.
        await ensureLoaded(v, urlOf(clip), () => { if (alive) setStatus('Laddar klipp …'); });
        if (v.currentTime > .5 / fps) { const seeked = waitFor(v, 'seeked'); v.currentTime = 0; await seeked; }
        if (!alive) return;
        draw(v, v.currentTime);
        if (!paused) await v.play();
        setStatus(''); queue(v); preloadNext();
      } catch { if (alive) setStatus('Dealerklippet kunde inte spelas. Kör npm run media:import.'); }
    };
    const ended = (event: Event) => {
      const v = event.currentTarget as HTMLVideoElement;
      if (!alive || v !== videos[state.cur]) return;
      const clip = clipNow();
      const frames = Number.isSafeInteger(clip.frames) && (clip.frames as number) > 0 ? clip.frames as number : Math.max(1, Math.round((v.duration || 0) * fps));
      state.prev = { video: v, clip, frame: clip.sourceFit ? sourceFitFrame(clip.sourceFit, (frames - 1) / fps) : frames - 1 };
      state.index += 1; state.cur = 1 - state.cur;
      void start();
    };
    for (const v of videos) { v.pause(); v.addEventListener('ended', ended); }
    state.prev = null;
    void start();
    return () => {
      alive = false;
      for (const v of videos) {
        v.removeEventListener('ended', ended); v.pause();
        const handle = handles.get(v);
        if (handle !== undefined) { if (typeof v.cancelVideoFrameCallback === 'function') v.cancelVideoFrameCallback(handle); else clearTimeout(handle); }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, idleKey, paused, dealer]);
  // Live och flyttad dealer: rita om senaste bild på nya stället.
  useEffect(() => {
    if (mode !== 'live') return;
    const state = live.current, v = pool()[state.cur], clip = idle[state.index % Math.max(1, idle.length)];
    if (gl.current && v && v.readyState >= 2 && clip) paint(gl.current, [{ video: v, place: placeFor(clip, Math.round(v.currentTime * fps), v), opacity: 1 }], dealer, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box.join(','), pixels.join(',')]);

  return <foreignObject x={box[0]} y={box[1]} width={box[2]} height={box[3]} pointerEvents="none" data-layer="dealer" data-full-scene={fullScene || undefined} data-blend={blend ? blend.weight.toFixed(2) : undefined}>
    <div className="vs-dealer">
      <video ref={videoA} muted playsInline preload="auto" crossOrigin="anonymous" hidden aria-hidden="true" />
      <video ref={videoB} muted playsInline preload="auto" crossOrigin="anonymous" hidden aria-hidden="true" />
      <canvas ref={canvas} width={pixels[0]} height={pixels[1]} aria-label={`${dealer.label ?? dealer.id}, filmad dealer`} />
      {status && <span className="vs-layer-status" role="status">{status}</span>}
    </div>
  </foreignObject>;
}
