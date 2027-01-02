import { MENYORD } from '@scout/visning-utseende';
import Link from 'next/link';
import { flikar } from '../../../texter/chef/konton.ts';

const VAL = [
  { nyckel: 'spelare', href: '/chef/konton', hall: 'bakat' },
  { nyckel: 'personal', href: '/chef/konton/personal', hall: 'framat' },
] as const;

/** De två delarna av Konton, som ord bredvid varandra. Texten glider åt det håll som ordet ligger. */
export function Kontoflikar({ vald }: { vald: (typeof VAL)[number]['nyckel'] }) {
  return (
    <nav aria-label={flikar.namn} className="max-w-full">
      <ul className="flex flex-wrap gap-1">
        {VAL.map(({ nyckel, href, hall }) => (
          <li key={nyckel}>
            <Link href={href} prefetch={false} transitionTypes={[hall]} aria-current={nyckel === vald ? 'page' : undefined} className={MENYORD}>
              {flikar[nyckel]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
