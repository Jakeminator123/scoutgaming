// Delas av proven för miljön, sidorna och lagret.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

export const PUBLIK = 'https://webb.example.test';

/** En påhittad adress, hopsatt av delar så att den aldrig ser ut som en riktig. */
export function databasadress(roll: string, tls = 'verify-full'): string {
  const inloggning = [roll, ['bara', 'ett', 'prov'].join('-')].join(':');
  return `${['postgresql', '//'].join(':')}${[inloggning, 'db.exempel.invalid'].join('@')}/prov?sslmode=${tls}`;
}

/** Datorn som kör provet kan ha egna värden, också för leverantörens paket. */
export function tomMiljo(): void {
  for (const namn of ['PUBLIK_ADRESS', 'STUDIO_DATABAS_URL', 'FILLAGER', 'FILLAGER_NYCKEL', 'STUDIO_PRIVAT_NYCKEL', 'PERSONFILER_OPPNA', 'FILVARD', 'FILMFILER', 'STUDIO_PUBLIK_NYCKEL']) delete process.env[namn];
  for (const namn of Object.keys(process.env)) if (/BLOB_|^(?:NEXT_PUBLIC_)?DEBUG$/.test(namn)) delete process.env[namn];
}

/** Lagrets kopior på disken hamnar i en egen mapp, som städas efter provet. */
export function egenTemp(t: TestContext): void {
  const mapp = mkdtempSync(join(tmpdir(), 'scout-studiolager-'));
  const fore = Object.fromEntries(['TMPDIR', 'TEMP', 'TMP'].map((namn) => [namn, process.env[namn]]));
  for (const namn of Object.keys(fore)) process.env[namn] = mapp;
  t.after(() => {
    for (const [namn, varde] of Object.entries(fore)) {
      if (varde === undefined) delete process.env[namn];
      else process.env[namn] = varde;
    }
    rmSync(mapp, { recursive: true, force: true, maxRetries: 5 });
  });
}
