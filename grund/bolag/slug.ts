// Dörren @scout/grund-bolag/slug. Ren kod: adressens form, upptagna namn och valet av bolag ur adressen.
// Signaturer ur förberedelsen: funktionerna kastar tills del D har skrivit dem.

/** Varje första led i en adress som en sida redan har. Ett bolag får inte heta så. */
export const UPPTAGNA: readonly string[] = Object.freeze([
  'chef', 'spelbolag', 'logga-in', 'studio', 'lobby', 'api', 'profil', 'historik', 'shared-room', '_next', 'visning',
]);

export function arBolagsslug(_varde: unknown): _varde is string {
  throw new Error('arBolagsslug är inte skriven än.');
}

/** undefined: inget valt. null: nej. */
export function begartBolag(_varden: readonly string[]): string | null | undefined {
  throw new Error('begartBolag är inte skriven än.');
}
