// Nycklarna som gör ett kommando och en klockhändelse unika. Ren kod. Båda lagren och koordinatorn räknar lika.
import { createHash } from 'node:crypto';
import type { Klockslag, Klockutfall } from './typer.ts';

const sorterad = (varde: unknown): unknown => {
  if (Array.isArray(varde)) return varde.map(sorterad);
  if (typeof varde !== 'object' || varde === null) return varde;
  const objekt = varde as Record<string, unknown>;
  return Object.fromEntries(Object.keys(objekt).sort().map((nyckel) => [nyckel, sorterad(objekt[nyckel])]));
};

/** Avtrycket av ett helt kommando till kvittot. Fältens ordning räknas inte. */
export const fingerprint = (varde: unknown): string => createHash('sha256').update(JSON.stringify(sorterad(varde))).digest('hex');

export const TICK_OUTCOMES: readonly Klockutfall[] = Object.freeze<Klockutfall[]>(['applied', 'superseded', 'rejected', 'blocked']);

/**
 * Varje del procentkodas, och delarna fogas ihop med komma. Ankaret har därför varken kolon eller ett oskyddat komma, och
 * två olika listor ger aldrig samma ankare.
 */
export const tickAnchor = (delar: readonly (string | number)[]): string => delar.map((del) => encodeURIComponent(String(del))).join(',');

/** anchor är färdigt, ur tickAnchor. scheduledAt är den sparade tiden, så samma händelse får samma id varje gång. */
export const tickIdOf = (h: { roomId: string; kind: Klockslag; anchor: string; scheduledAt: number }): string =>
  `${h.roomId}:${h.kind}:${h.anchor}:${h.scheduledAt}`;
