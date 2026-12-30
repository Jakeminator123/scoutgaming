// Provsidans scener. En ny scen är en rad här, en rad i start.ts och en egen fil.
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Provscenrad, Provval } from '../kontrakt.ts';

const svaren = (poster: readonly { id: string; namn: string }[]): Provval['svar'] => poster.map(({ id, namn }) => ({ id, namn }));

export const SCENER = [
  {
    id: 'bordet',
    namn: 'Bordet',
    text: 'Bordet från spelarnas sida. Välj filt och bakgrund.',
    val: [
      { id: 'filt', namn: 'Filt', svar: svaren(BORDEN) },
      { id: 'bakgrund', namn: 'Bakgrund', svar: svaren(FASTA), egenFarg: 'Visa färgen' },
    ],
  },
  {
    id: 'provdockan',
    namn: 'Provdockan',
    text: 'Det här är en provdocka. Den riktiga dealern kommer senare.',
    val: [
      {
        id: 'rorelse',
        namn: 'Rörelse',
        svar: [
          { id: 'vila', namn: 'Vila' },
          { id: 'ge-kort', namn: 'Ge ett kort' },
          { id: 'lag-hand', namn: 'Handen för lågt' },
        ],
      },
    ],
  },
] as const satisfies readonly [Provscenrad, ...Provscenrad[]];

export type ScenId = (typeof SCENER)[number]['id'];
