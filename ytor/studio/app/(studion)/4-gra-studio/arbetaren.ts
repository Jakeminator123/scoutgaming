// Webbarbetaren bakom Prova egen docka: läser filen och prövar den utanför sidans egen tråd, så att en tung fil aldrig låser sidan.
// Den startas och stängs av filprovet.ts. Inget av det som går fel skrivs någonstans: ett filnamn kan bära ett personnamn.
import { provaDockfil, provaEgenDocka } from '@scout/innehall-dockor/kontroll';
import { forScen } from '@scout/innehall-rigg/kontroll';
import type { Filsvar } from './filprovet.ts';

function prova(fil: Uint8Array<ArrayBuffer>): Filsvar {
  const prov = provaEgenDocka(fil);
  if (prov.besked === 'oppnas-inte') return { prov, innehall: null, hojd: null };
  if (prov.besked !== 'delar') return { prov, innehall: fil.buffer, hojd: null };
  // En docka som delar ställs av rörelserna. Höjden i filen går då bara att läsa här.
  const mottagen = provaDockfil(fil);
  return { prov, innehall: forScen(fil), hojd: mottagen.lage === 'mottagen' ? mottagen.kallhojdMm / 1000 : null };
}

addEventListener('message', async ({ data }: MessageEvent<Blob>) => {
  let svar: Filsvar;
  try {
    svar = prova(new Uint8Array(await data.arrayBuffer()));
  } catch {
    svar = { skal: 'ingen-kontroll' };
  }
  // Innehållet byter ägare och kopieras aldrig.
  postMessage(svar, { transfer: 'innehall' in svar && svar.innehall ? [svar.innehall] : [] });
});
