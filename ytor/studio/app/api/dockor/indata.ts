// Kroppen till rutten som tar emot en docka: exakt fälten i dockrutter.ts. Ett nej säger aldrig vad som stod i dem.
import { arPost } from '@scout/innehall-bord/kontroll';
import { HANDPROFILER, type Handprofil } from '@scout/innehall-dockor/format';
import { renatNamn } from '@scout/innehall-personer/kontroll';
import type { Dockfraga } from '../../../dockrutter.ts';

const FALT = 'bilder,fil,handprofil,id,namn,person';
const FLEST_BILDER = 3;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const arId = (varde: unknown): varde is string => typeof varde === 'string' && UUID.test(varde);
const arHandprofil = (varde: unknown): varde is Handprofil => (HANDPROFILER as readonly unknown[]).includes(varde);

/** Namnet kommer ut rensat, så som det sparas. Bilder utan person nekas: då hade grinden gått att gå runt. */
export function lasDockfraga(ra: unknown): Dockfraga | null {
  if (!arPost(ra) || Object.keys(ra).sort().join() !== FALT) return null;
  const { id, fil, person, bilder, handprofil } = ra;
  if (!arId(id) || !arId(fil) || (person !== null && !arId(person)) || (handprofil !== null && !arHandprofil(handprofil))) return null;
  if (!Array.isArray(bilder) || bilder.length > FLEST_BILDER || !bilder.every(arId) || new Set(bilder).size < bilder.length) return null;
  if (person === null && bilder.length > 0) return null;
  const namn = renatNamn(ra.namn);
  return namn === null ? null : { id, namn, fil, person, bilder, handprofil };
}
