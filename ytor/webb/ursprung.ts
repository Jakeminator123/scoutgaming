// Ren kod: prövar en adress ur inställningarna.

/** Adressens origin, eller null när värdet inte går att använda. http går bara för den egna datorn. */
export function ursprung(varde: string | undefined): string | null {
  const url = URL.parse(varde ?? '');
  const duger = url?.protocol === 'https:' || (url?.protocol === 'http:' && url.hostname === 'localhost');
  return url && duger && url.origin === varde ? varde : null;
}
