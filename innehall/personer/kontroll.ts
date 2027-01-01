// Prövar det som någon skriver om en person. Ren kod, så att skärmen kan pröva samma sak före servern.
// Svaret säger bara om värdet duger, aldrig vad det var.
import { SAMTYCKEN, type Samtycke } from './format.ts';

/** Samma tal som spärren på persons.label. */
const LANGSTA_NAMN = 120;
/** Samma former som spärrarna på text_version och how (062). */
const TEXTVERSION = /^[a-z0-9][a-z0-9._-]{0,39}$/;
const SATT = /^[a-z][a-z0-9-]{0,39}$/;

/** Namnet som en raderad dealer får, samma som studio.erase_person sätter. Med läget retired är det märket på att den är raderad. */
export const RADERAD_DEALER = 'Raderad dealer';

/**
 * Namnet som det sparas och jämförs: utan blanksteg i ändarna och med ett blanksteg mellan orden. null när det inte duger.
 * Osynliga tecken nekas, för den som raderar ska kunna skriva namnet en gång till.
 */
export function renatNamn(varde: unknown): string | null {
  if (typeof varde !== 'string' || !varde.isWellFormed()) return null;
  const namn = varde.normalize('NFC').replace(/\s+/gu, ' ').trim();
  const langd = [...namn].length;
  return langd < 1 || langd > LANGSTA_NAMN || /[\p{Cc}\p{Cf}]/u.test(namn) ? null : namn;
}

export const arSamtycke = (varde: unknown): varde is Samtycke => (SAMTYCKEN as readonly unknown[]).includes(varde);

/** Vilken text personen sa ja till, och hur svaret lämnades. Båda är koder som koden själv har, aldrig något som någon skriver. */
export const arTextversion = (varde: unknown): varde is string => typeof varde === 'string' && TEXTVERSION.test(varde);
export const arSatt = (varde: unknown): varde is string => typeof varde === 'string' && SATT.test(varde);
