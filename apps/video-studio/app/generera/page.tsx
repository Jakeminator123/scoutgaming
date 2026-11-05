import type { Metadata } from 'next';
import { GenerationPanel } from './generation-panel';

export const metadata: Metadata = { title: 'Generera · Videostudio' };

type Search = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (typeof value === 'string' && value.length <= 200 ? value : undefined);

/** Bara panelen. Förval via adressen: ?recept=&fack=&plats=&bord=&dealer= */
export default async function GenereraPage({ searchParams }: { searchParams: Promise<Search> }) {
  const query = await searchParams;
  return (
    <GenerationPanel recipeId={one(query.recept)} slot={one(query.fack)} target={one(query.plats)} tableId={one(query.bord)} dealerId={one(query.dealer)} />
  );
}
