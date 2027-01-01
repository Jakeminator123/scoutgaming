// Kropparna till rutterna för scener: exakt fälten i scenrutter.ts. Ett nej säger aldrig vad som stod i dem. Om scenen och dealern
// finns avgör lagringen.
import { KontoFel } from '@scout/grund-konton';
import { arPost } from '@scout/innehall-bord/kontroll';
import { renatNamn } from '@scout/innehall-personer/kontroll';
import type { Scenutkast } from '@scout/innehall-scener/format';
import { provaUtkast } from '@scout/innehall-scener/kontroll';
import type { Lagesfraga, NyScenfraga, Sparfraga } from '../../../scenrutter.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const harFalten = (ra: unknown, falt: string): ra is Readonly<Record<string, unknown>> => arPost(ra) && Object.keys(ra).sort().join() === falt;

/** Namnet kommer ut rensat, så som det sparas. */
function lasInnehall(ra: Readonly<Record<string, unknown>>): { namn: string; utkast: Scenutkast } | null {
  const namn = renatNamn(ra.namn);
  return namn === null || provaUtkast(ra.utkast).length > 0 ? null : { namn, utkast: ra.utkast as Scenutkast };
}

export function lasNyScen(ra: unknown): NyScenfraga | null {
  if (!harFalten(ra, 'id,namn,utkast') || typeof ra.id !== 'string' || !UUID.test(ra.id)) return null;
  const innehall = lasInnehall(ra);
  return innehall && { id: ra.id, ...innehall };
}

export function lasSparning(ra: unknown): Sparfraga | null {
  if (!harFalten(ra, 'namn,revision,utkast') || !Number.isSafeInteger(ra.revision) || (ra.revision as number) < 1) return null;
  const innehall = lasInnehall(ra);
  return innehall && { ...innehall, revision: ra.revision as number };
}

export const lasLage = (ra: unknown): Lagesfraga | null =>
  harFalten(ra, 'undanlagd') && typeof ra.undanlagd === 'boolean' ? { undanlagd: ra.undanlagd } : null;

/** Scenens id ur vägen. Fel form får samma svar som en okänd scen. */
export function kravScenId({ scen = '' }: Readonly<Record<string, string>>): string {
  if (!UUID.test(scen)) throw new KontoFel('saknas');
  return scen;
}
