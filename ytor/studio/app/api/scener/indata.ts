// Kropparna till rutterna för scener: exakt fälten i scenrutter.ts. Ett nej säger aldrig vad som stod i dem. Om scenen och dealern
// finns avgör lagringen.
import { KontoFel } from '@scout/grund-konton';
import { arPost } from '@scout/innehall-bord/kontroll';
import { renatNamn } from '@scout/innehall-personer/kontroll';
import type { Scenutkast } from '@scout/innehall-scener/format';
import { provaUtkast } from '@scout/innehall-scener/kontroll';
import type { Forkontrollsfraga, Lagesfraga, Laggutfraga, NyScenfraga, Sparfraga } from '../../../scenrutter.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const arId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const arRevision = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 1;
const harFalten = (ra: unknown, falt: string): ra is Readonly<Record<string, unknown>> => arPost(ra) && Object.keys(ra).sort().join() === falt;

/** Namnet kommer ut rensat, så som det sparas. */
function lasInnehall(ra: Readonly<Record<string, unknown>>): { namn: string; utkast: Scenutkast } | null {
  const namn = renatNamn(ra.namn);
  return namn === null || provaUtkast(ra.utkast).length > 0 ? null : { namn, utkast: ra.utkast as Scenutkast };
}

export function lasNyScen(ra: unknown): NyScenfraga | null {
  if (!harFalten(ra, 'id,namn,utkast') || !arId(ra.id)) return null;
  const innehall = lasInnehall(ra);
  return innehall && { id: ra.id, ...innehall };
}

export function lasSparning(ra: unknown): Sparfraga | null {
  if (!harFalten(ra, 'namn,revision,utkast') || !arRevision(ra.revision)) return null;
  const innehall = lasInnehall(ra);
  return innehall && { ...innehall, revision: ra.revision };
}

export const lasLage = (ra: unknown): Lagesfraga | null =>
  harFalten(ra, 'undanlagd') && typeof ra.undanlagd === 'boolean' ? { undanlagd: ra.undanlagd } : null;

export const lasForkontroll = (ra: unknown): Forkontrollsfraga | null =>
  harFalten(ra, 'revision') && arRevision(ra.revision) ? { revision: ra.revision } : null;

/** Listan får vara tom: då följer bara spelen som redan visar scenen. Om ett bolag går att välja avgörs under dess lås. */
export function lasLaggut(ra: unknown): Laggutfraga | null {
  if (!harFalten(ra, 'bolag,nyckel,revision') || !arId(ra.nyckel) || !arRevision(ra.revision) || !Array.isArray(ra.bolag)) return null;
  const { nyckel, revision, bolag } = ra;
  return bolag.every(arId) && new Set(bolag).size === bolag.length ? { nyckel, revision, bolag } : null;
}

/** Scenens id ur vägen. Fel form får samma svar som en okänd scen. */
export function kravScenId({ scen = '' }: Readonly<Record<string, string>>): string {
  if (!UUID.test(scen)) throw new KontoFel('saknas');
  return scen;
}
