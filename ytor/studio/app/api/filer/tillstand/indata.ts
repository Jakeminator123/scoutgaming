// Kroppen till tillståndet: exakt fälten i Tillstandsfraga, prövade mot TILLATNA.
import { FilFel } from '@scout/grund-filer';
import { TILLATNA, type Tillstandsfraga, type Uppladdningsslag } from '../../../../filrutter.ts';

const FALT = 'bytes,person,sha256,slag,typ';
const AVTRYCK = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const arSlag = (varde: unknown): varde is Uppladdningsslag => typeof varde === 'string' && Object.hasOwn(TILLATNA, varde);

/** null när kroppen har fel form. Fel typ och för stor har egna koder, så att skärmen kan säga vad som är fel. */
export function lasTillstandsfraga(ra: unknown): Tillstandsfraga | null {
  if (typeof ra !== 'object' || ra === null || Object.keys(ra).sort().join() !== FALT) return null;
  const { slag, person, sha256, bytes, typ } = ra as Record<string, unknown>;
  if (!arSlag(slag) || typeof typ !== 'string' || typeof sha256 !== 'string' || !AVTRYCK.test(sha256)) return null;
  if (person !== null && (typeof person !== 'string' || !UUID.test(person))) return null;
  if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 1) return null;
  // Annars gick grinden att gå runt genom att utelämna personen.
  if ((slag === 'personer' || slag === 'bevis') && person === null) throw new FilFel('felformad');
  const { typer, hogst } = TILLATNA[slag];
  if (!typer.includes(typ)) throw new FilFel('fel_typ');
  if (bytes > hogst) throw new FilFel('for_stor');
  return { slag, person, sha256, bytes, typ };
}
