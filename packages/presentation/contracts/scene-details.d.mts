export type SceneDetail = { kind: string; assetId: string; x: number; y: number; width: number; behind?: true };
export const DETAIL_KINDS: Readonly<Record<string, Readonly<{ label: string }>>>;
export function detailAssetIds(composition: { details?: SceneDetail[] } | null | undefined): string[];
export function detailsInDrawOrder<T extends { kind: string }>(rows: T[]): T[];
