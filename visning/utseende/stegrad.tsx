import { klassnamn } from './klassnamn.ts';

export type Avdelning = { namn: string; steg: readonly { nr: number; namn: string; href: string }[] };

/**
 * Numrerade steg i namngivna avdelningar, som en meny. aktuellt är stegets nummer.
 * Alla står på en rad när de ryms, också på en telefon. Annars lägger sig avdelningarna under varandra.
 */
export function Stegrad({ namn, avdelningar, aktuellt }: { namn: string; avdelningar: readonly Avdelning[]; aktuellt?: number }) {
  return (
    <nav aria-label={namn}>
      <ul className="flex flex-wrap gap-x-2 gap-y-4 sm:gap-x-4">
        {avdelningar.map((avdelning) => (
          <li
            key={avdelning.namn}
            className="min-w-0"
            // Bredden följer antalet steg, så att alla steg blir lika breda.
            style={{ flex: `${avdelning.steg.length} 1 ${avdelning.steg.length * 3.25}rem` }}
          >
            <p className="border-b border-faltkant pb-1.5 text-xs font-medium text-svag sm:text-sm">{avdelning.namn}</p>
            <ol className="mt-1 flex flex-wrap">
              {avdelning.steg.map((steg) => (
                <li key={steg.nr} className="min-w-0 flex-1 basis-13">
                  <a
                    href={steg.href}
                    aria-current={steg.nr === aktuellt ? 'step' : undefined}
                    className="group flex h-full min-h-11 flex-col items-center gap-1.5 rounded-md py-2 text-center text-svag transition-colors duration-150 hover:bg-upphojd hover:text-skrift aria-[current=step]:text-skrift"
                  >
                    <span
                      className={klassnamn(
                        'grid size-8 place-items-center rounded-full border border-faltkant font-tal text-base font-medium',
                        'group-aria-[current=step]:border-accent group-aria-[current=step]:bg-accent group-aria-[current=step]:text-pa-accent',
                      )}
                    >
                      {steg.nr}
                    </span>
                    <span className="max-w-full text-xs leading-tight wrap-break-word sm:text-base">{steg.namn}</span>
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
