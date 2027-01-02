// Maskinens disk: roten ur miljön och en mapp per del. Allt som Sprites sparar ligger här, aldrig i Git.
import { mkdirSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { Filmapp } from './kontrakt.ts';

export const DISKVARIABEL = 'SPRITES_DISK';

/** Diskens mappar. De heter som kodens mappar: chatt/chatt.ts har sitt under <roten>/chatt, och så vidare. */
export const MAPPAR = ['chatt', 'tal', 'mun', 'klipp', 'minne'] as const;
export type Mapp = (typeof MAPPAR)[number];

export type Disk = { readonly rot: string; mapp(namn: Mapp): string };

/** Disken ur miljön. Null när variabeln saknas eller inte är en hel sökväg: då finns varken ljud, mun eller klipp. */
export function lasDisk(miljo: Readonly<Record<string, string | undefined>>): Disk | null {
  const rot = miljo[DISKVARIABEL];
  return rot && isAbsolute(rot) ? { rot, mapp: (namn) => join(rot, namn) } : null;
}

/** Skapar mapparna som saknas. Körs en gång, vid start. */
export function skapaMappar(disk: Disk): void {
  for (const namn of MAPPAR) mkdirSync(disk.mapp(namn), { recursive: true });
}

/** Vägen som webbläsaren hämtar filen på, om den finns på disken. Annars null. */
export async function fardigFil(disk: Disk | null, mapp: Filmapp, ...delar: string[]): Promise<string | null> {
  if (!disk) return null;
  const fil = await stat(join(disk.mapp(mapp), ...delar)).catch(() => null);
  return fil?.isFile() ? ['/filer', mapp, ...delar].join('/') : null;
}
