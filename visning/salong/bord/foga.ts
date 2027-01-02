// Fogar ihop flera former till en, så att de ritas i ett enda anrop.
import { BufferAttribute, BufferGeometry } from 'three';

/** Alla former ska ha samma slags värden och ett index. De som fogas ihop släpps. */
export function foga(former: readonly BufferGeometry[]): BufferGeometry {
  const ut = new BufferGeometry();
  for (const namn of Object.keys(former[0]!.attributes)) {
    const delar = former.map((form) => form.getAttribute(namn) as BufferAttribute);
    const storlek = delar[0]!.itemSize;
    const alla = new Float32Array(delar.reduce((summa, del) => summa + del.count * storlek, 0));
    let plats = 0;
    for (const del of delar) {
      alla.set(del.array, plats);
      plats += del.count * storlek;
    }
    ut.setAttribute(namn, new BufferAttribute(alla, storlek));
  }
  const index: number[] = [];
  let forsta = 0;
  for (const form of former) {
    const del = form.index!;
    for (let i = 0; i < del.count; i++) index.push(del.getX(i) + forsta);
    forsta += form.getAttribute('position').count;
    form.dispose();
  }
  ut.setIndex(index);
  return ut;
}
