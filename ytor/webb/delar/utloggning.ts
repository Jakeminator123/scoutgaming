// Vad som händer bakom knappen Logga ut, utan React.
import type { Yta } from '@scout/grund-konton/regler';
import { ettITaget, skicka } from './skicka.ts';

export type Utloggningslage = 'redo' | 'arbetar' | 'fel';

/** Bara exakt { ok: true } är ett ja. */
const lasJa = (ra: unknown): true | null =>
  typeof ra === 'object' && ra !== null && 'ok' in ra && ra.ok === true && Object.keys(ra).length === 1 ? true : null;

/** Loggar ut från en yta. Sidan byts bara efter ett säkert ja: annars tror någon att kontot är stängt när det inte är det. */
export function skapaUtloggning({ yta, visa, gaTill, hamta }: {
  yta: Yta;
  visa: (lage: Utloggningslage) => void;
  gaTill: (adress: string) => void;
  hamta?: typeof fetch;
}): () => Promise<void> {
  return ettITaget(async () => {
    visa('arbetar');
    const utfall = await skicka('/api/konto/logga-ut', { yta }, lasJa, { hamta });
    // Efter ett ja ligger arbetar kvar tills den nya sidan är framme.
    if (utfall.ok) gaTill('/');
    else visa('fel');
  });
}
