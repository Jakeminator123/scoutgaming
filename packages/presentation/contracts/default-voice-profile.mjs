// Non-secret standard voice for generated chat speech when no dealer voice is
// stored. Admin also offers it as the selectable voice "Astrid · Victoria".
// Recorded takes keep their own embedded audio and are never silently regenerated.
export const DEFAULT_VOICE_PROFILE = Object.freeze({
  name: 'Victoria',
  provider: 'cartesia',
  modelId: 'sonic-3.5',
  voiceId: 'dc30854e-e398-4579-9dc8-16f6cb2c19b9',
});
