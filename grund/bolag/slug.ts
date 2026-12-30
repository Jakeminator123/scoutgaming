// Dörren @scout/grund-bolag/slug. Ren kod: adressens form, upptagna namn och valet av bolag ur adressen.

/** Varje första led i en adress som en sida redan har. Ett bolag får inte heta så. */
export const UPPTAGNA: readonly string[] = Object.freeze([
  'chef', 'spelbolag', 'logga-in', 'studio', 'lobby', 'api', 'profil', 'historik', 'shared-room', '_next', 'visning',
]);

/** Samma form som databasens spärr. */
const FORM = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const LANGST = 63;

export function arBolagsslug(varde: unknown): varde is string {
  return typeof varde === 'string' && varde.length <= LANGST && FORM.test(varde) && !UPPTAGNA.includes(varde);
}

/** Tar alla värden som adressen har för bolaget. undefined: inget valt. null: nej, det var inte exakt ett giltigt. */
export function begartBolag(varden: readonly string[]): string | null | undefined {
  if (varden.length === 0) return undefined;
  const [slug] = varden;
  return varden.length === 1 && arBolagsslug(slug) ? slug : null;
}
