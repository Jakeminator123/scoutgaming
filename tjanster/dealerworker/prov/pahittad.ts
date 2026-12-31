// Dealerworkern med en påhittad jobbkod till: samma program som start.ts, men det jobbet skriver bara en fil. Används av
// program.test.ts och av titten i prov/klick/startprogram/dealerworker.ts.
import { writeFile } from 'node:fs/promises';
import process from 'node:process';
import { setTimeout as vila } from 'node:timers/promises';
import { JOBBKODER } from '../jobb/index.ts';
import { korDealerworker } from '../program.ts';
import type { Jobbkod } from '../typer.ts';

/** vantaMs i payloaden håller jobbet öppet så länge efter att filen är skriven. */
const pahittad: Jobbkod = async ({ hamtat, mapp, avbryt, framsteg }) => {
  await writeFile(await mapp.plats('ut/prov.txt'), 'påhittat');
  framsteg({ steg: 'skriver', tal: { filer: 1 } });
  const { vantaMs } = hamtat.payload;
  await vila(typeof vantaMs === 'number' ? vantaMs : 0, undefined, { signal: avbryt });
  return { lage: 'klart' };
};

process.exit(await korDealerworker({ jobbkoder: { ...JOBBKODER, 'baka-rorelser': pahittad }, miljo: process.env }));
