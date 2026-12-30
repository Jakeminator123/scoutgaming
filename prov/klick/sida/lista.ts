// Provsidans scener. En ny scen är en rad här, en rad i start.ts och en egen fil.
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Provscenrad, Provval } from '../kontrakt.ts';

const svaren = (poster: readonly { id: string; namn: string }[]): Provval['svar'] => poster.map(({ id, namn }) => ({ id, namn }));

/** Bordet och Korten har samma val för filt och bakgrund. */
const BORDETS_VAL = [
  { id: 'filt', namn: 'Filt', svar: svaren(BORDEN) },
  { id: 'bakgrund', namn: 'Bakgrund', svar: svaren(FASTA), egenFarg: 'Visa färgen' },
] as const satisfies readonly Provval[];

export const SCENER = [
  {
    id: 'bordet',
    namn: 'Bordet',
    text: 'Bordet från spelarnas sida. Välj filt och bakgrund.',
    val: BORDETS_VAL,
  },
  {
    id: 'korten',
    namn: 'Korten',
    text: 'Korten på bordet. Välj hur många de är och vad som händer med dem.',
    val: [
      {
        id: 'kort',
        namn: 'Kort',
        svar: [
          { id: 'tva', namn: 'Två kort var' },
          { id: 'delat', namn: 'Delat till fyra' },
          { id: 'manga', namn: 'Många kort' },
        ],
      },
      {
        id: 'visa',
        namn: 'Visa',
        svar: [
          { id: 'ligger', namn: 'Ligger' },
          { id: 'vands', namn: 'Vänds' },
          { id: 'samlas', namn: 'Samlas in' },
        ],
      },
      ...BORDETS_VAL,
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
