// Typer för lib/export/jobs.mjs. Bara typer; ingen körbar kod.
export type ExportView = 'desktop' | 'mobile';
export type ExportRequest = { scene: string; view: ExportView | null; from: string | null; to: string | null; half: boolean; lobbyMedia: boolean; environmentStill: number | null };
export type ExportProbe = {
  format: { name: string | null; durationSec: number | null; size: number | null };
  video: { codec: string; profile: string | null; pixFmt: string; width: number; height: number; fps: number | null; frames: number | null; colorSpace: string | null; colorRange: string | null } | null;
  audio: { codec: string; sampleRate: number | null; channels: number | null; durationSec: number | null } | null;
};
export type ExportJobResult = {
  video: { mp4: string | null; json: string | null; frames: number; probe: ExportProbe; timing: Record<string, unknown>; warnings: string[] } | null;
  lobbyMedia: { still: string | null; loop: string | null; record: string | null; crop: { x: number; y: number; size: number }; measure: { ok: boolean; crown: number | null; neckX: number | null }; warnings: string[] } | null;
  environment: { files: Array<{ file: string; width: number; height: number }>; atMs: number; contract: string } | null;
};
export type ExportJob = {
  id: string; status: 'running' | 'done' | 'failed'; request: ExportRequest; startedAt: string; finishedAt: string | null;
  phase: string; frame: number; frames: number | null; etaMs: number | null; elapsedMs: number;
  result: ExportJobResult | null; error: string | null; log: string[];
};
export type ExportSummary = {
  id: string; mp4: string; json: string; size: number; scene: string | null; label: string | null; view: ExportView | null;
  frames: number | null; from: number | null; to: number | null; total: number | null; partial: boolean; half: boolean;
  width: number | null; height: number | null; durationMs: number | null; hasAudio: boolean; createdAt: string | null;
  totalMs: number | null; head: string | null; warnings: number;
};
export type LobbyMediaSummary = {
  dealerId: string; createdAt: string | null; still: string; loop: string; record: string;
  source: { slot: string; path: string; sha256: string; declaredSha256: string | null; matches: boolean | null } | null;
  crop: { x: number; y: number; size: number } | null; measure: { ok: boolean; crown: number | null; neckX: number | null } | null;
  loopVideo: { fps: number; frames: number; durationMs: number; hasAudio: false } | null; warnings: string[];
};

export const JOB_ID: RegExp;
export function validateExportRequest(body: unknown): ExportRequest;
export function exportCommand(request: ExportRequest, options: { port: number | string }): string[];
export function newExportJobId(now?: Date, random?: () => string): string;
export function startExportJob(options: { root: string; request: ExportRequest; port: number | string; now?: Date; spawnImpl?: unknown; script?: string | null }): Promise<ExportJob>;
export function getExportJob(root: string, id: string): Promise<ExportJob>;
export function currentExportJob(): ExportJob | null;
export function listExports(root: string, options?: { limit?: number }): Promise<ExportSummary[]>;
export function listLobbyMedia(root: string): Promise<LobbyMediaSummary[]>;
