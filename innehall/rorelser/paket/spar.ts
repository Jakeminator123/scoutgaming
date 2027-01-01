// Läser paketets spår som rörelser, ur mappen med det uppackade paketet. Listan säger vilka klipp som finns och vad de gör.
// lagret.ts ger samma svar ur det privata lagret, och räkningen står i kalla.ts.
import type { Kvitto, Lista } from './format.ts';
import { kravSammaPaket, paketsparUr, sparkallaUr, type Paketspar } from './kalla.ts';
import { lasPaket } from './las.ts';

export type { Paketspar } from './kalla.ts';

export async function lasSpar(mapp: string, lista: Lista, kvitto: Kvitto): Promise<Paketspar> {
  const paket = await lasPaket(mapp);
  kravSammaPaket(paket, kvitto);
  return paketsparUr(sparkallaUr(paket), lista);
}
