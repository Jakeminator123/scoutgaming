// Behörighetsraden för spelen som använder en scenversion. Den körs som rollen studio.
import { ID } from '@scout/prov-fixtur';
import { lasAnvandning } from '../../lagring/anvandning.ts';
import type { Behorighetsrad } from '../hjalp.ts';

export const RADER: readonly Behorighetsrad[] = [
  {
    // Gäller alla bolag, så den som hör till ett bolag får nej, också om sina egna spel. Scenversionen visas bara i bolag A.
    namn: 'lasAnvandning', handling: null, medSpel: false,
    svar: { aAdmin: 'nekad', aLasare: 'nekad', bAdmin: 'nekad', chef: 'ja', utvecklare: 'ja', spelare: 'nekad' },
    gor: (tx, aktor) => lasAnvandning(tx, aktor, [{ sceneId: ID.scener.scen1, sceneVersion: 2 }]),
  },
];
