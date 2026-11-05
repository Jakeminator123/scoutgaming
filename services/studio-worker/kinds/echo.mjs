// Jobbtypen echo: ett gratis rökprov för hela kedjan (Admin → kö → worker → Blob → Admin). Inga anrop
// utanför Neon och Blob. Varje steg väntar delayMs (avbrytbart) och sista steget sparar meddelandet som
// artefakten artifacts/echo.txt.
import { setTimeout as wait } from 'node:timers/promises';

export async function runEcho({ job, journal, signal }) {
  const { message, steps, delayMs } = job.payload;
  for (let index = 1; index <= steps; index += 1) {
    await journal.step(`steg-${index}`, `Steg ${index} av ${steps}`, async () => {
      if (delayMs) await wait(delayMs, undefined, { signal });
      signal.throwIfAborted();
    });
  }
  await journal.step('artefakt', 'Spara ekot', () => journal.artifact('echo.txt', `${message}\n`, { contentType: 'text/plain; charset=utf-8' }));
  return { summary: `Ekot sparades (${Buffer.byteLength(message, 'utf8')} byte, ${steps} steg).` };
}
