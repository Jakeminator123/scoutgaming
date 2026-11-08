import type { StudioLane } from '../../../../packages/presentation/contracts/studio-model.mjs';

export type ClipPhase = 'idle' | 'deal' | 'reveal' | 'speak' | 'probe';
export type ClipMode = 'off' | 'rules' | 'random' | 'shadow' | 'active';
export type ClipChoice = ClipMode | 'mixed';
type WithOpenclaw = { openclaw?: Partial<Record<ClipPhase, string>> } | null | undefined;
export const CLIP_CHOICE_PHASES: readonly ('idle' | 'deal' | 'reveal' | 'speak')[];
export const CLIP_PHASES: readonly ClipPhase[];
export const PHASE_LABELS: Readonly<Record<ClipPhase, string>>;
export const CLIP_CHOICES: readonly { id: 'rules' | 'random' | 'shadow' | 'active'; label: string; about: string }[];
export const MODE_LABELS: Readonly<Record<ClipMode, string>>;
export const MIXED: 'mixed';
export function clipChoiceOf(lane: WithOpenclaw): ClipChoice;
export function clipChoiceLabel(choice: string): string;
export function withClipChoice(lane: StudioLane, mode: string): StudioLane;
export function phaseOptions(phase: ClipPhase, current?: string): [string, string][];
export function withPhaseMode(lane: StudioLane, phase: string, mode: string): StudioLane;
export function phaseSummary(lane: WithOpenclaw): string;
