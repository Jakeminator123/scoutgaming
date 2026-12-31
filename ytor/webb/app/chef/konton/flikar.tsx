import { flikar } from '../../../texter/chef/konton.ts';

const VAL = [
  { nyckel: 'spelare', href: '/chef/konton' },
  { nyckel: 'personal', href: '/chef/konton/personal' },
] as const;

/** De två delarna av Konton. Vanliga länkar, med samma utseende som valen i rapporten. */
export function Kontoflikar({ vald }: { vald: (typeof VAL)[number]['nyckel'] }) {
  return (
    <nav aria-label={flikar.namn} className="max-w-full">
      <ul className="inline-flex flex-wrap gap-1 rounded-lg border border-faltkant bg-dampad p-1">
        {VAL.map(({ nyckel, href }) => (
          <li key={nyckel}>
            <a
              href={href}
              aria-current={nyckel === vald ? 'page' : undefined}
              className={
                'inline-flex min-h-11 items-center rounded-md border border-transparent px-4 text-md font-medium text-svag transition-colors duration-150 ' +
                'hover:bg-upphojd hover:text-skrift aria-[current=page]:border-accent aria-[current=page]:bg-accent/10 aria-[current=page]:text-accent'
              }
            >
              {flikar[nyckel]}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
