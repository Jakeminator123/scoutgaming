// Dockan vid bordet som redan visas i steg 4: en enda, för korten och för en hel hand. Spelaren av ett kort är kartans, och den
// här filen ger den bara den öppna scenen.
import type { Bakning } from '@scout/innehall-rigg/bakfil';
import type { Docka, Dockval, Uppspelare } from '@scout/visning-scen3d';
import { type Dockscen, skapaDockscen, type Spellage, type Spelunderlag } from '../3-rorelser/dockscen.ts';
import { VILANS_FIL } from '../3-rorelser/leden.ts';

/** Så länge får vilan hämtas till en hand, i ms. Utan den syns dockan först när hon rör sig. */
const VILANS_TID = 4000;

export type Dockan = Dockscen & {
  /**
   * Samma docka som korten har, till en hel hand, och null när hon inte går att hämta. Kortet som hämtas eller spelas ritar inget
   * mer. Nästa `spela` tar tillbaka henne, och då ritar handen inget mer.
   */
  tillHanden(): Promise<Docka | null>;
};

/** En bakad rörelse. Null när den saknas, är trasig eller avbryts. */
export async function lasRorelse(adress: string, avbrott: AbortSignal, hamta: typeof fetch = fetch): Promise<Bakning | null> {
  try {
    const [{ lasBakning }, svar] = await Promise.all([import('@scout/innehall-rigg/bakfil'), hamta(adress, { signal: avbrott })]);
    // Ett nej läses också till slutet, annars står hämtningen öppen och avbryts långt senare.
    const innehall = new Uint8Array(await svar.arrayBuffer());
    return svar.ok ? await lasBakning(innehall) : null;
  } catch {
    return null;
  }
}

/** Dockan, så länge den som lånar har henne. */
const lan = (docka: Docka, har: () => boolean): Docka => ({
  ...docka,
  spela(led, val) {
    if (har()) docka.spela(led, val);
  },
  stall(ruta) {
    if (har()) docka.stall(ruta);
  },
});

/**
 * Samma regler som på kartan: inget hämtas före det första trycket, det senaste trycket gäller, och en rörelse som saknas stoppar
 * aldrig kortet. `uppspelare` ska vara klar. `stang` tar bort dockan och korten, aldrig scenen. `hamta` är till för provet.
 *
 * `egen` är en docka som redan står där. Då hämtas aldrig docka.glb, och `stang` lämnar henne kvar: hon ägs av egen-docka.ts.
 */
export function skapaDockan(uppspelare: Uppspelare, dockfiler: string, vidLage: (lage: Spellage) => void, { egen = null, ...val }: { hamta?: typeof fetch; egen?: Docka | null } = {}): Dockan {
  // En andra docka på scenen tar bort den första, så alla väntar på samma. Null före den första, och när hon inte gick att hämta.
  let dockan: Promise<Docka> | null = egen && Promise.resolve(egen);
  let framme: Docka | null = null;
  let stangd = false;
  /** Den som har dockan nu: korten, eller en viss hand. Bara den ritar. */
  const korten = Symbol('korten');
  let har = korten;

  const stallFram = (dockval: Dockval): Promise<Docka> =>
    (dockan ??= (async () => {
      try {
        // Ett anrop efter `stang` hade tagit bort dockan som kom i stället.
        const ny = stangd ? null : await uppspelare.docka(dockval);
        if (!stangd && ny) return (framme = ny);
        ny?.stang();
        throw new Error('Dockan togs bort innan hon var klar.');
      } catch (fel) {
        dockan = null;
        throw fel;
      }
    })());

  // Ytan, bordet och tillbehören skickas bara vidare till skapaUppspelare, som här inte läser dem: scenen har dem redan.
  const redan = {} as Omit<Spelunderlag, 'dockfiler'> & { readonly yta: HTMLCanvasElement };
  /** Den öppna scenen, så som dockscenen får använda den. Skon och slasken är sidans val. */
  const scenen: Uppspelare = {
    ...uppspelare,
    klar: Promise.resolve(),
    bytTillbehor() {},
    docka: async (dockval) => lan(await stallFram(dockval), () => har === korten),
    lagg(bild) {
      if (har === korten) uppspelare.lagg(bild);
    },
    stang() {},
  };
  const kortens = skapaDockscen(
    redan.yta,
    { ...redan, dockfiler },
    (lage) => {
      if (har === korten) vidLage(lage);
    },
    { ...val, ladda: async () => ({ skapaUppspelare: () => scenen }) },
  );

  return {
    spela(folj) {
      har = korten;
      return kortens.spela(folj);
    },
    async tillHanden() {
      const min = Symbol('handen');
      har = min;
      vidLage({ slag: 'tom' });
      try {
        const docka = await (dockan ??
          stallFram({ fil: `${dockfiler}docka.glb`, vila: await lasRorelse(dockfiler + VILANS_FIL, AbortSignal.timeout(VILANS_TID), val.hamta) }));
        return lan(docka, () => har === min);
      } catch {
        return null;
      }
    },
    stang() {
      stangd = true;
      kortens.stang();
      framme?.stang();
      uppspelare.lagg({ kort: [] });
    },
  };
}
