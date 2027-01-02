'use client';
// Ger sidan status 500 och behåller beskedet. Next har ingen egen väg till en 5xx för en sida: notFound och forbidden ger bara 4xx, och
// ett fel i sidan hade bytt beskedet mot app/error.tsx. Här går bara ritningen på servern sönder, innan något har skickats. Innehållet
// följer ändå med svaret, och webbläsaren ritar det. Utan skript är sidan tom, som med error.tsx.
import type { ReactNode } from 'react';

/** Felets text hamnar i serverns logg. Skriv aldrig in något ur begäran eller databasen. */
export function Felstatus({ children }: { children: ReactNode }): ReactNode {
  if (typeof window === 'undefined') throw new Error('Sidan svarar 500 med ett besked. Orsaken står på en egen rad.');
  return children;
}
