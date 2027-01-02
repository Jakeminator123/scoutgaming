// Dockan vid bordet i klippkortet, utan React. Inget hämtas före det första trycket. Sedan är scenen kvar tills den stängs.
//
// En rörelse som inte går att spela stoppar aldrig de andra: dess kort läggs ändå. Förlagan är prov/klick/sida/dealern.ts.
import type { Bord, Tillbehor } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import type { Bakning } from '@scout/innehall-rigg/bakfil';
import type { Bordskort, Docka, Dockled, Niva, Uppspelare } from '@scout/visning-scen3d';
import { kartan as ord } from '../../../texter/kartan.ts';
import type { Vald } from './grannar.ts';
import { delaDarDeInteMots, planera, VILANS_FIL } from './leden.ts';

/**
 * `dockfiler` är början på adressen: där ligger docka.glb och en fil per väg, med namnet ur `filnamn`. En egen docka har sina filer
 * under egna id:n: då är `docka` hela adressen till hennes fil och `vila` filen med hennes vila.
 */
export type Spelunderlag = {
  readonly bordsfil: string; readonly dockfiler: string; readonly bord: Bord; readonly sko: Tillbehor; readonly slask: Tillbehor;
  readonly docka?: string; readonly vila?: string;
};

/**
 * `spelade` är filnamnen i hela följden, i ordning. `namn` är rörelserna som dockan gör och `saknas` de som inte gick att spela, som
 * de står på kartan. Utan docka görs ingen.
 */
export type Spellage =
  | { readonly slag: 'tom' | 'hamtar' }
  | {
      readonly slag: 'spelar' | 'klar'; readonly spelade: readonly string[]; readonly namn: readonly string[]; readonly saknas: readonly string[];
      readonly utanDocka: boolean;
    }
  | { readonly slag: 'fel'; readonly mening: string };

export type Dockscen = {
  /** Det senaste trycket gäller. Nekas aldrig: hur det gick står i läget. */
  spela(folj: readonly Vald[]): Promise<void>;
  stang(): void;
};

/** Utan skugga: rutan är liten, och hela utseendet visas i steg 4. */
const NIVA: Niva = 'enkel';
/** Så länge får en rörelse hämtas, svaret och innehållet tillsammans, i ms. */
const LANGSTA_HAMTNING = 15_000;
/** Så länge får 3D-koden hämtas, i ms. Samma gräns som bordets och dockans filer har i visning/scen3d. */
const LANGSTA_KOD = 30_000;

/** Nekas när tiden är ute. En import går inte att avbryta, och kan annars vänta för alltid. */
function inom<T>(ms: number, vad: Promise<T>): Promise<T> {
  const { promise: forSent, reject } = Promise.withResolvers<never>();
  const klocka = setTimeout(() => reject(new Error('Det tog för lång tid.')), ms);
  return Promise.race([vad, forSent]).finally(() => clearTimeout(klocka));
}

/** `hamta` och `ladda` är till för provet: nätet och 3D-koden. */
export function skapaDockscen(
  yta: HTMLCanvasElement,
  { bordsfil, dockfiler, bord, sko, slask, docka: dockfil = `${dockfiler}docka.glb`, vila: vilfil = VILANS_FIL }: Spelunderlag,
  vidLage: (lage: Spellage) => void,
  { hamta = fetch, ladda = () => import('@scout/visning-scen3d') }: {
    hamta?: typeof fetch;
    ladda?: () => Promise<Pick<typeof import('@scout/visning-scen3d'), 'skapaUppspelare'>>;
  } = {},
): Dockscen {
  const rorelser = new Map<string, Promise<Bakning | null>>();
  let oppen: Uppspelare | null = null;
  let scenen: Promise<Uppspelare> | null = null;
  let dockan: Promise<Docka | null> | null = null;
  let stangd = false;
  /** Räknas upp för varje tryck, så att en långsam hämtning inte går före ett senare tryck. */
  let senaste = 0;

  const las = async (fil: string): Promise<Bakning | null> => {
    try {
      const [{ lasBakning }, svar] = await Promise.all([
        inom(LANGSTA_HAMTNING, import('@scout/innehall-rigg/bakfil')),
        hamta(dockfiler + fil, { signal: AbortSignal.timeout(LANGSTA_HAMTNING) }),
      ]);
      if (svar.ok) return await lasBakning(new Uint8Array(await svar.arrayBuffer()));
    } catch {
      // Läget säger vilken rörelse det gäller. Felets egen text är på engelska.
    }
    rorelser.delete(fil);
    return null;
  };
  /** Null när filen saknas, är trasig eller hänger. Den hämtas då igen vid nästa tryck. */
  const rorelsen = (fil: string): Promise<Bakning | null> => {
    const redan = rorelser.get(fil) ?? las(fil);
    rorelser.set(fil, redan);
    return redan;
  };

  const stangScenen = (): void => {
    const den = oppen;
    [oppen, scenen, dockan] = [null, null, null];
    den?.stang();
  };

  const oppna = async (): Promise<Uppspelare> => {
    const dorr = await inom(LANGSTA_KOD, ladda()).catch(() => null);
    if (!dorr) throw new Error(ord.gickInte);
    if (stangd) throw new Error('Scenen stängdes innan den var hämtad.');
    const denna = dorr.skapaUppspelare({
      yta,
      scen: {
        sceneId: 'kartan', version: 1, dealer: { slag: 'stillbild' }, bord, mattversion: MATT.version, platsversion: PLATSVERSION,
        bakgrund: { slag: 'studio' }, sko, slask, stol: null, stillbild: null,
      },
      filer: { bord: bordsfil },
      niva: NIVA,
      fel(mening) {
        if (oppen !== denna) return;
        senaste++;
        stangScenen();
        vidLage({ slag: 'fel', mening });
      },
    });
    oppen = denna;
    denna.bytTillbehor({ sko, slask });
    await denna.klar;
    return denna;
  };
  const scen = (): Promise<Uppspelare> =>
    (scenen ??= oppna().catch((fel: unknown) => {
      stangScenen();
      throw fel;
    }));

  /** Null när dockan inte går att hämta. Nästa tryck försöker igen. */
  const stallFram = (uppspelare: Uppspelare): Promise<Docka | null> =>
    (dockan ??= rorelsen(vilfil).then((vila) => uppspelare.docka({ fil: dockfil, vila })).catch(() => (dockan = null)));

  return {
    async spela(folj) {
      if (stangd) return;
      const mitt = ++senaste;
      const galler = (): boolean => !stangd && mitt === senaste;
      vidLage({ slag: 'hamtar' });
      try {
        const { led, bord: fore } = planera(folj);
        const [[uppspelare, docka], bakningar] = await Promise.all([
          scen().then(async (den) => [den, await stallFram(den)] as const),
          Promise.all(led.map(({ fil }) => rorelsen(fil))),
        ]);
        if (!galler()) return;

        const saknas = new Set(led.filter((_, nr) => !bakningar[nr]).map(({ namn }) => namn));
        const visa = (slag: 'spelar' | 'klar'): void =>
          vidLage({
            slag, spelade: led.map(({ fil }) => fil), namn: docka ? led.map(({ namn }) => namn).filter((namn) => !saknas.has(namn)) : [],
            saknas: [...saknas], utanDocka: !docka,
          });
        const dockled = led.map(({ lagger, tar }, nr): Dockled => ({ bakning: bakningar[nr]!, lagger, tar }));
        if (!docka) {
          uppspelare.lagg({ ...fore, kort: dockled.reduce(efter, fore.kort) });
          return visa('klar');
        }

        const delar = delaDarDeInteMots(dockled);
        const starta = (nr: number): void => {
          const delen = delar[nr];
          if (!delen) return visa('klar');
          // Bara den första får korten som låg från början. Sedan ligger det som de förra delarna har lagt.
          const val = { ...(nr === 0 ? { bord: fore } : {}), klar: () => void (galler() && starta(nr + 1)) };
          try {
            docka.spela(delen, val);
          } catch {
            // Filen gick att läsa men är gjord för en annan docka. Den glöms, och delens kort läggs ändå.
            const fran = delar.slice(0, nr).flat().length;
            for (const { fil, namn } of led.slice(fran, fran + delen.length)) {
              rorelser.delete(fil);
              saknas.add(namn);
            }
            docka.spela(delen.map((ett) => ({ ...ett, bakning: null })), val);
          }
          visa('spelar');
        };
        starta(0);
      } catch (fel) {
        if (galler()) vidLage({ slag: 'fel', mening: fel instanceof Error && fel.message ? fel.message : ord.gickInte });
      }
    },
    stang() {
      stangd = true;
      stangScenen();
    },
  };
}

/** Korten efter ett led, när ingen docka kan lägga dem. Det som tas försvinner först: ett vänt kort tas och läggs igen. */
const efter = (kort: readonly Bordskort[], { lagger, tar = [] }: Dockled): readonly Bordskort[] =>
  [...kort.filter(({ id }) => !tar.includes(id)), ...(lagger ? [lagger] : [])];
