import type { StudioProject } from '../../../../../packages/presentation/contracts/studio-model.mjs';
import type { VideoInventory } from './connected-studio.mjs';
import type { DeletionPlan, LifecycleVideo } from './studio-lifecycle.mjs';

export type ActionPlan = {
  kind: string; title: string; summary: string; items: string[];
  error?: string; confirmLabel?: string; cancelLabel: string; busyLabel: string;
};
export type ClipArchivePlan = ActionPlan & { kind: 'archive'|'restore'; ids: string[]; names: string[]; uses: string[]; blocker: string; error: string };
export type ClipDeletePlan = ActionPlan & { kind: 'delete'; allowed: boolean; reason: string; error: string };

export function clipArchivePlan(input: { project: StudioProject; inventory: VideoInventory; dealerId: string; ids: string[]; archived?: boolean }): ClipArchivePlan;
export function clipDeletePlan(input: { video: LifecycleVideo|undefined; eligibility?: DeletionPlan }): ClipDeletePlan;
