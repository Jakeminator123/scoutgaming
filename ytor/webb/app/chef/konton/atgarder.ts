// Ren kod: vad chefen kan göra med ett spelarkonto i varje läge, och orsaken. Databasen prövar bytet igen.
import type { Spelarstatus } from '@scout/grund-planbok/konto';
import { andra } from '../../../texter/chef/konton.ts';

/** lage är läget efteråt. */
export type Atgard = { lage: Spelarstatus; knapp: string; rubrik: string; foljder: readonly string[] };

/** Ett stängt konto öppnas aldrig igen, så det har ingen åtgärd. */
const TILL: Readonly<Record<Spelarstatus, readonly Spelarstatus[]>> = { active: ['blocked', 'closed'], blocked: ['active', 'closed'], closed: [] };
export const LANGSTA_ORSAK = 500;

export function atgarder(status: Spelarstatus): readonly Atgard[] {
  return TILL[status].map((lage) => ({ lage, ...andra[lage] }));
}

/** Orsaken så som den sparas: ett styrtecken blir ett blanksteg, för databasen tar inte emot alla. null: tom eller över 500 tecken. */
export function lasOrsak(text: string): string | null {
  const orsak = text.replace(/\p{Cc}/gu, ' ').trim();
  return orsak === '' || orsak.length > LANGSTA_ORSAK ? null : orsak;
}
