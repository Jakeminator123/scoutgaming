// Skorna och slaskarna som går att välja. Ren kod, så att en sida kan visa listan utan att ladda 3D. tillbehor.ts ritar dem.
import type { Tillbehor } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';

const { form } = MATT;

/** Den första är förvalet. */
export const SKOR: readonly Tillbehor[] = [
  { id: 'klar', namn: 'Klar', slag: 'sko', form },
  { id: 'rokig', namn: 'Rökig', slag: 'sko', form },
];

/** Den första är förvalet. */
export const SLASKAR: readonly Tillbehor[] = [
  { id: 'klar', namn: 'Klar', slag: 'slask', form },
  { id: 'rokig', namn: 'Rökig', slag: 'slask', form },
];
