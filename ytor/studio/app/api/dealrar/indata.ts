// Kropparna till rutterna för en ny dealer, för knytningen, läget och raderingen: exakt fälten i dealerrutter.ts och dockrutter.ts. Ett nej
// säger aldrig vad som stod i dem.
import { KontoFel } from '@scout/grund-konton';
import { arPost } from '@scout/innehall-bord/kontroll';
import { renatNamn } from '@scout/innehall-personer/kontroll';
import type { Dealerlagesfraga, Nydealerfraga } from '../../../dealerrutter.ts';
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

export const lasDealerlage = (ra: unknown): Dealerlagesfraga | null =>
  arPost(ra) && Object.keys(ra).join() === 'urListan' && typeof ra.urListan === 'boolean' ? { urListan: ra.urListan } : null;

/** Ett ja utan något mer att säga. Kroppen ska vara {}. */
export const lasTomKropp = (ra: unknown): true | null => (arPost(ra) && Object.keys(ra).length === 0 ? true : null);

/** Dealerns id ur vägen. Fel form får samma svar som en okänd dealer. */
export function kravDealerId({ id }: Readonly<Record<string, string>>): string {
  if (!arId(id)) throw new KontoFel('saknas');
  return id;
}
