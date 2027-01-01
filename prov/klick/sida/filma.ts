// Sidan som ritar åt filma-dockan.ts. Den hämtar bara de två 3D-filerna, och allt annat lämnas in ruta för ruta.
import { type Inspelning, skapaInspelning } from '@scout/visning-scen3d/inspelning';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';

/** Det som filma-dockan.ts når i sidan. */
export type Filmstudio = { readonly inspelning: Promise<Inspelning> };

const { bredd, hojd } = Object.fromEntries(new URL(import.meta.url).searchParams);
const inspelning = skapaInspelning({
  docka: '/docka.glb', bord: '/bord.glb', bild: { bredd: Number(bredd), hojd: Number(hojd) }, tillbehor: { sko: SKOR[0]!, slask: SLASKAR[0]! },
});
// Felet hämtas av den som väntar. Här ska det inte också bli ett fel i konsolen.
inspelning.catch(() => {});
Object.assign(globalThis, { inspelning } satisfies Filmstudio);
