import { type RefObject, useEffect, useEffectEvent } from 'react';

/** Länkarna vid formuläret byter sida mjukt, så ingen sidladdning släpper det som är skrivet. Lösenorden töms när formuläret försvinner. */
export function useTomdaFalt(...falten: readonly RefObject<HTMLInputElement | null>[]): void {
  const har = useEffectEvent(() => falten.map(({ current }) => current));
  useEffect(() => {
    const skrivna = har();
    return () => {
      for (const falt of skrivna) if (falt) falt.value = '';
    };
  }, []);
}
