// Behörighetsraderna för chefens och bolagets lista. Svaren står utskrivna och räknas aldrig fram.
import { lasBolagetsSpel, lasChefensSpel } from '../../lagring/chef.ts';
import type { Behorighetsrad } from '../hjalp.ts';

export const RADER: readonly Behorighetsrad[] = [
  {
    // Gäller alla bolag, så den som hör till ett bolag får nej och inte saknas.
    namn: 'lasChefensSpel', handling: null, medSpel: false,
    svar: { aAdmin: 'nekad', aLasare: 'nekad', bAdmin: 'nekad', chef: 'ja', utvecklare: 'ja', spelare: 'nekad' },
    gor: (tx, aktor) => lasChefensSpel(tx, aktor),
  },
  {
    namn: 'lasBolagetsSpel', handling: null, medSpel: false,
    svar: { aAdmin: 'ja', aLasare: 'ja', bAdmin: 'saknas', chef: 'ja', utvecklare: 'ja', spelare: 'nekad' },
    gor: (tx, aktor, { operatorId }) => lasBolagetsSpel(tx, aktor, operatorId),
  },
];
