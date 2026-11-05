// Typer för lib/clipmap/switch-dealer.mjs. Bara typer; ingen körbar kod.
import type { SequenceStep, TimelineWarning } from './timeline.mjs';

type DealerLike = { id?: string; label?: string; clips: Array<{ slot: string; path: string; [key: string]: unknown }> };
/** Sekvensen mappad per fack till nya dealern; `missingSlots` saknas hos den och ger en samlad varning. */
export function switchDealerSequence(
  sequence: SequenceStep[] | null | undefined,
  fromDealer: DealerLike | null | undefined,
  toDealer: DealerLike | null | undefined,
): { sequence: SequenceStep[]; missingSlots: string[]; warning: (TimelineWarning & { code: 'dealer-switch-missing' }) | null };
