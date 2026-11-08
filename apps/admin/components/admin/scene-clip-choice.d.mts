import type { StudioLane } from '../../../../packages/presentation/contracts/studio-model.mjs';
import type { ClipPhase } from './scene-clip-choice-words.mjs';

export * from './scene-clip-choice-words.mjs';
export function withClipChoice(lane: StudioLane, mode: string): StudioLane;
export function phaseOptions(phase: ClipPhase, current?: string, lane?: StudioLane): [string, string][];
export function withPhaseMode(lane: StudioLane, phase: string, mode: string): StudioLane;
