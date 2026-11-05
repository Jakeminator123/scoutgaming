// Typer för lib/clipmap/slots.mjs. Bara typer; ingen körbar kod.
export type Pose = 'VILA' | 'REDO';
export type Poses = { start: Pose; end: Pose };
export type SlotKind = 'idle' | 'shoe' | 'deal' | 'reveal' | 'speech' | 'scene';
export type Variant = 'base' | 'i' | 'v' | 'iv';
export type ClipMode = 'tal' | 'tyst gest' | 'helscen' | 'vila' | 'handling';
export type Slot = Readonly<{
  id: string; eventId: string; situation: string; sourceType: string; kind: SlotKind; label: string;
  seat: number | 'dealer' | null; poses: Readonly<Poses> | null; variants: readonly Variant[];
  speech: boolean; fullScene: boolean; requiredSpeech: boolean; speechText: string | null;
}>;
export type ClipLike = { slot: string; poses?: Poses | null; variant?: Variant | null; hasAudio?: boolean | null };

export const CLIPMAP_FPS: 24;
export const POSES: readonly Pose[];
export const CLIP_POSE_VARIANTS: Readonly<Record<Variant, Readonly<{ start: Pose; end: Pose; label: string }>>>;
export const SLOT_KINDS: readonly SlotKind[];
export const SLOTS: readonly Slot[];
export const SLOT_IDS: readonly string[];
export function slotById(id: unknown): Slot | null;
export function isKnownSlot(id: unknown): boolean;
export function isSpeechSlot(id: unknown): boolean;
export function isFullSceneSlot(id: unknown): boolean;
export function slotLabel(id: unknown): string;
export function seatSlot(seat: number): string | null;
export function slotPoses(slotId: string, variant?: Variant | null): Poses | null;
export function clipPoses(clip: ClipLike | null | undefined): Poses | null;
export function clipMode(clip: ClipLike | null | undefined): ClipMode | null;
export function slotVariant(slotId: string, poses: Poses | null): Variant | null;
export function productVariantForPoses(poses: Poses | null): Variant | null;
export function variantPoses(variant: Variant): Poses | null;
export function slotForFilename(name: string, options?: { path?: string; type?: string }): {
  slotId: string | null; slotIds: string[]; kind: SlotKind | null; poses: Poses | null; variant: Variant | null;
  explicitPose: boolean; language: string | null; take: number | null;
};
