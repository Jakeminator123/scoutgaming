// Kroppen till rutten för bockarna och besluten: exakt fälten i dockrutter.ts. Ett nej säger aldrig vad som stod i dem.
import { arPost } from '@scout/innehall-bord/kontroll';
import { DOCKDELAR, type Dockdel } from '@scout/innehall-dockor/format';
import type { Granskafraga } from '../../../../../dockrutter.ts';

const arDel = (varde: unknown): varde is Dockdel => (DOCKDELAR as readonly unknown[]).includes(varde);

/** Bara en bock har en del. Om versionen finns och är den senaste avgör lagringen. */
export function lasGranskafraga(ra: unknown): Granskafraga | null {
  if (!arPost(ra)) return null;
  const falt = Object.keys(ra).sort().join();
  const { version, gor, del } = ra;
  if (!Number.isSafeInteger(version) || (version as number) < 1) return null;
  const sedd = { version: version as number };
  if (gor === 'bocka') return falt === 'del,gor,version' && arDel(del) ? { ...sedd, gor, del } : null;
  return falt === 'gor,version' && (gor === 'godkann' || gor === 'godkann-inte') ? { ...sedd, gor } : null;
}
