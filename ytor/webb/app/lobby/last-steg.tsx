/** Ett steg är ett streck med ett ord under, som i filmens tidslinje. Samma klass för alla lägen. */
export const STEGRUTA = 'flex min-h-11 w-full min-w-0 flex-col items-start pt-3 text-left text-md leading-snug';

/** Ett steg som inte går att göra än. Det är ingen länk: det säger vad som ska göras först, och det är redan framme. */
export function LastSteg({ namn, lage, forst }: { namn: string; lage: string; forst: string }) {
  return (
    <span className={`${STEGRUTA} text-svag`}>
      <span>
        {namn} <span className="sr-only">{lage}</span>
      </span>
      <span className="text-sm">{forst}</span>
    </span>
  );
}
