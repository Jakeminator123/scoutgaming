import type { StudioProject } from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import type { Catalog, VideoEntry, VideoInventory } from '../admin-client.mjs';
export type LifecycleVideo = VideoEntry & { sha256?: string; revision?: string; dealer?: string; bindingScope?: string; deletion?: { state: 'pending'|'deleted'; requestedAt: string } };
export type LifecycleBank = { dealer: StudioProject['dealers'][number]; archived: boolean; deletionPending: boolean; videos: LifecycleVideo[]; compositions: NonNullable<StudioProject['lanes']>; rooms: Catalog['administration']['rooms'] };
export function lifecycleBank(project: StudioProject, inventory: VideoInventory, catalog: Catalog, dealerId: string): LifecycleBank|null;
export function lifecycleClipReferences(project: StudioProject, videoId: string, options?: { includeArchive?: boolean }): { kind: string; label: string }[];
export function lifecycleMessage(cause: unknown): string;
