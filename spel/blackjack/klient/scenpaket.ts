// Det som bordets scen behöver för en version av spelet: scenen, filmdealerns klipp och det som spelaren får välja mellan. Bara typen.
import type { Scenklipp } from '@scout/innehall-filmklipp/format';
import type { Spelscen } from '@scout/innehall-scener/format';
import type { Utseendelista } from './utseendeval.ts';

export type Scenpaket = {
  /** Spelets version, samma som lägets configVersion. Inte scenens. */
  readonly version: number;
  /** null: platt bord. */
  readonly scen: Spelscen | null;
  /** Filmdealerns, minst ett. Tom för en docka, en stillbild och ett platt bord. */
  readonly klipp: readonly Scenklipp[];
  /** null: inget menyval. */
  readonly utseende: Utseendelista | null;
};
