// Delas av formulären under /logga-in.
import { useEffect, useSyncExternalStore } from 'react';

/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};

/** Öppnar formulärets händelse när sidan är levande, och stänger den när sidan lämnas. false tills dess: då är knappen avstängd. */
export function useLevande(handelse: { oppna(): () => void }): boolean {
  useEffect(() => {
    const lamna = handelse.oppna();
    // Bakåtknappen kan visa sidan som den såg ut när den lämnades, med knappen kvar i väntan. Då hämtas den på nytt.
    const ater = ({ persisted }: PageTransitionEvent) => {
      if (persisted) window.location.reload();
    };
    window.addEventListener('pageshow', ater);
    return () => {
      window.removeEventListener('pageshow', ater);
      lamna();
    };
  }, [handelse]);
  return useSyncExternalStore(ingenAndring, () => true, () => false);
}
