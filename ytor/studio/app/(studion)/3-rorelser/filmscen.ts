// En filmdealers klipp framför bordet i klippkortet, utan React. Inget hämtas före det första trycket. Sedan är scenen kvar tills den
// stängs.
//
// Ägaren godkänner det hon ser här. Därför visas ett klipp som saknar något aldrig som färdigt: läget säger vad som fattas. Kortet på
// bordet kommer ur rutan på kartan, aldrig ur filmen. Förlagan är dockscen.ts.
import type { Bord, Tillbehor } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import type { Kortspar } from '@scout/innehall-filmklipp/format';
import { provaKortspar } from '@scout/innehall-filmklipp/kontroll';
import type { Filmdealer, Filmhuvud, Filmrorelse, Niva, Uppspelare } from '@scout/visning-scen3d';
import type { Klippfilm } from '../../../klippvalsrutter.ts';
import { kartan as ord } from '../../../texter/kartan.ts';
import type { Vald } from './grannar.ts';
import { planera } from './leden.ts';

/** `filer` är början på filernas adress. Klippets väg läggs till efter ett snedstreck. */
export type Filmunderlag = { readonly filer: string; readonly bordsfil: string; readonly bord: Bord; readonly sko: Tillbehor; readonly slask: Tillbehor };

/**
 * `saknas`: filmen eller kortets spår finns inte i lagret. `trasig`: det går inte att läsa eller visa. `sen`: det kom inte fram i tid.
 * `stannade`: filmen gick inte till slutet. `bordet`: scenen går inte att visa, och då behövs en ny yta.
 */
export type Filmfel = 'saknas' | 'trasig' | 'sen' | 'stannade' | 'bordet';
export type Filmlage =
  | { readonly slag: 'tom' | 'hamtar' | 'spelar' | 'klar' }
  | { readonly slag: 'fel'; readonly fel: Filmfel; readonly mening: string };

export type Filmscen = {
  /** Det senaste trycket gäller. Nekas aldrig: hur det gick står i läget. */
  spela(vald: Vald, film: Klippfilm): Promise<void>;
  stang(): void;
};

/** Utan skugga, som dockans ruta. */
const NIVA: Niva = 'enkel';
/** Så länge får filmen och spåret hämtas, tillsammans, i ms. Och så länge får filmens första bild dröja när den är framme. */
const LANGSTA_HAMTNING = 20_000;
/** Så länge får 3D-koden hämtas, i ms. */
const LANGSTA_KOD = 30_000;

type Dorr = Pick<typeof import('@scout/visning-scen3d'), 'skapaUppspelare' | 'skapaFilmdealer' | 'videohuvud'>;
type Hamtad = { readonly fil: string; readonly rorelse: Filmrorelse; readonly urMinnet: () => Promise<Blob> };

class Filmhinder extends Error {
  readonly fel: Exclude<Filmfel, 'bordet'>;
  constructor(fel: Filmhinder['fel']) {
    super(fel);
    this.fel = fel;
  }
}

/** Kastar ett hinder när filen saknas, är tom eller inte kommer. */
async function hamtaFilen(adress: string, signal: AbortSignal, hamta: typeof fetch): Promise<Blob> {
  let svar: Response;
  let filen: Blob;
  try {
    svar = await hamta(adress, { signal });
    // Ett nej läses också till slutet, annars står hämtningen öppen.
    filen = await svar.blob();
  } catch {
    throw new Filmhinder('sen');
  }
  if (svar.status === 404) throw new Filmhinder('saknas');
  if (!svar.ok) throw new Filmhinder('sen');
  if (filen.size === 0) throw new Filmhinder('trasig');
  return filen;
}

/** Spåret till just klippet. Ett som hör till en annan film hade ritat kortet bredvid handen. */
async function lasSparet(fil: Blob, klippet: Klippfilm): Promise<Kortspar> {
  let spar: unknown;
  try {
    spar = JSON.parse(await fil.text());
  } catch {
    throw new Filmhinder('trasig');
  }
  if (provaKortspar(spar, klippet).length > 0) throw new Filmhinder('trasig');
  return spar as Kortspar;
}

/** `hamta`, `ladda` och `efter` är till för provet: nätet, 3D-koden och klockan. `efter` kör `gor` efter så många ms, och svaret avbryter. */
export function skapaFilmscen(
  yta: HTMLCanvasElement,
  { filer, bordsfil, bord, sko, slask }: Filmunderlag,
  vidLage: (lage: Filmlage) => void,
  {
    hamta = fetch,
    ladda = () => import('@scout/visning-scen3d'),
    efter = (ms, gor) => {
      const klocka = setTimeout(gor, ms);
      return () => clearTimeout(klocka);
    },
  }: { hamta?: typeof fetch; ladda?: () => Promise<Dorr>; efter?: (ms: number, gor: () => void) => () => void } = {},
): Filmscen {
  let oppen: { readonly uppspelare: Uppspelare; dealer: Filmdealer | null } | null = null;
  let scenen: Promise<Filmdealer> | null = null;
  /** Det klipp som hämtades senast, så att *Spela* en gång till inte hämtar det igen. */
  let hamtad: Hamtad | null = null;
  let hamtas = new AbortController();
  /** Filmen som huvudena ska spela, och den sista rutan som någon av dem har visat. */
  let spelas: Hamtad | null = null;
  let sedd = 0;
  let stangd = false;
  /** Räknas upp för varje tryck, så att en långsam hämtning inte går före ett senare tryck. */
  let senaste = 0;

  /** Nekas när tiden är ute, också när det som väntas på inte går att avbryta. */
  const inom = <T>(ms: number, vad: Promise<T>): Promise<T> => {
    const { promise: forSent, reject } = Promise.withResolvers<never>();
    const av = efter(ms, () => reject(new Filmhinder('sen')));
    return Promise.race([vad, forSent]).finally(av);
  };

  const hamtaKlippet = async (klippet: Klippfilm): Promise<Hamtad> => {
    hamtas.abort();
    if (hamtad?.fil === klippet.film) return hamtad;
    const styr = (hamtas = new AbortController());
    const las = (vag: string): Promise<Blob> => hamtaFilen(`${filer}/${vag}`, styr.signal, hamta);
    // Går den ena fel, eller tar tiden slut, avbryts den andra.
    const [film, sparfil] = await inom(LANGSTA_HAMTNING, Promise.all([las(klippet.film), klippet.spar === null ? null : las(klippet.spar)]))
      .finally(() => styr.abort());
    const spar = sparfil && await lasSparet(sparfil, klippet);
    const { film: fil, rutor, slappruta, bilderPerSekund, bild, utsnitt, genomskinlighet } = klippet;
    return (hamtad = {
      fil,
      rorelse: {
        klipp: { adress: fil, bilderPerSekund, bild, utsnitt, genomskinlighet }, rutor, slappruta,
        // Dragen är ett kort var, och i en ruta syns bara ett av dem.
        spar: Array.from({ length: rutor }, (_, ruta) => spar?.drag.find((drag) => drag.rutor[ruta])?.rutor[ruta] ?? null),
      },
      urMinnet: async () => film,
    });
  };

  const stangScenen = (): void => {
    const den = oppen;
    [oppen, scenen] = [null, null];
    den?.dealer?.stang();
    den?.uppspelare.stang();
  };

  const oppna = async (): Promise<Filmdealer> => {
    const dorr = await inom(LANGSTA_KOD, ladda()).catch(() => null);
    if (!dorr) throw new Error(ord.gickInte);
    if (stangd) throw new Error('Scenen stängdes innan den var hämtad.');
    const uppspelare = dorr.skapaUppspelare({
      yta,
      scen: {
        sceneId: 'kartan', version: 1, dealer: { slag: 'stillbild' }, bord, mattversion: MATT.version, platsversion: PLATSVERSION,
        // Inte steg 4:s förval: det är lika grönt som skärmen dealern filmas mot, och då syns inte en dålig kant.
        bakgrund: { slag: 'studio' }, sko, slask, stol: null, stillbild: null,
      },
      filer: { bord: bordsfil },
      niva: NIVA,
      fel(mening) {
        if (oppen !== denna) return;
        senaste++;
        stangScenen();
        vidLage({ slag: 'fel', fel: 'bordet', mening });
      },
    });
    /** Ett huvud som minns hur långt filmen har kommit. Huvudena till en film delar `urMinnet`, så adressen i minnet släpps med dem. */
    const huvud = (): Filmhuvud => {
      const det = dorr.videohuvud(spelas!.urMinnet);
      return {
        ...det,
        ruta() {
          const ruta = det.ruta();
          sedd = Math.max(sedd, ruta ?? 0);
          return ruta;
        },
      };
    };
    const denna = { uppspelare, dealer: null as Filmdealer | null };
    oppen = denna;
    uppspelare.bytTillbehor({ sko, slask });
    await uppspelare.klar;
    return (denna.dealer = dorr.skapaFilmdealer({ scen: uppspelare, huvud, efter }));
  };
  const scen = (): Promise<Filmdealer> =>
    (scenen ??= oppna().catch((fel: unknown) => {
      stangScenen();
      throw fel;
    }));

  return {
    async spela(vald, klippet) {
      if (stangd) return;
      const mitt = ++senaste;
      const galler = (): boolean => !stangd && mitt === senaste;
      const felet = (fel: Exclude<Filmfel, 'bordet'>): void => vidLage({ slag: 'fel', fel, mening: ord.filmfel[fel] });
      vidLage({ slag: 'hamtar' });
      try {
        const [dealer, den] = await Promise.all([scen(), hamtaKlippet(klippet)]);
        if (!galler()) return;
        const { led: [led], bord: fore } = planera([{ ...vald, fil: klippet.film }]);
        const { lagger, tar } = led!;
        spelas = den;
        // Korten som redan låg. Utan dem hade filmens första bild lagt fram ett tomt bord.
        dealer.spela([], { bord: fore, paTid: true });
        // Den första bilden för sig: går den inte att visa är det filmen, och då sägs det i stället för att ett tomt bord spelas.
        await inom(LANGSTA_HAMTNING, dealer.visa(den.rorelse).catch(() => { throw new Filmhinder('trasig'); }));
        if (!galler()) return;
        sedd = 0;
        const { rutor, klipp: { bilderPerSekund } } = den.rorelse;
        dealer.spela([{ film: den.rorelse, lagger, tar }], {
          bord: fore,
          klar() {
            if (!galler()) return;
            // Klockan lägger kortet också när filmen har fastnat. En halv sekund är så mycket som en långsam dator kan hoppa över.
            if (sedd < rutor - 1 - bilderPerSekund / 2) felet('stannade');
            else vidLage({ slag: 'klar' });
          },
        });
        vidLage({ slag: 'spelar' });
      } catch (fel) {
        if (!galler()) return;
        if (fel instanceof Filmhinder) felet(fel.fel);
        else vidLage({ slag: 'fel', fel: 'bordet', mening: fel instanceof Error && fel.message ? fel.message : ord.gickInte });
      }
    },
    stang() {
      stangd = true;
      hamtas.abort();
      stangScenen();
      [hamtad, spelas] = [null, null];
    },
  };
}
