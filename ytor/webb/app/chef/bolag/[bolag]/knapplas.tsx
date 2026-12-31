'use client';

import { createContext, type ReactNode, useContext, useMemo, useState, useSyncExternalStore } from 'react';

type Las = {
  /** Skripten är igång. Till dess är knapparna avstängda. */
  levande: boolean;
  /** Ett svar var oklart. Då går inget på sidan att ändra förrän den är läst igen. */
  last: boolean;
  lasAlla(): void;
};

/** Utan Knapplas runt sig är en knapp avstängd för alltid, och det syns direkt. */
const Sidlas = createContext<Las>({ levande: false, last: false, lasAlla: () => {} });
/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};

/** Knapparna på sidan delar lås. Omladdningen låser upp, för den ritar allt på nytt. */
export function Knapplas({ children }: { children: ReactNode }) {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const [last, setLast] = useState(false);
  const las = useMemo(() => ({ levande, last, lasAlla: () => setLast(true) }), [levande, last]);
  return <Sidlas value={las}>{children}</Sidlas>;
}

export const useKnapplas = (): Las => useContext(Sidlas);
export const lasOm = (): void => location.reload();
