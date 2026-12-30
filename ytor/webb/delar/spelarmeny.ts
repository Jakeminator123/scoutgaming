// Valen i spelarens meny. En sida som inte finns än visas inte alls, så ingen länk är död.
const VAL = ['/profil', '/historik'] as const;
export type Menyvag = (typeof VAL)[number];

/** finns kommer ur sidor.ts. När raden där förlorar kommer dyker valet upp av sig självt. */
export function spelarmeny(finns: (vag: Menyvag) => boolean): readonly Menyvag[] {
  return VAL.filter((vag) => finns(vag));
}
