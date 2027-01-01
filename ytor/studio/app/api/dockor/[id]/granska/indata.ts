// Kroppen till rutten för bockarna och besluten: exakt fälten i dockrutter.ts. Ett nej säger aldrig vad som stod i dem.
import { arPost } from '@scout/innehall-bord/kontroll';
import { DOCKDELAR, type Dockdel, RORELSEPROVET } from '@scout/innehall-dockor/format';
import type { Granskafraga } from '../../../../../dockrutter.ts';
import { arId } from '../../../dealrar/indata.ts';

const arDel = (varde: unknown): varde is Dockdel => (DOCKDELAR as readonly unknown[]).includes(varde);
/** Ett id per rörelse i provet. */
const arProvet = (varde: unknown): varde is string[] => Array.isArray(varde) && varde.length === RORELSEPROVET.length && varde.every(arId);

/** Bara en bock har en del och filer. Om versionen finns och är den senaste avgör lagringen, och rutten om filerna är provets. */
export function lasGranskafraga(ra: unknown): Granskafraga | null {
  if (!arPost(ra)) return null;
  const falt = Object.keys(ra).sort().join();
  const { version, gor, del, filer } = ra;
  if (!Number.isSafeInteger(version) || (version as number) < 1) return null;
  const sedd = { version: version as number };
  if (gor === 'bocka') return falt === 'del,filer,gor,version' && arDel(del) && arProvet(filer) ? { ...sedd, gor, del, filer } : null;
  return falt === 'gor,version' && (gor === 'godkann' || gor === 'godkann-inte') ? { ...sedd, gor } : null;
}
