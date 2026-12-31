// Kroppen till rutten för en ny dealer: exakt fälten i dealerrutter.ts. Ett nej säger aldrig vad som stod i dem.
import { arPost } from '@scout/innehall-bord/kontroll';
import { renatNamn } from '@scout/innehall-personer/kontroll';
import type { Nydealerfraga } from '../../../dealerrutter.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Namnet kommer ut rensat, så som det sparas. Ett fält för en person nekas, som varje annat fält. */
export function lasNyDealer(ra: unknown): Nydealerfraga | null {
  if (!arPost(ra) || Object.keys(ra).sort().join() !== 'id,namn,slag') return null;
  const { id, slag } = ra;
  if (typeof id !== 'string' || !UUID.test(id) || slag !== 'film') return null;
  const namn = renatNamn(ra.namn);
  return namn === null ? null : { id, namn, slag };
}
