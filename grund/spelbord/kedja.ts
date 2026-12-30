// Spelets revisionskedja: hur en rad hashas och hur kedjan prövas. Ren kod.
// Fälten och deras ordning i hashen är låsta av varje sparad rad. Båda lagren bygger raderna med chainRow.
import { digest } from '@scout/grund-slump/kvitto';
import type { Kedjerad, Kedjesvar } from './typer.ts';

export const GENESIS = 'genesis';

/** Det som hashen täcker. payload är texten som sparas. */
const avtryck = (rad: Pick<Kedjerad, 'room' | 'roundId' | 'at' | 'parent' | 'type' | 'payload'>, fore: string): string =>
  digest({ room: rad.room, roundId: rad.roundId, at: rad.at, parent: rad.parent, type: rad.type, payload: rad.payload, previous: fore });

export function chainRow(
  fore: string,
  rad: { room: string; roundId: string | null; at: number; parent: number | null; type: string; payload: unknown },
): { payload: string; previousHash: string; hash: string } {
  const payload = JSON.stringify(rad.payload);
  return { payload, previousHash: fore, hash: avtryck({ ...rad, payload }, fore) };
}

/** Raderna ligger i följd. fore är hashen före den första raden, och GENESIS när den har nummer 1. */
export function verifyChain(rader: readonly Kedjerad[], fore: string = GENESIS): Kedjesvar {
  let previous = fore;
  let seq = fore === GENESIS ? 1 : (rader[0]?.seq ?? 1);
  for (const rad of rader) {
    if (rad.seq !== seq) return { ok: false, seq: rad.seq, reason: 'sequence gap' };
    if (rad.previousHash !== previous) return { ok: false, seq: rad.seq, reason: 'previous hash mismatch' };
    if (rad.hash !== avtryck(rad, previous)) return { ok: false, seq: rad.seq, reason: 'hash mismatch' };
    previous = rad.hash;
    seq++;
  }
  const sista = rader.at(-1);
  return { ok: true, head: sista ? { seq: sista.seq, hash: sista.hash } : null };
}
