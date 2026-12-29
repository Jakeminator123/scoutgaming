// Provsidans scener. En ny scen är en rad här, en rad i start.ts och en egen fil.
import type { Provscenrad } from '../kontrakt.ts';

export const SCENER = [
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
