export const BACKGROUND_AUDIO_MAX_BYTES:number;
export type BackgroundAudioFacts={durationMs:number;sampleRate:number;channels:number};
export function measureBackgroundAudio(input:Uint8Array):BackgroundAudioFacts;
