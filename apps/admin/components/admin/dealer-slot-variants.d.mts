import type { ClipSlot, VideoInventory } from './lib/admin-client.mjs';
import type { StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import type { SlotBank } from './dealer-slot.mjs';

export type VariantSelection = { rules: boolean; model: boolean; random: boolean };
export type VariantWay = { id: keyof VariantSelection; label: string; hint: string };
export const VARIANT_WAYS: readonly VariantWay[];
export const NEW_VARIANT_SELECTION: Readonly<VariantSelection>;
export const PRIORITY_LIMITS: Readonly<{ min: number; max: number }>;
export function variantWayText(selection: VariantSelection | null | undefined): string;
export type SlotVariantRow = { key: string; videoId: string; selection: VariantSelection; priority: number; triggerIds: string[] };
export type SlotVariants = { kind: 'line' | 'family' | 'none'; rows: SlotVariantRow[] };
export function slotVariants(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot | null, bank: SlotBank | null): SlotVariants;
export type TakeVariantState =
  | { kind: 'variant'; row: SlotVariantRow; text: string; variants: SlotVariants }
  | { kind: 'candidate' | 'standard' | 'bank' | 'none'; text: string; variants: SlotVariants };
export function takeVariantState(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot | null, takeId: string, bank: SlotBank | null): TakeVariantState;
export function withSlotVariant(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot, videoId: string, bank?: SlotBank | null): StudioProject;
export function withoutSlotVariant(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot, key: string): StudioProject;
export function withVariantPolicy(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot, key: string,
  patch: { selection?: VariantSelection; priority?: number; triggerIds?: string[] }): StudioProject;
export function variantConditions(project: StudioProject, row: SlotVariantRow): { id: string; label: string; checked: boolean; locked: boolean }[];
export function variantPhrase(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot, key: string): string;
export function withVariantPhrase(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot, key: string, phrase: string): StudioProject;
export type BaseLoopRow = { videoId: string; weight: number; durationMs: number; main: boolean };
export function baseLoops(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot | null): { available: boolean; rows: BaseLoopRow[]; max: number };
export function baseLoopBlocker(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot, videoId: string): string;
export function withBaseWeight(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot, videoId: string, weight: number): StudioProject;
export function withMainLoop(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot, videoId: string): StudioProject;
export function withoutBaseLoop(project: StudioProject, inventory: VideoInventory, dealerId: string, slot: ClipSlot, videoId: string): StudioProject;
export function withBaseLoop(input: { project: StudioProject; inventory: VideoInventory; dealerId: string; slot: ClipSlot; videoId: string; signal?: AbortSignal;
  readDuration?: (src: string, options?: { signal?: AbortSignal }) => Promise<number> }): Promise<StudioProject>;
export function variantErrorText(cause: unknown): string;
