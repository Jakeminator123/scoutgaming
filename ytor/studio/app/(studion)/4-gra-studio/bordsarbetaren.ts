// Webbarbetaren bakom Prova eget bord: läser filen, prövar den som arbetaren.ts och mäter den utanför sidans egen tråd, så att en tung fil
// aldrig låser sidan. Den startas och stängs av filprovet.ts. Inget av det som går fel skrivs någonstans: ett filnamn kan bära ett personnamn.
import { provaEgenDocka } from '@scout/innehall-dockor/kontroll';
import { matBord } from '@scout/visning-scen3d/bordsmatning';
import type { Bordsfilsvar } from './filprovet.ts';

async function prova(innehall: ArrayBuffer): Promise<Bordsfilsvar> {
  // Den säger om filen går att öppna och rita. Det en docka saknar betyder inget för ett bord.
  const prov = provaEgenDocka(new Uint8Array(innehall));
  if (prov.besked === 'oppnas-inte') return { skal: prov.skal };
  try {
    return { innehall, stallning: await matBord(innehall) };
  } catch {
    return { skal: 'gar-inte-att-visa' };
  }
}

addEventListener('message', async ({ data }: MessageEvent<Blob>) => {
  let svar: Bordsfilsvar;
  try {
    svar = await prova(await data.arrayBuffer());
  } catch {
    svar = { skal: 'ingen-kontroll' };
  }
  // Innehållet byter ägare och kopieras aldrig.
  postMessage(svar, { transfer: 'innehall' in svar ? [svar.innehall] : [] });
}, { once: true });
