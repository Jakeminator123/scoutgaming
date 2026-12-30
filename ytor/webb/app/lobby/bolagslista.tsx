import { PilHoger } from '@scout/visning-utseende/ikoner';
import Link from 'next/link';
import { Spelbild } from '../../delar/spelbild.tsx';
import type { Bolag } from './katalog.ts';
import { lobbyvag } from './lobbyval.ts';

/** Spelbolagen att välja bland. Finns bara i Scouts lobby. */
export function Bolagslista({ namn, bolagen }: { namn: string; bolagen: readonly Bolag[] }) {
  return (
    <ul aria-label={namn} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-3 sm:gap-4">
      {bolagen.map((bolag) => (
        <li key={bolag.slug} className="min-w-0">
          <Link
            href={lobbyvag({ bolag: bolag.slug })}
            prefetch={false}
            className="group relative isolate flex min-h-28 min-w-0 items-end overflow-hidden rounded-xl border border-faltkant p-4 transition-[border-color,translate] duration-200 hover:-translate-y-1 hover:border-accent sm:min-h-44 sm:p-5"
          >
            <span aria-hidden className="absolute inset-0 -z-10 [&>svg]:size-full">
              <Spelbild ton={bolag.slug} />
              <span className="absolute inset-0 bg-linear-to-t from-bakgrund via-bakgrund/60 to-transparent" />
            </span>
            <span className="min-w-0 flex-1 font-rubrik text-2xl font-medium wrap-anywhere">{bolag.namn}</span>
            <PilHoger aria-hidden className="ml-3 size-6 shrink-0 text-accent transition-transform duration-200 group-hover:translate-x-1" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
