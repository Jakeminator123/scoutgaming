import { playLocalFilm } from './local-film-player.mjs';
import { createVerifiedVideoBuffer } from './verified-video-buffer.mjs';

// Plays the dealer's exact local films (playLocalClip) and keeps the next step's
// and idle film's verified bytes ready beside the one on screen.
export class PerformancePlayer {
  constructor({host}) {
    this.host=host;
  }
  // onDownloadProgress({received,total}) reports verified-buffer bytes while the
  // exact file loads, also when a prepared lookahead already started it.
  async playLocalClip(take, { signal, onDownloadProgress, ...options } = {}) {
    signal?.throwIfAborted();
    const started = performance.now(), idleSlot = this.idlePrepared?.key === take.media.sha256 ? this.idlePrepared : null;
    // The next idle film's element, made ready while the previous one played: no new element at the seam.
    // Any other film takes the step slot as before and frees the idle one.
    let slot = idleSlot;
    if (idleSlot) this.idlePrepared = null;
    else { this.cancelIdlePreparation(); slot = this.localPrepared; this.localPrepared = null; }
    let lease, video, unobserve = () => {};
    const prepared = slot?.key === take.media.sha256;
    const abortPrepared = () => slot?.cancel();
    if (prepared) signal?.addEventListener('abort', abortPrepared, { once: true });
    try {
      const buffer = this.localBuffer ??= createVerifiedVideoBuffer();
      if (prepared) { unobserve = buffer.observe?.(take.media.sha256, onDownloadProgress) ?? unobserve; lease = await slot.job; video = slot.video; }
      else { slot?.cancel(); lease = await buffer.acquire(take.media, signal, { onProgress: onDownloadProgress }); }
      unobserve();
      signal?.throwIfAborted();
      const mediaReadyMs = performance.now() - started;
      return await playLocalFilm({ host: this.host, src: lease.src, video, signal, ...options,
        onReceipt: event => options.onReceipt?.({ ...event, elapsedMs: Math.round(performance.now() - started),
          mediaReadyMs: Math.round(mediaReadyMs), preloadHit: !!prepared, cacheHit: lease.cached }) });
    } finally {
      unobserve(); signal?.removeEventListener('abort', abortPrepared);
      if (prepared) slot.cancel(); else lease?.release();
    }
  }
  // K04 F5b: downloads and verifies an exact file into the shared buffer ahead of its step. No video element
  // decodes or shows it; the step's prepared slot or playLocalClip later reads the same verified bytes.
  async warmLocalClip(take, signal) {
    const lease = await (this.localBuffer ??= createVerifiedVideoBuffer()).acquire(take.media, signal);
    lease.release();
  }
  // A step's file goes before the idle: preparing it frees the idle element, so at most one hidden element
  // decodes beside the film on screen (two decoders on a phone, as with the step slot alone).
  prepareLocalClip(take) {
    if (this.localPrepared?.key === take.media.sha256) return;
    this.cancelLocalPreparation(); this.cancelIdlePreparation();
    this.localPrepared = this.preparedSlot(take, 'localPrepared');
  }
  // The next idle film, while the current one plays (K app.js:152-163). Refused while a step is prepared;
  // true when this exact file has the idle slot.
  prepareIdleClip(take) {
    if (this.localPrepared) return false;
    if (this.idlePrepared?.key === take.media.sha256) return true;
    this.cancelIdlePreparation();
    this.idlePrepared = this.preparedSlot(take, 'idlePrepared');
    return true;
  }
  // The idle slot holds this file, verified, and its element can play on (HAVE_FUTURE_DATA, K app.js:237-239).
  idleClipReady(sha256) {
    const slot = this.idlePrepared;
    return slot?.key === sha256 && slot.loaded === true && slot.video.readyState >= 3;
  }
  preparedSlot(take, field) {
    const controller = new AbortController(), video = document.createElement('video');
    video.preload = 'auto'; video.muted = true; video.playsInline = true;
    let lease;
    const slot = { key: take.media.sha256, video, loaded: false,
      cancel: () => { controller.abort(); video.pause(); video.removeAttribute('src'); video.load(); lease?.release(); } };
    slot.job = (this.localBuffer ??= createVerifiedVideoBuffer()).acquire(take.media, controller.signal).then(value => {
      lease = value;
      if (controller.signal.aborted) { lease.release(); throw new DOMException('Preparation replaced', 'AbortError'); }
      video.src = lease.src; video.load(); slot.loaded = true; return lease;
    });
    void slot.job.catch(() => { if (this[field] === slot) this[field] = null; slot.cancel(); });
    return slot;
  }
  cancelLocalPreparation() {
    this.localPrepared?.cancel(); this.localPrepared = null;
  }
  cancelIdlePreparation() {
    this.idlePrepared?.cancel(); this.idlePrepared = null;
  }
  dispose() { this.cancelLocalPreparation(); this.cancelIdlePreparation(); this.localBuffer?.close(); }
}
