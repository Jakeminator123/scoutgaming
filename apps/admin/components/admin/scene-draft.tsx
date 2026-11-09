import type { StudioLane } from '../../../../packages/presentation/contracts/studio-model.mjs';

export type DraftChoice = 'mine' | 'latest';
export type DraftPart = 'label' | 'content';
export type DraftChoices = Partial<Record<DraftPart, DraftChoice>>;
export const DRAFT_PARTS: Record<DraftPart, string> = {
  label: 'Namn', content: 'Bild, placering och klipp',
};

const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value)
    .filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`;
  return JSON.stringify(value) ?? 'undefined';
};
const content = ({ label: _label, ...rest }: StudioLane) => rest;

/** Rebase only the selected scene. Geometry, layers and clips stay together: mixing
 * those independently could bind one dealer's measurements to another dealer.
 * The caller keeps the original draft until every conflicting part is chosen. */
export function reconcileSceneDraft(base: StudioLane, mine: StudioLane, latest: StudioLane, choices: DraftChoices = {}) {
  if (base.id !== mine.id || base.id !== latest.id) throw new Error('Scenen har en annan identitet. Ditt utkast finns kvar.');
  const conflicts: DraftPart[] = [];
  const pick = <T,>(part: DraftPart, before: T, local: T, remote: T): T => {
    const changedHere = canonical(before) !== canonical(local);
    const changedThere = canonical(before) !== canonical(remote);
    if (!changedHere) return remote;
    if (!changedThere || canonical(local) === canonical(remote)) return local;
    conflicts.push(part);
    return choices[part] === 'latest' ? remote : local;
  };
  // Namnet trimmas vid sparning, så mellanslag i kanten är ingen skillnad.
  const label = pick('label', base.label.trim(), mine.label.trim(), latest.label.trim());
  const rest = pick('content', content(base), content(mine), content(latest));
  return { draft: structuredClone({ ...rest, label }) as StudioLane, conflicts,
    unresolved: conflicts.filter(part => !choices[part]) };
}

/** Saving is still subject to the server's revision and reference validation. */
export function isRevisionConflict(problem: unknown): boolean {
  return Boolean(problem && typeof problem === 'object' && 'statusCode' in problem && problem.statusCode === 409);
}
