import { SpeechStreamPlayer } from '../../../packages/presentation/runtime/speech-stream-client.mjs';
import {createLayerComposition} from '../../../packages/presentation/runtime/presentation-composition.mjs';
import {effectiveDealerCompositing} from '../../../packages/presentation/contracts/dealer-compositing.mjs';
import { playMovingSpeech } from '../../../packages/presentation/runtime/moving-speech-player.mjs';

function speechRenderer(mount, prepareRendering, renderFrame) {
  if (typeof prepareRendering === 'function' && typeof renderFrame === 'function') return {prepareRendering,renderFrame,close(){}};
  if (prepareRendering || renderFrame) throw Error('Dealer background removal unavailable');
  // Native and legacy speech callers use the same compositor even when they
  // have no independently configured room planes. Media/audio ownership stays
  // with this player; this adapter only draws the presented video frame.
  const composition=createLayerComposition({documentElement:document.documentElement,defaultView:document.defaultView,
    querySelector:()=>mount,createElement:tag=>document.createElement(tag)},null);
  if (!composition) throw Error('Dealer background removal unavailable');
  return {prepareRendering:value=>composition.prepareClip(value),renderFrame:video=>composition.renderFrame(video),close:()=>composition.close()};
}

const abortError = () => new DOMException('Speech cancelled', 'AbortError');
const sha256 = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
const abortable = (pending, signal) => new Promise((resolve, reject) => {
  const stop = () => reject(abortError());
  signal.addEventListener('abort', stop, { once: true });
  Promise.resolve(pending).then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  if (signal.aborted) stop();
});

/** A live preview has text/session provenance, not final audio/video hashes. */
export async function validateGeneratedSpeechStream(value, { exactText, dealerId, requestId, now = Date.now() } = {}) {
  const keys = ['schemaVersion', 'kind', 'id', 'requestId', 'dealerId', 'exactText', 'textSha256', 'reviewStatus', 'url', 'ticket', 'expiresAt',
    'profileRevision', 'imageSha256', 'compositing'];
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length
    || keys.some(key => !Object.hasOwn(value, key))) throw new Error('invalid_speech_stream_descriptor');
  const speech = { ...value };
  if (speech.schemaVersion !== 2 || speech.kind !== 'generated-speech-stream' || !/^[a-f0-9]{32}$/.test(speech.id)
    || typeof speech.requestId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(speech.requestId)
    || (requestId !== undefined && speech.requestId !== requestId) || !/^[a-z][a-z0-9-]{0,63}$/.test(speech.dealerId) || !/^[a-f0-9]{64}$/.test(speech.profileRevision) || !/^[a-f0-9]{64}$/.test(speech.imageSha256) || speech.dealerId !== dealerId
    || typeof exactText !== 'string' || !exactText || exactText.length > 500 || exactText !== exactText.trim()
    || /[\u0000-\u001f\u007f-\u009f]/.test(exactText) || speech.exactText !== exactText || !/^[a-f0-9]{64}$/.test(speech.textSha256)
    || speech.reviewStatus !== 'pending' || speech.url !== '/speech-stream' || typeof speech.ticket !== 'string'
    || speech.ticket.length > 4096 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(speech.ticket)
    || !Number.isSafeInteger(speech.expiresAt) || speech.expiresAt <= now || speech.expiresAt > now + 60000) throw new Error('invalid_speech_stream_descriptor');
  if(speech.compositing!==null){
    const c=speech.compositing;
    if(!c||Object.keys(c).sort().join(',')!=='despill,mode,softness,threshold'||c.mode!=='green-screen'
      ||!Number.isFinite(c.threshold)||c.threshold<0||c.threshold>1||!Number.isFinite(c.softness)||c.softness<=0||c.softness>1
      ||!Number.isFinite(c.despill)||c.despill<0||c.despill>1)throw new Error('invalid_speech_stream_compositing');
    speech.compositing=Object.freeze({...speech.compositing});
  }
  let claims;
  try { claims = JSON.parse(atob(speech.ticket.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))); }
  catch { throw new Error('invalid_speech_stream_ticket'); }
  // Only the server verifies the signature and cookie owner. The browser also
  // rejects an accidentally substituted ticket before any paid work starts.
  if (claims.sessionId !== speech.id || claims.exp !== speech.expiresAt) throw new Error('speech_stream_ticket_mismatch');
  if (await sha256(new TextEncoder().encode(exactText)) !== speech.textSha256) throw new Error('speech_stream_text_hash_mismatch');
  return Object.freeze(speech);
}

async function playGeneratedSpeechStream(value, { exactText, dealerId, requestId, mount, signal,
  beforeStart = async () => {}, onStart = () => {}, onFirstFrame = () => {}, onReceipt = () => {}, streamObserver, prepareRendering, renderFrame } = {}) {
  if (!mount || signal?.aborted) throw abortError();
  const controller = new AbortController();
  const abort = () => controller.abort(); signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 45000);
  let player, surface, video, renderHandle, renderKind, renderer, started = false, completed = false;
  try {
    const speech = await validateGeneratedSpeechStream(value, { exactText, dealerId, requestId });
    // Admission starts TTS/GPU work. Revalidate the shared queue/pose before
    // opening the socket, then again immediately before its first play().
    await abortable(Promise.resolve().then(beforeStart), controller.signal);
    renderer=speechRenderer(mount,prepareRendering,renderFrame);
    await abortable(Promise.resolve().then(()=>renderer.prepareRendering(effectiveDealerCompositing(speech.compositing??undefined))),controller.signal);
    if (controller.signal.aborted) throw abortError();
    if (speech.expiresAt <= Date.now()) throw new Error('speech_stream_ticket_expired');
    surface = document.createElement('div'); surface.className = 'generated-speech-surface';
    surface.style.cssText = 'position:absolute;inset:0;z-index:var(--generated-speech-layer,25);background:#101618;overflow:hidden;pointer-events:none;';
    surface.style.visibility = 'hidden';
    video = document.createElement('video'); video.muted = false; video.playsInline = true; video.preload = 'auto';
    video.setAttribute('aria-label', dealerId + ' · strömmad läppsynk, labbprov');
    video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;';
    const label = document.createElement('span'); label.textContent = 'Strömmad läppsynk · labbprov · ej visuellt godkänt';
    label.style.cssText = 'position:absolute;top:var(--generated-speech-label-top,8px);left:8px;padding:5px 8px;background:#101618dd;color:#eee;font:11px sans-serif;';
    surface.append(video, label); mount.append(surface);
    // Draw each decoded frame with the same compositor as the published idle.
    // The video remains the single audio clock; no separately timed mouth layer.
    const draw = () => {
      if(controller.signal.aborted)return;
      try{
        if(renderer.renderFrame(video)!==true)throw Error('Dealer background removal unavailable');
        surface.style.background='transparent';video.style.opacity='0';
        {
          if(video.requestVideoFrameCallback){renderKind='video';renderHandle=video.requestVideoFrameCallback(draw);}
          else if(globalThis.requestAnimationFrame){renderKind='animation';renderHandle=requestAnimationFrame(draw);}
        }
      }catch(error){player.fail(error);}
    };
    player = new SpeechStreamPlayer(video, { signal: controller.signal, beforePlay: beforeStart,
      onBinary: streamObserver?.onBinary,
      onFirstFrame: info => { if (!controller.signal.aborted) {
        draw();if(controller.signal.aborted||player.stopped)return;
        surface.style.visibility = ''; onFirstFrame(); streamObserver?.onFrame?.({ info, video, surface, player });
      } },
      onStart: () => {
        started = true; onStart(exactText);
        onReceipt({ state: 'start', streamId: speech.id, requestId: speech.requestId, evidence: 'media-playing', reviewStatus: 'pending',
          timings: { ...player.timings } });
      },
    });
    streamObserver?.onPlayer?.({ player, video, surface });
    await player.connect(speech.url, speech.ticket);
    await player.done;
    completed = true;
  } finally {
    clearTimeout(timer); controller.abort(); signal?.removeEventListener('abort', abort);
    renderer?.close();
    if(renderHandle!==undefined){if(renderKind==='video')video?.cancelVideoFrameCallback?.(renderHandle);else globalThis.cancelAnimationFrame?.(renderHandle);}
    player?.abort(); surface?.remove();
    onReceipt({ state: completed ? 'end' : 'interrupted', streamId: value?.id, requestId: value?.requestId,
      evidence: 'media-lifecycle', started, reviewStatus: 'pending', timings: { ...player?.timings } });
  }
}

/** The caller owns the pose gate and single speech queue. This plays one
 * validated live stream, never a substitute recorded sentence. */
export async function playGeneratedSpeech(value, { exactText, dealerId, requestId, mount, signal, beforeStart = async () => {}, assertCurrent,
  onStart = () => {}, onFirstFrame = () => {}, onReceipt = () => {}, streamObserver, prepareRendering, renderFrame, setMovingSpeechLayer,
  onSequenceReady,onSequenceFrame,onSequenceEnd,onVoiceEnd } = {}) {
  if (value?.kind === 'moving-speech-stream') {
    return playMovingSpeech(value, { exactText, dealerId, requestId, signal, beforeStart, assertCurrent,
      onStart, onFirstFrame, onReceipt, prepareRendering, renderFrame, setMovingSpeechLayer,onSequenceReady,onSequenceFrame,onSequenceEnd,onVoiceEnd });
  }
  if (value?.kind === 'generated-speech-stream') {
    return playGeneratedSpeechStream(value, { exactText, dealerId, requestId, mount, signal, beforeStart, onStart, onFirstFrame, onReceipt, streamObserver, prepareRendering, renderFrame });
  }
  // The full-file lipsync package and its /api/generated-speech media were
  // retired on 2026-11-05; only live speech streams play here.
  throw new Error('unsupported_generated_speech');
}
