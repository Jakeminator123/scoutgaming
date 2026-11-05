import type { Poses, Variant } from './slots.mjs';

export type UsedClip = {
  id: string; file: string; kind: 'dealer'; slot: string; path: string; clipIndex: number;
  variant: Variant | null; poses: Poses; sha256: string; frames: number; added: boolean;
  /** Bara för en reaktion i vilan: ett beteende, aldrig standardvila. */
  role?: 'variant'; behaviour?: true;
};
export function clipPlanFor(job: unknown): {
  recipe: { id: string }; slot: { id: string; label: string; variants: readonly Variant[] }; slotId: string; dealerId: string;
  variant: Variant | null; poses: Poses; name: string; role?: 'variant'; behaviour?: true;
};
export function useDealerClip(jobId: string, options?: {
  root?: string; workspace?: string; now?: () => Date; env?: Record<string, string | undefined>; storage?: import('../storage/index.mjs').SkapaStorage | null;
  measure?: (file: string) => Promise<{ sha256: string; size: number; width: number | null; height: number | null; video?: { fps: number; frames: number; durationMs: number; hasAudio: boolean } | null }>;
}): Promise<UsedClip>;
