export const SPEECH_TRIAL_URL: string;
export const SPEECH_TRIAL_LIMIT: number;
export const SPEECH_TRIAL_TEXT_MAX: number;
export type SpeechTrialRoom = { operatorSlug: string; roomId: string; name: string };
export type SpeechTrialMetrics = { modelMs: number | null; prepareMs: number; warmHit: boolean; workerReadyMs: number | null; ttsFirstByteMs: number | null };
export type SpeechTrialResult = { type: 'result'; trialId: string; requestId: string; dealerId: string; exactText: string;
  speechStream: Record<string, unknown>; metrics: SpeechTrialMetrics; reservedUsd: number; remaining: number };
export type SpeechTrialFrame = { type: 'accepted'; trialId: string; remaining: number } | { type: 'progress'; stage: string } | { type: 'preview'; exactText: string };
export function speechTrialErrorText(code: unknown): string;
export class SpeechTrialError extends Error { code: string; constructor(code: string); }
export function startSpeechTrial(input: { dealerId: string; mode: 'ask' | 'say'; text: string; room: SpeechTrialRoom },
  options?: { signal?: AbortSignal; fetchImpl?: typeof fetch; onFrame?: (frame: SpeechTrialFrame) => void }): Promise<SpeechTrialResult>;
export function endSpeechTrial(trialId: string | null | undefined, options?: { fetchImpl?: typeof fetch }): Promise<{ ended: boolean; remaining: number } | null>;
export function createFrameMeter(now?: () => number): { frame(index: number | undefined): void; summary(): { shown: number; dropped: number; fps: number | null } };
export function speechTrialMetricsLine(values?: { modelMs?: number | null; startMs?: number | null; fps?: number | null; dropped?: number | null }): string;
export function speechTrialCost(usd: number): string;
