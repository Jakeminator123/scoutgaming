// Typsnittet på hjulet och duken. Det kan komma till webbläsaren efter att bilderna är ritade, och då ritas de om.
import type { Texture } from 'three';

export const TYPSNITT = '"Space Grotesk Variable", "Space Grotesk", "Arial Narrow", sans-serif';
const PROV = '700 40px "Space Grotesk Variable"';

/** Ritar om en gång när typsnittet har kommit, om det inte redan fanns eller om bilden är släppt. */
export function narTypsnittetFinns(bild: Texture, rita: () => void): void {
  if (document.fonts.check(PROV)) return;
  let slappt = false;
  bild.addEventListener('dispose', () => void (slappt = true));
  // Utan typsnittet duger reserven, så ett fel är inget att säga till om.
  document.fonts.load(PROV).then((fanns) => void (fanns.length > 0 && !slappt && rita()), () => undefined);
}
