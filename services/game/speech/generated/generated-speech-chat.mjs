// Recheck authoritative ownership and round both before paid generation and
// before publishing. A disconnected/model-stale request must never start GPU work.
// readStatus(stage) gets 'start' (before the model), 'answer' (before the text is published)
// or 'speech' (before and during paid speech work); a caller may read more cheaply per stage.
// Stillbildstal (streamed still-image speech) is paused (Jakob 2026-11-05). The code stays
// because dealers with their own speech profile use the same stream; flip this flag in a
// reviewed PR to resume it. While paused, the engine starts no still-image service: a still
// dealer answers text-only with a reason code, and moving speech is unaffected. The full-file
// job only ever served Astrid's built-in avatar and is removed.
export const STILL_IMAGE_SPEECH_PAUSED = true;

// One solo chat reply's speech path. Without the optional still-image provider a registered
// still dealer answers text-only with a reason code, never 503.
export function selectChatSpeechStream({ registeredSpeech, selected, acceptsSpeechStream, stillSpeechDisabled }) {
  const stream = typeof selected?.prepare === 'function' ? selected : null;
  if (registeredSpeech && !stream && stillSpeechDisabled) return { streamService: null, textOnlyReason: 'generated_speech_still_not_configured' };
  if (registeredSpeech && (!stream || acceptsSpeechStream !== true)) throw Object.assign(Error('generated_speech_stream_required'), { statusCode: 503 });
  return { streamService: registeredSpeech && acceptsSpeechStream === true ? stream : null, textOnlyReason: null };
}

export async function completeChatWithSpeech({ request, status, owner, playerId, readOwner, readStatus, signal, decide, streamService, textOnlyReason = null, onProgress = () => {}, onDecision = () => {}, onTiming = () => {} }) {
  const fresh = async (stage = 'speech') => {
    if (signal?.aborted) throw Object.assign(new Error('chat_cancelled'), { statusCode: 499 });
    if (!owner || await readOwner() !== owner) throw Object.assign(new Error('stale_chat_session'), { statusCode: 401 });
    await readStatus(stage);
    if (signal?.aborted) throw Object.assign(new Error('chat_cancelled'), { statusCode: 499 });
    if (!owner || await readOwner() !== owner) throw Object.assign(new Error('stale_chat_session'), { statusCode: 401 });
  };
  await fresh('start');
  // Prepared while the model answers. The still-image stream reads only voice permissions and the dealer
  // reference. Moving speech (7 Nov 2026) also admits and submits its GPU job here, without text, so the
  // cold start overlaps the model; every paid step still passes fresh(). The text is bound by prepare.
  // streamService exists only for a question that can get speech (acceptsSpeechStream, a registered profile and
  // a lane); the runtime itself skips the prewarm when drift is Off or another answer holds the dealer's GPU.
  const warmKey = { dealerId: status.dealerId, owner, requestId: request.requestId };
  const warming = typeof streamService?.prewarm === 'function'
    ? Promise.resolve().then(() => streamService.prewarm({ ...warmKey, playerId, signal, beforeCostly: () => fresh(), onTiming })).catch(() => {}) : null;
  let handedOver = false;
  try {
    onProgress('text');
    const textStarted = performance.now();
    let decision = await decide(request, status);
    onTiming('text_wait_ms', Math.round(performance.now() - textStarted));
    await fresh('answer');
    if (decision.kind === 'generatedText') onDecision(decision.exactText);
    if (streamService && decision.kind === 'generatedText') {
      onProgress('video-queue');
      // The freshness check runs beside the rest of the prewarm (10 Nov 2026, latency); prepare starts once both are
      // done. The prewarm never rejects; a failed check discards it below, as before.
      await Promise.all([warming, fresh()]);
      // From here prepare owns the prewarmed job: it adopts or cancels it.
      handedOver = true;
      const speechStream = await streamService.prepare({ requestId: request.requestId, text: decision.exactText, dealerId: status.dealerId, owner, playerId, signal, beforeCostly: () => fresh(), onTiming });
      try { await fresh(); } catch (error) { streamService.cancelOwner?.(owner); throw error; }
      decision = { ...decision, visualMode: 'generated-lipsync-stream-preview', speechStream };
    } else if (textOnlyReason && decision.kind === 'generatedText') decision = { ...decision, speech: 'text-only', reason: textOnlyReason };
    onProgress('ready');
    return decision;
  } finally {
    // Silence, an empty or refused answer, a stale round or a failed check: the prewarmed job stops at once.
    // Once now (aborts an admission in flight) and once when the prewarm settles (it may not have registered yet).
    if (warming && !handedOver) {
      const discard = () => Promise.resolve().then(() => streamService.discardPrewarm?.(warmKey)).catch(() => {});
      void discard(); void warming.then(discard);
    }
  }
}
