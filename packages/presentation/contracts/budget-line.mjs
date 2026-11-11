// Smet slut (Jakob 11 Nov 2026): when the dealer's spoken answer at a shared table cannot be made because the speech
// budget is spent, the dealer says this recorded line instead and the answer stays text. It is a speech slot of its own
// (speak.other, speech-slot-bindings.mjs) that "Bygg tal" bakes with the dealer's voice (apps/admin/lib/tal-route.mjs),
// never one of the ten lines a round plays (NATIVE_ROOM_SPEECH_SLOTS), so a dealer without it publishes as before.
// The engine asks the room to play it (shared-room-chat.mjs) at most once per table and BUDGET_LINE_PAUSE_MS.
// Pure data, no imports.
export const BUDGET_LINE_ID = 'nofunds';
/** The line's exact text per language (recorded-line-texts.mjs). */
export const BUDGET_LINE_TEXTS = Object.freeze({
  sv: 'Sorry, smeten till RunPod är slut. Jag svarar i text så länge.',
  en: "Sorry, we're out of dough for RunPod. I'll answer in text for now.",
});
/** The speech failures that mean the money is spent: the dealer's cumulative budget and the day's ceiling for GPU speech
 * (postgres-speech-journal.mjs). Neither RunPod's account balance nor ElevenLabs' quota has a code of its own: the
 * engine sees both only as a failed request, so they never play the line. */
export const BUDGET_LINE_REASONS = Object.freeze(['generated_speech_total_budget_exhausted', 'generated_speech_daily_budget_exhausted']);
export const BUDGET_LINE_PAUSE_MS = 5 * 60 * 1000;
