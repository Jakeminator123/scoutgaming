// Får presentationen visas efter en återanslutning? Servern och webbläsaren frågar samma funktion.
// En presentation hör till exakt det sparade läget. Läget visas därför först, och den som anropar minns vad som är visat.
import type { Presentation } from './handelser.ts';
import type { Bordslage } from './lage.ts';

export function reconnectPresentation(
  lage: Pick<Bordslage, 'roomId' | 'presentationVer'> | null, presentation: Presentation | null, { appliedVer = 0 }: { appliedVer?: number } = {},
): { apply: true; presentation: Presentation } | { apply: false; reason: string } {
  if (!lage || !Number.isSafeInteger(lage.presentationVer)) return { apply: false, reason: 'snapshot_without_presentation_version' };
  if (!presentation) return { apply: false, reason: lage.presentationVer === 0 ? 'none' : 'stale_presentation' };
  if (presentation.roomId !== lage.roomId) throw new Error('Presentationen hör till ett annat bord');
  if (presentation.ver < lage.presentationVer) return { apply: false, reason: 'stale_presentation' };
  if (presentation.ver > lage.presentationVer) return { apply: false, reason: 'stale_snapshot' };
  if (presentation.ver <= appliedVer) return { apply: false, reason: 'already_applied' };
  return { apply: true, presentation };
}
