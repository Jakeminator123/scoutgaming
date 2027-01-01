// Dockan vid bordet som redan visas i steg 4. Spelaren är kartans, och den här filen ger den bara den öppna scenen.
import type { Docka, Uppspelare } from '@scout/visning-scen3d';
import { type Dockscen, skapaDockscen, type Spellage, type Spelunderlag } from '../3-rorelser/dockscen.ts';

/**
 * Samma regler som på kartan: inget hämtas före det första trycket, det senaste trycket gäller, och en rörelse som saknas stoppar
 * aldrig kortet. `uppspelare` ska vara klar. `stang` tar bort dockan och korten, aldrig scenen. `hamta` är till för provet.
 */
export function skapaDockan(uppspelare: Uppspelare, dockfiler: string, vidLage: (lage: Spellage) => void, val: { hamta?: typeof fetch } = {}): Dockscen {
  // Ytan, bordet och tillbehören skickas bara vidare till skapaUppspelare, som här inte läser dem: scenen har dem redan.
  const redan = {} as Omit<Spelunderlag, 'dockfiler'> & { readonly yta: HTMLCanvasElement };
  return skapaDockscen(redan.yta, { ...redan, dockfiler }, vidLage, { ...val, ladda: async () => ({ skapaUppspelare: () => lana(uppspelare) }) });
}

/** Den öppna scenen, så som dockscenen får använda den. */
function lana(uppspelare: Uppspelare): Uppspelare {
  let dockan: Docka | null = null;
  let stangd = false;
  return {
    ...uppspelare,
    klar: Promise.resolve(),
    // Skon och slasken är sidans val.
    bytTillbehor() {},
    async docka(val) {
      const ny = await uppspelare.docka(val);
      if (stangd) {
        ny.stang();
        throw new Error('Dockan togs bort innan hon var klar.');
      }
      return (dockan = ny);
    },
    stang() {
      stangd = true;
      dockan?.stang();
      uppspelare.lagg({ kort: [] });
    },
  };
}
