import { klassnamn } from './klassnamn.ts';

export type Avdelning = { namn: string; steg: readonly { nr: number; namn: string; href: string }[] };

/**
 * Numrerade steg i namngivna avdelningar, som filmens tidslinje: en tunn linje per steg, tänd fram till det man står på.
 * aktuellt är stegets nummer. Alla står på en rad när de ryms, också på en telefon. Annars lägger sig avdelningarna under varandra.
 */
export function Stegrad({ namn, avdelningar, aktuellt }: { namn: string; avdelningar: readonly Avdelning[]; aktuellt?: number }) {
  return (
    <nav aria-label={namn}>
      <ul className="flex flex-wrap gap-x-5 gap-y-4 sm:gap-x-8">
        {avdelningar.map((avdelning) => (
          <li
            key={avdelning.namn}
            className="min-w-0"
            // Bredden följer antalet steg, så att alla steg blir lika breda.
            style={{ flex: `${avdelning.steg.length} 1 ${avdelning.steg.length * 3.25}rem` }}
          >
            <p className="pb-1 text-xs text-svag sm:text-sm">{avdelning.namn}</p>
            <ol className="flex flex-wrap gap-x-1.5">
              {avdelning.steg.map((steg) => (
                <li key={steg.nr} className="min-w-0 flex-1 basis-13">
                  <a
                    href={steg.href}
                    aria-current={steg.nr === aktuellt ? 'step' : undefined}
                    className="group flex h-full min-h-11 flex-col gap-2 rounded-sm pt-2 pb-1 text-svag transition-colors duration-200 hover:text-skrift aria-[current=step]:text-skrift"
                  >
                    <span
                      aria-hidden
                      className={klassnamn(
                        'h-[3px] w-full rounded-full bg-skrift/20 transition-colors duration-200 group-hover:bg-skrift/45',
                        aktuellt !== undefined && steg.nr <= aktuellt && 'bg-accent group-hover:bg-accent',
                      )}
                    />
                    <span className="max-w-full text-xs leading-tight font-medium wrap-break-word sm:text-base">
                      <span className="mr-1.5 tabular-nums opacity-60">{steg.nr}</span>
                      {steg.namn}
                    </span>
                  </a>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ul>
    </nav>
  );
}
