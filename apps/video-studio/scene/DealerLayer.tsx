'use client';
// Grönnycklad dealer i WebGL (port av Palma Lounges lounge-dealer-video.tsx, samma dominansband och
// femtapsmatte som produktens kompositör). Generaliserad: dealerplan, nyckel och beskärning kommer
// ur dealerfilen, och `sourceFit` flyttar dealerns pixlar per bildruta (fittedDealerRect).
// Live: klippen i facket idle.ready/ loopas. Fast tid: exakt bildruta seekas och ritas innan
// lagret räknas som klart.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DealerClip, DealerDoc } from '../lib/coordinates/types.mjs';
import type { DealerPlacement } from './geometry.mjs';
import { dealerDrawRect, sourceFitFrame } from './geometry.mjs';
import { useBarrier, mediaUrl } from './barrier';

const vertex = `attribute vec2 point; uniform vec4 place; varying vec2 uv;
void main(){uv=point;vec2 p=place.xy+point*place.zw;gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);}`;
const fragment = `precision highp float;
varying vec2 uv; uniform sampler2D image; uniform vec2 band; uniform vec2 propCut; uniform float propOn; uniform float keyOn;
float solid(vec2 p){vec3 c=texture2D(image,p).rgb;float k=smoothstep(band.x,band.x+band.y,(c.g-max(c.r,c.b))/max(c.g,.001))*smoothstep(.012,.065,c.g);return clamp((1.-k-.04)/.92,0.,1.);}
void main(){vec4 c=texture2D(image,uv);if(keyOn<.5){gl_FragColor=vec4(c.rgb,1.);return;}vec2 d=vec2(1.5/1080.,1.5/1920.);
float a=.4*solid(uv)+.15*(solid(uv+vec2(d.x,0.))+solid(uv-vec2(d.x,0.))+solid(uv+vec2(0.,d.y))+solid(uv-vec2(0.,d.y)));
if(propOn>.5&&uv.x>propCut.x&&uv.y>propCut.y)a=0.;
float edge=1.-smoothstep(.75,1.,a);c.g=min(c.g,mix(max(c.r,c.b)+.02,(c.r+c.b)*.5,edge));
c.rgb*=vec3(.96,.94,.91);gl_FragColor=vec4(c.rgb*a,a);}`;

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
  const u = Object.fromEntries(['image', 'band', 'propCut', 'propOn', 'keyOn', 'place'].map(name => [name, gl.getUniformLocation(program, name)]));
  gl.uniform1i(u.image, 0);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return { gl, program, texture, buffer, u };
}

/** Ritar en videobild i duken. `place` är [x, y, b, h] normaliserat mot duken (y nedåt). */
function paint(state: Gl, video: HTMLVideoElement, place: number[], dealer: DealerDoc, key: boolean) {
  const { gl, u } = state;
  gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
  gl.uniform2f(u.band, dealer.chroma.threshold, dealer.chroma.softness);
  gl.uniform1f(u.keyOn, key ? 1 : 0);
  gl.uniform1f(u.propOn, dealer.chroma.propCut ? 1 : 0);
  gl.uniform2f(u.propCut, dealer.chroma.propCut?.x ?? 2, dealer.chroma.propCut?.y ?? 2);
  gl.uniform4f(u.place, place[0], place[1], place[2], place[3]);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
}

const waitFor = (target: EventTarget, name: string, ms = 10000) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => { cleanup(); reject(new Error(`${name} kom inte inom ${ms} ms`)); }, ms);
  const done = () => { cleanup(); resolve(); };
  const fail = () => { cleanup(); reject(new Error('Klippet kunde inte laddas')); };
  const cleanup = () => { clearTimeout(timer); target.removeEventListener(name, done); target.removeEventListener('error', fail); };
  target.addEventListener(name, done, { once: true }); target.addEventListener('error', fail, { once: true });
});
async function ensureLoaded(video: HTMLVideoElement, url: string) {
  if (video.dataset.src !== url) { video.dataset.src = url; video.src = url; video.load(); }
  if (video.readyState < 2) await waitFor(video, 'loadeddata');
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

type Props = {
  dealer: DealerDoc; placement: DealerPlacement; mode: 'live' | 'fixed';
  /** Fast tid: klippet och bildrutan som ska visas. */
  fixed?: { clip: DealerClip; frame: number; fullScene: boolean } | null;
  /** Hela scenens mått, för helscensklipp (entré och utgång). */
  sceneDims: [number, number]; paused?: boolean; preserveDrawingBuffer?: boolean;
};

export function DealerLayer({ dealer, placement, mode, fixed, sceneDims, paused = false, preserveDrawingBuffer = false }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), video = useRef<HTMLVideoElement>(null), gl = useRef<Gl | null>(null);
  const [status, setStatus] = useState('');
  const barrier = useBarrier();
  const fullScene = mode === 'fixed' && Boolean(fixed?.fullScene);
  const crop = Math.min(dealer.body.cropHeight, dealer.plane.height);
  // Duken täcker dealerplanet ned till beskärningen (Palma), eller hela scenen för helscen.
  const box = fullScene ? [0, 0, sceneDims[0], sceneDims[1]] : [placement.x, placement.y, placement.width, crop * placement.s];
  const pixels = [Math.max(2, Math.round(box[2] * (mode === 'live' ? .75 : 1))), Math.max(2, Math.round(box[3] * (mode === 'live' ? .75 : 1)))];

  useEffect(() => {
    const el = canvas.current!;
    try { gl.current = setup(el, preserveDrawingBuffer); if (!gl.current) setStatus('Dealern kräver WebGL.'); }
    catch (error) { setStatus(error instanceof Error ? error.message : 'Dealergrafiken stöds inte.'); }
    return () => { const state = gl.current; gl.current = null; if (state) { state.gl.deleteTexture(state.texture); state.gl.deleteBuffer(state.buffer); state.gl.deleteProgram(state.program); } };
  }, [preserveDrawingBuffer]);

  /** Var källbilden hamnar i duken, med klippassningen för just den bildrutan. */
  const placeFor = (clip: DealerClip | null, frame: number, v: HTMLVideoElement) => {
    if (fullScene) return [0, 0, 1, 1];
    const rect = dealerDrawRect(placement, clip, frame, v.videoWidth || dealer.plane.width, v.videoHeight || dealer.plane.height);
    return [(rect[0] - box[0]) / box[2], (rect[1] - box[1]) / box[3], rect[2] / box[2], rect[3] / box[3]];
  };

  // Fast tid: seeka och rita exakt bildruta; barriären väntar in det.
  const fixedKey = mode === 'fixed' && fixed ? `${fixed.clip.path}#${fixed.frame}#${box.join(',')}` : '';
  useLayoutEffect(() => {
    if (mode !== 'fixed' || !fixed) return;
    const v = video.current!, url = mediaUrl(fixed.clip.path);
    const job = (async () => {
      v.pause();
      await ensureLoaded(v, url);
      await seekFrame(v, fixed.frame, dealer.plane.fps);
      if (!gl.current) throw new Error('Ingen WebGL för dealern');
      paint(gl.current, v, placeFor(fixed.clip, fixed.frame, v), dealer, !fixed.fullScene);
      setStatus('');
    })();
    job.catch(error => setStatus(error instanceof Error ? error.message : 'Dealerklippet kunde inte visas.'));
    barrier?.track('dealer', job);
    // placeFor läser placement och box, som ingår i fixedKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixedKey, mode]);

  // Live: loopa facket idle.ready/ (alla klipp i tur och ordning).
  const idle = dealer.clips.filter(clip => clip.slot === 'idle.ready/');
  const idleKey = idle.map(clip => clip.path).join('|');
  const live = useRef({ index: 0, placement, box });
  live.current.placement = placement; live.current.box = box;
  useEffect(() => {
    if (mode !== 'live') return;
    const v = video.current!;
    if (!idle.length) { setStatus('Dealern har inget klipp i facket idle.ready/.'); return; }
    let alive = true, handle = 0;
    const clipNow = () => idle[live.current.index % idle.length];
    const draw = (mediaTime: number) => {
      const clip = clipNow(), frame = clip.sourceFit ? sourceFitFrame(clip.sourceFit, mediaTime) : Math.round(mediaTime * dealer.plane.fps);
      if (gl.current && v.readyState >= 2) paint(gl.current, v, placeFor(clip, frame, v), dealer, true);
    };
    const queue = () => {
      if (!alive) return;
      if (typeof v.requestVideoFrameCallback === 'function') handle = v.requestVideoFrameCallback((_, meta) => { draw(meta.mediaTime); queue(); });
      else handle = window.setTimeout(() => { draw(v.currentTime); queue(); }, 1000 / dealer.plane.fps);
    };
    const start = async () => {
      try {
        v.loop = idle.length === 1;
        await ensureLoaded(v, mediaUrl(clipNow().path));
        draw(v.currentTime);
        if (!paused) await v.play();
        setStatus(''); queue();
      } catch { if (alive) setStatus('Dealerklippet kunde inte spelas. Kör npm run media:import.'); }
    };
    const ended = () => { live.current.index++; void start(); };
    v.addEventListener('ended', ended);
    void start();
    return () => {
      alive = false; v.removeEventListener('ended', ended); v.pause();
      if (typeof v.cancelVideoFrameCallback === 'function') v.cancelVideoFrameCallback(handle); else clearTimeout(handle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, idleKey, paused, dealer]);
  // Live och flyttad dealer: rita om senaste bild på nya stället.
  useEffect(() => {
    if (mode !== 'live') return;
    const v = video.current!, clip = idle[live.current.index % Math.max(1, idle.length)];
    if (gl.current && v.readyState >= 2 && clip) paint(gl.current, v, placeFor(clip, Math.round(v.currentTime * dealer.plane.fps), v), dealer, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box.join(','), pixels.join(',')]);

  return <foreignObject x={box[0]} y={box[1]} width={box[2]} height={box[3]} pointerEvents="none" data-layer="dealer" data-full-scene={fullScene || undefined}>
    <div className="vs-dealer">
      <video ref={video} muted playsInline preload="auto" crossOrigin="anonymous" hidden aria-hidden="true" />
      <canvas ref={canvas} width={pixels[0]} height={pixels[1]} aria-label={`${dealer.label ?? dealer.id}, filmad dealer`} />
      {status && <span className="vs-layer-status" role="status">{status}</span>}
    </div>
  </foreignObject>;
}
