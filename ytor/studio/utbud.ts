// Det som går att välja i steg 4, i den ordning det visas. Det första i varje lista är förvalet.
//
// Bara för servern: listan över rummen bär källa, licens, filnamn och avtryck, som aldrig skickas till webbläsaren.
// En fil i webbläsaren läser bara typerna härifrån.
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import { RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Bord, Tillbehor } from '@scout/innehall-bord/format';
import type { Filmdealer } from '@scout/innehall-dockor/format';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import { DEALERSLAG } from './dealerslag.ts';

export type Bakgrundsrad = {
  readonly id: string;
  readonly namn: string;
  /** Null när rummets bild inte går att nå härifrån. */
  readonly visning: Bakgrundsvisning | null;
  /** Syns från början. De andra ligger under Visa alla. */
  readonly huvud: boolean;
};

export type Utbud = {
  /** Slagen. En enskild filmdealer står i filmdealrar. */
  readonly dealers: readonly { readonly id: string }[];
  readonly filmdealrar: readonly Filmdealer[];
  readonly bakgrunder: readonly Bakgrundsrad[];
  readonly bord: readonly Bord[];
  readonly skor: readonly Tillbehor[];
  readonly slaskar: readonly Tillbehor[];
};

/** De åtta rummen på casinos webbsida, i samma ordning. */
const HUVUDRUM = ['malat-rum', 'takvaning', 'brasrum', 'akvarium', 'monaco-natt', 'spelhalan', 'venedig', 'dimskog'];

/** `rumsbilder` är början på adressen till rummens bilder. Rummets id läggs till. `filmdealrar` är de ur databasen. */
export function byggUtbud(rumsbilder: string | null, filmdealrar: readonly Filmdealer[] = []): Utbud {
  const plats = (id: string): number => (HUVUDRUM.includes(id) ? HUVUDRUM.indexOf(id) : HUVUDRUM.length);
  const rummen = RUMMEN.toSorted((a, b) => plats(a.id) - plats(b.id)).map(({ id, namn, visning }): Bakgrundsrad => ({
    id,
    namn,
    visning: rumsbilder === null ? null : { ...visning, bild: rumsbilder + id, telefonbild: null },
    huvud: HUVUDRUM.includes(id),
  }));
  return {
    dealers: DEALERSLAG,
    filmdealrar,
    bakgrunder: [...FASTA.map(({ id, namn, visning }) => ({ id, namn, visning, huvud: true })), ...rummen],
    bord: BORDEN,
    skor: SKOR,
    slaskar: SLASKAR,
  };
}
