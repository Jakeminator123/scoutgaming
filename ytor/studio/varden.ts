// Ren kod: webbens adress, och huvudena som säger den till sidorna. Proxyn läser den genom lagerval.ts, och får inte läsa miljo.ts.

/** Adressens origin, eller null när värdet inte går att använda. http går bara för den egna datorn. */
export function ursprung(varde: string | undefined): string | null {
  const url = URL.parse(varde ?? '');
  const duger = url?.protocol === 'https:' || (url?.protocol === 'http:' && url.hostname === 'localhost');
  return url && duger && url.origin === varde ? varde : null;
}

/**
 * En ny kopia som säger besökarens adress, för en sida. Bakom webbens vidareskick är värden studions egen, och den nekar
 * grund/konton. Rutterna har i stället valet annanVard, i miljo.ts. Därför skyddar värdprövningen inte här. Kvar är
 * sessionen, kakan som bara följer med till webbens adress, och origin och sec-fetch-*, som aldrig skrivs om.
 */
export function publikaHuvuden(huvuden: Headers, publik: string): Headers {
  const { host, protocol } = new URL(publik);
  const nya = new Headers([...huvuden]);
  nya.set('host', host);
  nya.set('x-forwarded-host', host);
  nya.set('x-forwarded-proto', protocol.slice(0, -1));
  return nya;
}
