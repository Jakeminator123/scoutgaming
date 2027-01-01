// Webbarbetaren bakom Prova egen docka: läser filen och prövar den utanför sidans egen tråd, så att en tung fil aldrig låser sidan.
// Den startas och stängs av filprovet.ts. Inget av det som går fel skrivs någonstans: ett filnamn kan bära ett personnamn.
import { provaDockfil, provaEgenDocka, rorelsernaPassar } from '@scout/innehall-dockor/kontroll';
import { type Bakning, stallningVid } from '@scout/innehall-rigg/bakfil';
import { forScen } from '@scout/innehall-rigg/kontroll';
import type { Filsvar, Vilfraga } from './filprovet.ts';

/** Sidan hämtar vilan, för den har adressen och klockan. Här blir den en ställning. */
const fragaEfterVilan = (): Promise<Bakning | null> =>
  new Promise((klar) => {
    addEventListener('message', ({ data }: MessageEvent<Bakning | null>) => klar(data), { once: true });
    postMessage('vilan' satisfies Vilfraga);
  });

async function prova(fil: Uint8Array<ArrayBuffer>): Promise<Filsvar> {
  const prov = provaEgenDocka(fil);
  if (prov.besked === 'oppnas-inte') return { prov, innehall: null, hojd: null, passar: false };
  if (prov.besked !== 'delar') return { prov, innehall: fil.buffer, hojd: null, passar: false };
  // En docka som delar ställs av rörelserna. Höjden i filen går då bara att läsa här.
  const mottagen = provaDockfil(fil);
  const innehall = forScen(fil);
  const vila = await fragaEfterVilan();
  const passar = vila !== null && rorelsernaPassar(new Uint8Array(innehall), stallningVid(vila, vila.huvud.tider.at(-1)!));
  return { prov, innehall, hojd: mottagen.lage === 'mottagen' ? mottagen.kallhojdMm / 1000 : null, passar };
}

// Det första som kommer är filen, och det andra vilan.
addEventListener('message', async ({ data }: MessageEvent<Blob>) => {
  let svar: Filsvar;
  try {
    svar = await prova(new Uint8Array(await data.arrayBuffer()));
  } catch {
    svar = { skal: 'ingen-kontroll' };
  }
  // Innehållet byter ägare och kopieras aldrig.
  postMessage(svar, { transfer: 'innehall' in svar && svar.innehall ? [svar.innehall] : [] });
}, { once: true });
