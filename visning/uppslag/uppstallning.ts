// Mått för uppslagen. Ren kod.

/** Rubrikens storlek. Ett ord på tolv tecken ryms inte i den största på en telefon, och en lång rubrik tar hela skärmen. */
export function rubrikstorlek(rubrik: string): string {
  if (rubrik.length > 34) return 'text-sidrubrik';
  return rubrik.split(/\s/).some((ord) => ord.length >= 12) ? 'text-sidrubrik lg:text-storrubrik' : 'text-storrubrik';
}

/** För sidans enda uppslag: det fyller skärmen och lämnar plats åt sidfoten, så att sidan är precis en skärm när texten ryms. Sidfoten är knappt 4,875 rem hög. */
export const ENSKARM = { som: 'main', className: 'min-h-[calc(100svh-4.875rem)] staende:flex-1' } as const;
