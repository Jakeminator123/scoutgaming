import type { BackgroundDoc, ChairDoc, DealerDoc, Layout, TableDoc } from '../lib/coordinates/types.mjs';
import type { DealerKeyframes } from '../lib/runway/recipes.mjs';
import type { Variant } from '../lib/clipmap/slots.mjs';

export type DockSelection = 'background' | 'table' | 'chair' | 'dealer';
export type DockPanelProps = {
  recipeId: string; references: Record<string, string[]>; slot?: string; target?: string;
  tableId?: string; dealerId?: string; view?: Layout; variant?: string;
  poseImages?: { VILA: string | null; REDO: string | null };
};
export type DockNote = { tone: 'warn' | 'info'; text: string };
export type DockContext = {
  kind: DockSelection; title: string; detail: string; recipeId: string; keyframes: DealerKeyframes | null;
  notes: DockNote[]; props: DockPanelProps; slot?: string; variant?: string;
};
export function seatTarget(seat: number | null, seatCount: number): string | null;
export function dealerSlotFor(input: { block?: { slot: string } | null; seat?: number | null; seatCount?: number }): { slot: string | null; target: string | null; source: 'block' | 'seat' | 'block-and-seat' | null };
export function dockContext(input: {
  selection: DockSelection; layout?: Layout; background?: BackgroundDoc | null; table?: TableDoc | null; chair?: ChairDoc | null; dealer?: DealerDoc | null;
  block?: { slot: string; variant?: Variant | null; label?: string } | null; seat?: number | null; bgMode?: 'image' | 'loop'; dealerMethod?: 'v2v' | 'i2v';
}): DockContext;
