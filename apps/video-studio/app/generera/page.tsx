import type { Metadata } from 'next';
import { runsOnVercel } from '../../lib/platform.mjs';
import { Ambient, SiteBar } from '../../scene/chrome';
import { GenerationPanel } from './generation-panel';

export const metadata: Metadata = { title: 'Generera · Videostudio' };
export const dynamic = 'force-dynamic';

type Search = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (typeof value === 'string' && value.length <= 200 ? value : undefined);

/** Bara panelen. Förval via adressen: ?recept=&fack=&plats=&bord=&dealer=&variant= (studion dockar samma panel).
 *  På webben ligger journalen och resultaten i studions lager. */
export default async function GenereraPage({ searchParams }: { searchParams: Promise<Search> }) {
  const query = await searchParams, web = runsOnVercel();
  return <div className="vs-studio vs-sg">
    <Ambient />
    <SiteBar current="generera" web={web} />
    <main className="vs-generate">
      <GenerationPanel recipeId={one(query.recept)} slot={one(query.fack)} target={one(query.plats)} tableId={one(query.bord)} dealerId={one(query.dealer)} variant={one(query.variant)} web={web} />
    </main>
  </div>;
}
