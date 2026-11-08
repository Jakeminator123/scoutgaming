import type { ClipSlot, VideoInventory, createStudioClient } from '../../client/admin/lib/connected-studio.mjs';
import type { StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import type { IdleVariantUse } from '../../../../packages/presentation/runtime/idle-policy.mjs';

export type ClipRuleChoice = { id: IdleVariantUse; label: string; hint: string; blocked: string };
export type ClipRateId = 'often' | 'sometimes' | 'rarely';
export type ClipRuleState =
  | { kind: 'none' | 'base'; text: string }
  | { kind: 'variant' | 'outside'; use: IdleVariantUse | ''; rate: ClipRateId | ''; everyMs: number; event: string; description: string; phrase: string;
    phraseBlocked: string; sequence: boolean; choices: ClipRuleChoice[]; text: string };
export type ClipRuleChange = { use: IdleVariantUse; rate?: ClipRateId; event?: string; description?: string; phrase?: string };

export const CHAT_PHRASE_MAX: number;
export const IDLE_DESCRIPTION_MAX: number;
export const CLIP_RULES: readonly { id: IdleVariantUse; label: string; hint: string }[];
export const CLIP_RATES: readonly { id: ClipRateId; label: string; everyMs: number }[];
export const CLIP_EVENTS: readonly { id: string; label: string }[];
export function everyText(ms: number): string;
export function clipSchedule(rateId: ClipRateId): { averageEveryMs: number; jitterMs: number; cooldownMs: number; maxPerMinute: number };
export function clipEventWord(eventId: string): string;
export function clipRuleState(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot | null, videoId: string | undefined): ClipRuleState;
export function clipRuleErrorText(cause: unknown): string;
export function clipRuleChange(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot, videoId: string, change: ClipRuleChange,
  options?: { durationMs?: number }): StudioProject;
export function saveClipRule(input: { client: ReturnType<typeof createStudioClient>; project: StudioProject; inventory: VideoInventory; dealerId: string; slot: ClipSlot;
  videoId: string; change: ClipRuleChange; signal?: AbortSignal; readDuration?: (src: string, options?: { signal?: AbortSignal }) => Promise<number> }): Promise<StudioProject>;
export function runClipRuleSave(input: { client: ReturnType<typeof createStudioClient>; project: StudioProject; inventory: VideoInventory; dealerId: string; slot: ClipSlot;
  videoId: string; change: ClipRuleChange; hold: () => () => void; onProject: (project: StudioProject) => void;
  readDuration?: (src: string, options?: { signal?: AbortSignal }) => Promise<number> }): Promise<{ pick: IdleVariantUse | ''; error: unknown }>;
