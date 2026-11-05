import type { Metadata } from 'next';
import { RUNWAY_WEB_MESSAGE } from '../../lib/runway/routes.mjs';
import { skapaUrl } from '../../lib/base-path.mjs';
import { runsOnVercel } from '../../lib/platform.mjs';
import { GenerationPanel } from './generation-panel';

export const metadata: Metadata = { title: 'Generera · Videostudio' };
export const dynamic = 'force-dynamic';

type Search = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (typeof value === 'string' && value.length <= 200 ? value : undefined);

/** Bara panelen. Förval via adressen: ?recept=&fack=&plats=&bord=&dealer=&variant= (studion dockar samma panel).
 *  På webben finns ingen Runway-journal ännu (R3): sidan säger det i stället för att visa panelen. */
export default async function GenereraPage({ searchParams }: { searchParams: Promise<Search> }) {
  if (runsOnVercel()) {
    return <main className="vs-overview-body">
      <h1>Generera</h1>
      <p>{RUNWAY_WEB_MESSAGE} Planera och skicka jobb i studion på datorn; på webben kommer genereringen när journalen ligger i lagret.</p>
      <p><a className="vs-btn" href={skapaUrl('/scen')}>Till studion</a></p>
    </main>;
  }
  const query = await searchParams;
  return (
    <GenerationPanel recipeId={one(query.recept)} slot={one(query.fack)} target={one(query.plats)} tableId={one(query.bord)} dealerId={one(query.dealer)} variant={one(query.variant)} />
  );
}
