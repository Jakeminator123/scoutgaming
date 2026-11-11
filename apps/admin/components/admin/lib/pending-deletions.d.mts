export type PendingMaterial = { id: string; name: string; role: string; requestedAt: string; waitingFor?: string[]; holders?: string[] };
export type CleanupReport = { materials: PendingMaterial[]; clips: number };
export declare const CLEANUP_PATH: string;
export declare const CLEANUP_EVENT: string;
export declare const CLEANUP_INTERVAL_MS: number;
export declare function runCleanup(id?: string, fetchImpl?: typeof fetch): Promise<CleanupReport>;
export declare function pendingCount(report: CleanupReport | null | undefined): number;
export declare function waitingText(row: Partial<PendingMaterial> | null | undefined): string | null;
export declare function pendingSummary(materials: number, clips?: number): string;
