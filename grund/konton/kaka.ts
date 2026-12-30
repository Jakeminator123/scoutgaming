// De tre kakorna, deras nyckel och nyckelns avtryck. Databasen har bara avtrycket.
import { createHash, randomBytes } from 'node:crypto';
import type { Yta } from './roller.ts';

/** Sekunder. */
export const LIVSLANGD: Readonly<Record<Yta, number>> = { scout: 604_800, operator: 604_800, player: 86_400 };

/** Med __Host- godtar webbläsaren kakan bara med Secure, Path=/ och utan domän. En annan värd kan då inte sätta den. */
const NAMN: Readonly<Record<Yta, string>> = { scout: '__Host-scout', operator: '__Host-bolag', player: '__Host-spelare' };
const NYCKEL = /^[0-9a-f]{64}$/;

/** 32 slumpade byte som hex. */
export function nyNyckel(): string {
  return randomBytes(32).toString('hex');
}

/** sha256 av slaget, kolon och nyckeln. Därför gäller en kaka aldrig på en annan yta. */
export function avtryck(slag: Yta | 'lank', nyckel: string): string {
  return createHash('sha256').update(`${slag}:${nyckel}`).digest('hex');
}

/** null: kakan saknas, är trasig eller finns två gånger. */
export function lasKaka(huvuden: Headers, yta: Yta): string | null {
  const varden = (huvuden.get('cookie') ?? '')
    .split(';')
    .map((del) => del.trim().split('='))
    .filter(([namn]) => namn!.trim() === NAMN[yta])
    .map(([, ...varde]) => varde.join('='));
  const [nyckel] = varden;
  return varden.length === 1 && NYCKEL.test(nyckel!) ? nyckel! : null;
}

const kaka = (yta: Yta, varde: string, sekunder: number): string =>
  `${NAMN[yta]}=${varde}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${sekunder}`;

export function sattKaka(yta: Yta, nyckel: string): string {
  return kaka(yta, nyckel, LIVSLANGD[yta]);
}

export function taBortKaka(yta: Yta): string {
  return kaka(yta, '', 0);
}
