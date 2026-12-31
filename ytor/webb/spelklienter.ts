// Klienten för varje speltyp. Den hämtas först när ett bord öppnas, och Node kan läsa listan utan att nå .tsx.
import type { Speltyp } from '@scout/grund-publicering/adress';
import type { Spelbordsval } from '@scout/spel-blackjack-klient/spelbord';
import { type ComponentType, lazy } from 'react';

export const SPELKLIENTER: Readonly<Record<Speltyp, ComponentType<Spelbordsval>>> = {
  blackjack: lazy(() => import('@scout/spel-blackjack-klient/spelbord').then(({ Spelbord }) => ({ default: Spelbord }))),
};
