// En klocka som bara går när provet stegar den. Datorns klocka läses aldrig.
import type { Provklocka } from './typer.ts';

export const NU: Date = new Date('2030-01-01T12:00:00.000Z');

/** Startar på NU om inget annat anges. */
export function fastKlocka(start: Date = NU): Provklocka {
  let tid = start.getTime();
  if (!Number.isSafeInteger(tid)) throw new RangeError('Klockan behöver en giltig starttid.');
  return {
    nu: () => new Date(tid),
    ms: () => tid,
    stega(ms) {
      if (!Number.isSafeInteger(ms) || ms < 0) throw new RangeError('Klockan stegas framåt i hela millisekunder.');
      tid += ms;
    },
  };
}
