// Kroppen till rutten för en tagning: exakt fälten i tagningsrutter.ts. Ett nej säger aldrig vad som stod i dem.
import { arPost } from '@scout/innehall-bord/kontroll';
import { avtryckFor } from '@scout/innehall-filmklipp/foljdval';
import { lasTagningsjobb, type Tagningsjobb } from '@scout/innehall-filmklipp/tagningsjobb';

/** Jobbets uppgift, med följdens id:n bytta mot filmernas avtryck. Ett id som inte finns nekas, som varje annat fel. */
export function lasTagningsfraga(ra: unknown): Tagningsjobb | null {
  if (!arPost(ra) || !Array.isArray(ra.foljd)) return null;
  const foljd = avtryckFor(ra.foljd);
  return foljd && lasTagningsjobb({ ...ra, foljd });
}
