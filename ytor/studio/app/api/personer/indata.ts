// Kropparna till rutterna för personer: exakt fälten i personrutter.ts. Ett nej säger aldrig vad som stod i dem.
import { arTextversion, renatNamn } from '@scout/innehall-personer/kontroll';
import type { NyPersonfraga, Raderingsfraga, Samtyckesfraga } from '../../../personrutter.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const KVITTO = /^[0-9a-f]{64}$/;

const harBara = (ra: unknown, falt: string): ra is Record<string, unknown> =>
  typeof ra === 'object' && ra !== null && Object.keys(ra).sort().join() === falt;

/** Namnet kommer ut rensat, så som det sparas. */
export function lasNyPerson(ra: unknown): NyPersonfraga | null {
  if (!harBara(ra, 'id,namn') || typeof ra.id !== 'string' || !UUID.test(ra.id)) return null;
  const namn = renatNamn(ra.namn);
  return namn === null ? null : { id: ra.id, namn };
}

export function lasSamtycke(ra: unknown): Samtyckesfraga | null {
  return harBara(ra, 'textversion') && arTextversion(ra.textversion) ? { textversion: ra.textversion } : null;
}

/** Om namnet är personens och kvittot gäller avgörs under personens lås. Här prövas bara formen. */
export function lasRadering(ra: unknown): Raderingsfraga | null {
  if (!harBara(ra, 'kvitto,namn') || typeof ra.kvitto !== 'string' || !KVITTO.test(ra.kvitto)) return null;
  const namn = renatNamn(ra.namn);
  return namn === null ? null : { namn, kvitto: ra.kvitto };
}
