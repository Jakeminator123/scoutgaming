import type { DealerVoiceDraft } from '../../../../packages/presentation/contracts/dealer-voice-catalog.mjs';
import type { StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import type { VideoInventory, createStudioClient } from '../../client/admin/lib/connected-studio.mjs';

export const VOICE_PATH: string;
export const LANGUAGES: readonly (readonly [string, string])[];
export function voiceFormStart(dealer: StudioProject['dealers'][number] | null | undefined): DealerVoiceDraft;
export function voiceFormProblem(draft: DealerVoiceDraft | null | undefined): string;
export function voiceFromForm(draft: DealerVoiceDraft): unknown;
export function voiceErrorText(code: string, draft: DealerVoiceDraft): string;
export function postDealerVoice(body: { dealerId: string; expectedRevision: string; voice: unknown }, fetchImpl?: typeof fetch): Promise<StudioProject>;
export function saveVoice(input: { project: StudioProject; inventory: VideoInventory; dealerId: string; voice: { provider: string } & Record<string, unknown>;
  refresh?: () => Promise<StudioProject | null>; client: Pick<ReturnType<typeof createStudioClient>, 'save'>; fetchImpl?: typeof fetch }): Promise<StudioProject>;
