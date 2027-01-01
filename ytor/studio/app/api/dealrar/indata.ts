// Kropparna till rutterna för en ny dealer och för knytningen: exakt fälten i dealerrutter.ts och dockrutter.ts. Ett nej säger
// aldrig vad som stod i dem.
import { arPost } from '@scout/innehall-bord/kontroll';
import { renatNamn } from '@scout/innehall-personer/kontroll';
import type { Nydealerfraga } from '../../../dealerrutter.ts';
import type { Knytfraga } from '../../../dockrutter.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const arId = (varde: unknown): varde is string => typeof varde === 'string' && UUID.test(varde);

/** Namnet kommer ut rensat, så som det sparas. Ett fält för en person nekas, som varje annat fält. */
export function lasNyDealer(ra: unknown): Nydealerfraga | null {
  if (!arPost(ra) || Object.keys(ra).sort().join() !== 'id,namn,slag') return null;
  const { id, slag } = ra;
  if (!arId(id) || slag !== 'film') return null;
  const namn = renatNamn(ra.namn);
  return namn === null ? null : { id, namn, slag };
}

export function lasKnytning(ra: unknown): Knytfraga | null {
  return arPost(ra) && Object.keys(ra).join() === 'person' && arId(ra.person) ? { person: ra.person } : null;
}
