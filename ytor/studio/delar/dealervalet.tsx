import { MENYORD } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';

/** `href` är hela adressen, med /studio. */
export type Dealerlank = { id: string | null; namn: string; href: string };

/** Dealern väljs med en länk, så att en skickad adress visar samma sida. Den valda ligger på ett ljust piller, som i menyn. `vald` är undefined när ingen är det. */
export function Dealervalet({ namn, dealrar, vald }: { namn: string; dealrar: readonly Dealerlank[]; vald: string | null | undefined }) {
  return (
    <nav aria-label={namn}>
      <ul className="-mx-3.5 flex flex-wrap gap-y-1">
        {dealrar.map(({ id, namn: dealern, href }) => (
          <li key={id ?? ''} className="min-w-0 max-w-full">
            <a href={href} aria-current={id === vald ? 'page' : undefined} className={klassnamn(MENYORD, 'max-w-full whitespace-normal')}>
              <span className="min-w-0 wrap-anywhere">{dealern}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
