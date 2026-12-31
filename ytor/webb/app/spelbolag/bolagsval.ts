// Vad /spelbolag gör med kontots bolag. Ren kod: listan kommer ur minaBolag, som bara har aktiva medlemskap i öppna bolag.

export type Bolagsval<B> = { slag: 'nekad' } | { slag: 'vidare'; till: string } | { slag: 'lista'; bolagen: readonly B[] };

export const bolagetsAdress = (slug: string): string => `/spelbolag/${slug}`;

/** Era spel med beskedet om spelet som just lades ut. Sidan visar bara ett spel som den själv har läst. */
export const utlagtAdress = (slug: string, spel: string): string => `${bolagetsAdress(slug)}?${new URLSearchParams({ utlagt: spel })}`;

/** Utan bolag finns inget att se. Med ett enda finns inget att välja. */
export function valjBolag<B extends { slug: string }>(bolagen: readonly B[]): Bolagsval<B> {
  const [forst, fler] = bolagen;
  if (!forst) return { slag: 'nekad' };
  return fler ? { slag: 'lista', bolagen } : { slag: 'vidare', till: bolagetsAdress(forst.slug) };
}
