// Hur många frågor som väntar på en anslutning. En pool med åtta anslutningar delas av bordet, läsningarna och
// allt annat i samma process, och kön syns inte i en enskild fråga. Bara antalet läses, aldrig en fråga eller en klient.
//
// Drivrutinens pool köar direkt i connect() och lämnar ut en ledig klient i nästa steg. Därför räknas kön först när
// det steget har passerat (setImmediate): det som då är kvar väntar på att någon annan lämnar tillbaka sin klient.
// En pool utan waitingCount, som PGlite, ger null och lämnas orörd.
import type { Databaspool } from './typer.ts';

/** Svaret från oppna() är en stängning som ger flest väntande sedan fönstret öppnades, eller null när poolen inte vet. */
export function skapaPooltryck(
  pool: Databaspool,
  { defer = setImmediate }: { defer?: (arbete: () => void) => void } = {},
): { oppna(): () => number | null } {
  if (!Number.isSafeInteger(pool.waitingCount)) return Object.freeze({ oppna: () => () => null });

  const fonster = new Set<{ max: number }>();
  let bestalld = false;
  const mat = () => {
    bestalld = false;
    const vantar = pool.waitingCount;
    if (vantar === undefined || !Number.isSafeInteger(vantar) || vantar < 0) return;
    for (const rad of fonster) if (vantar > rad.max) rad.max = vantar;
  };
  // pool.query() tar sin klient genom this.connect(), med en återkopplingsfunktion. Alla vägar passerar alltså här.
  const connect = pool.connect as (...varden: unknown[]) => Promise<never>;
  pool.connect = function connectMatt(this: Databaspool, ...varden: unknown[]) {
    const svar = connect.apply(this, varden);
    if (fonster.size > 0 && !bestalld) {
      bestalld = true;
      try {
        defer(mat);
      } catch {
        bestalld = false;
      }
    }
    return svar;
  };
  return Object.freeze({
    oppna() {
      const rad = { max: 0 };
      fonster.add(rad);
      return () => {
        fonster.delete(rad);
        return rad.max;
      };
    },
  });
}
