// Startprogrammets flaggor med ett värde efter sig: --filer <mapp>, --bilder <mapp>, --docka <mapp>, --port <nr>,
// --film <mapp> och --paket <mapp>.
import type { Filmappar } from './filerna.ts';

/**
 * port är fördelarens. Webben, studion, spelservern och kanalen tar de fyra närmast efter, i den ordningen. Utan port tas
 * de första lediga, som står i start.ts, ytan.ts, spelservern.ts och kanalen.ts.
 */
export type Startval = Filmappar & {
  port?: number | undefined;
  /** Mappen som filma-dockan.ts har skrivit. */
  film?: string | undefined;
  /** Mappen med det uppackade rörelsepaketet, samma som provsidan tar. Bara dealerworkern får veta den. */
  paket?: string | undefined;
};

const MED_VARDE = {
  '--filer': 'en mapp', '--bilder': 'en mapp', '--docka': 'en mapp', '--port': 'ett nummer', '--film': 'en mapp', '--paket': 'en mapp',
} as const;
const harVarde = (flagga: string): flagga is keyof typeof MED_VARDE => Object.hasOwn(MED_VARDE, flagga);

/** Plockar ut dem. ovriga är resten, i samma ordning. Kastar när ett värde saknas eller är fel, och när en flagga står två gånger. */
export function taVarden(flaggor: readonly string[]): { ovriga: readonly string[]; val: Startval } {
  const ovriga: string[] = [];
  const val: Startval = {};
  const kvar = [...flaggor];
  for (let flagga = kvar.shift(); flagga !== undefined; flagga = kvar.shift()) {
    if (!harVarde(flagga)) {
      ovriga.push(flagga);
      continue;
    }
    const varde = kvar.shift();
    if (!varde || varde.startsWith('--')) throw new Error(`Flaggan ${flagga} ska ha ${MED_VARDE[flagga]} efter sig.`);
    const namn = flagga.slice(2) as keyof Startval;
    if (val[namn] !== undefined) throw new Error(`Flaggan ${flagga} står två gånger.`);
    if (namn === 'port') val.port = lasPort(varde);
    else val[namn] = varde;
  }
  return { ovriga, val };
}

function lasPort(varde: string): number {
  const port = /^\d{4,5}$/.test(varde) ? Number(varde) : NaN;
  if (!(port >= 1024 && port <= 65_531)) throw new Error('Porten ska vara ett heltal från 1024 till 65531. De fyra närmast efter används också.');
  return port;
}
