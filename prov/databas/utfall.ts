// Utfallet av en körning. Filen är rapportör i node --test, och köraren läser det som rapportören skrev.
// Den bygger på Nodes egna händelser. Det som ett prov skriver ut är aldrig en händelse och kan inte se ut som ett utfall.
import { relative } from 'node:path';
import type { TestEvent } from 'node:test/reporters';

export interface Utfall {
  tests: number;
  pass: number;
  fail: number;
  cancelled: number;
  skipped: number;
  todo: number;
}

/** En rad i rapporten: summeringen av en fil, eller något i den som hoppas över. */
type Rad = { fil: string; utfall: Utfall } | { fil: string; hoppas: string };

const namnge = (fil: string): string => relative('.', fil).replaceAll('\\', '/');

export default async function* rapportera(handelser: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  const rad = (innehall: Rad): string => `${JSON.stringify(innehall)}\n`;
  for await (const { type, data } of handelser) {
    // Summeringen utan fil gäller hela körningen. Där räknar Node en fil utan prov som ett grönt prov.
    if (type === 'test:summary' && data.file !== undefined) {
      const { tests, passed, failed, cancelled, skipped, todo } = data.counts as typeof data.counts & { failed: number };
      yield rad({ fil: namnge(data.file), utfall: { tests, pass: passed, fail: failed, cancelled, skipped, todo } });
    }
    // En överhoppad svit syns bara här. Summeringen räknar varken sviten eller proven i den.
    if ((type === 'test:pass' || type === 'test:fail') && (data.skip !== undefined || data.todo !== undefined)) {
      yield rad({ fil: namnge(data.file ?? ''), hoppas: data.name });
    }
  }
}

/** Kastar om inte varje fil kördes till slut och varje prov blev grönt. */
export function kravHelKorning(rapport: string, filer: readonly string[]): Utfall {
  const summa: Utfall = { tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 };
  const brott: string[] = [];
  const hela = new Set<string>();
  // Varje rad slutar med en radbrytning. Avbröts körningen kan den sista raden vara halv, och då räknas den inte.
  for (const text of rapport.split('\n').slice(0, -1)) {
    const rad = JSON.parse(text) as Rad;
    if ('hoppas' in rad) {
      brott.push(`${rad.fil}: ${rad.hoppas} hoppas över. Kör det eller ta bort det.`);
      continue;
    }
    const { tests, pass } = rad.utfall;
    for (const falt of Object.keys(summa) as (keyof Utfall)[]) summa[falt] += rad.utfall[falt];
    if (tests > 0) hela.add(rad.fil);
    if (pass !== tests) brott.push(`${rad.fil}: ${tests - pass} av ${tests} prov blev inte gröna.`);
  }
  // Filens egen process summerar först när allt är kört. process.exit() i ett prov ger därför ingen summering.
  for (const fil of filer) {
    if (!hela.has(fil)) brott.push(`${fil}: saknar prov, eller avslutades innan alla prov var klara.`);
  }
  if (brott.length > 0 || summa.tests === 0) {
    throw new Error([`Körningen är inte hel: ${JSON.stringify(summa)}`, ...brott].join('\n'));
  }
  return summa;
}
