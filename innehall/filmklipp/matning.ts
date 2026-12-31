// Hur mycket bilden hoppar vid ett snitt, och om en kodad film har fått upprepade rutor. Bara räkning. Förlagorna är casino
// 27cce132d, filmen/efterarbete/ankaravstand.ts och dubbletter.ts.
import { arGron } from './gront.ts';

/** Ett mindre steg än så här i källan är ingen rörelse, i medelskillnad 0 till 255. */
const STILLA = 0.02;

/**
 * Medelskillnaden mellan två lika stora rutor i rgb24, 0 till 255. `bild` räknar allt utom det som är grönt i båda. `gront` är
 * skillnaden i det gröna för sig, och null när inget är grönt i båda.
 */
export function hoppMellan(a: Uint8Array, b: Uint8Array): { readonly bild: number; readonly gront: number | null } {
  if (a.length === 0 || a.length % 3 !== 0 || a.length !== b.length) throw new Error('De två rutorna ska vara lika stora och ha tre tal per punkt.');
  let [bild, gront, grona] = [0, 0, 0];
  for (let i = 0; i < a.length; i += 3) {
    const skillnad = Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!);
    if (arGron(a, i) && arGron(b, i)) {
      gront += skillnad;
      grona++;
    } else bild += skillnad;
  }
  // Bilden delas med alla punkter, så att talet inte sjunker när handen är större.
  return { bild: bild / a.length, gront: grona === 0 ? null : gront / (3 * grona) };
}

/**
 * Rutorna i klippet, från 0, som är lika rutan före fast källan rör sig där. Stegen är `bild` ur hoppMellan, ruta för ruta: det
 * första går från ruta 0 till ruta 1. Båda filmerna läses i liten bild, 160 punkter bred. Annars drunknar stegen i kodningens brus.
 */
export function upprepadeRutor(kallansSteg: readonly number[], klippetsSteg: readonly number[]): readonly number[] {
  if (kallansSteg.length !== klippetsSteg.length) throw new Error('Källan och klippet ska ha lika många rutor.');
  return klippetsSteg.flatMap((steg, i) => {
    const kallan = kallansSteg[i]!;
    const intill = Math.max(klippetsSteg[i - 1] ?? 0, klippetsSteg[i + 1] ?? 0);
    const kallanIntill = Math.min(kallansSteg[i - 1] ?? Infinity, kallansSteg[i + 1] ?? Infinity);
    // Står källan själv nästan stilla en ruta är det ingen upprepning.
    const kallanRorSig = kallan >= STILLA && kallan >= kallanIntill / 2;
    return kallanRorSig && steg <= kallan / 10 && steg <= intill / 10 ? [i + 1] : [];
  });
}
