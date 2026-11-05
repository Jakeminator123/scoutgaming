export type StudioCheckStatus = 'passed' | 'failed' | 'unverified';
export const studioVersionStatus: Readonly<{ id: 'candidate'; label: string; detail: string }>;
export const studioCheckLabels: Readonly<Record<StudioCheckStatus, Readonly<{ label: string; tone: 'ok' | 'danger' | 'warn' }>>>;
export function studioCheckSummary(reports: Record<string, { status: StudioCheckStatus }> | null | undefined): { status: StudioCheckStatus; label: string; tone: 'ok' | 'danger' | 'warn' };
