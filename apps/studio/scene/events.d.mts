export interface LoungeEvent {
  readonly id: string; readonly label: string; readonly family: string; readonly durationMs: number; readonly kind: string;
  readonly direction?: number; readonly scale?: number; readonly hat?: boolean; readonly coat?: boolean; readonly peek?: boolean;
  readonly wave?: boolean; readonly carry?: string; readonly count?: number; readonly depth?: number; readonly tone?: string; readonly text?: string;
}
export const LOUNGE_EVENTS: readonly LoungeEvent[];
export const EVENT_IDS: readonly string[];
export function eventById(id: string): LoungeEvent | null;
export const PACE_GAPS: Readonly<Record<'calm' | 'normal' | 'demo', readonly [number, number]>>;
export function cleanEventIds(values: unknown): string[];
export function nextAmbientEvent(allowed: string[], remaining?: string[], lastId?: string, random?: () => number): { id: string | null; remaining: string[] };
