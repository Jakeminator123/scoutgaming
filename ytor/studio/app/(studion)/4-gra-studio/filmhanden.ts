// En hel hand med en filmdealer, utan React: raderna som valet läser, hämtningen av film och kortspår, och den som spelar dem.
// En fil som saknas, är trasig eller dröjer gör bara att klippet väljs bort. Korten och utfallet är serverns, i handen.ts.
//
// Scenen, hämtningen och klockan skickas in.
import type { Fyrhorning } from '@scout/innehall-bord/format';
import type { Kortspar } from '@scout/innehall-filmklipp/format';
import type { Dealerklipp } from '@scout/innehall-filmklipp/lagring';
import { HANDLINGAR, type Handling } from '@scout/spel-blackjack/kontrakt/handlingar';
import type { Filmdealer, Filmdealerled, Filmrorelse, Uppspelare } from '@scout/visning-scen3d';
import { arObjekt } from '../../../delar/posta.ts';
import type { Handdelar, Handensled } from './handen.ts';
import type { Handrad } from './handtyper.ts';
import { ljudetAv } from './ljud.ts';

/** Spelets val räknar en rörelses tid i bilder om 1/30 sekund. */
const VALETS_TAKT = 30;

/** En filmdealers klipp, och början på filernas adress. Klippets väg läggs till efter ett snedstreck. */
export type Filmunderlag = { readonly klipp: readonly Dealerklipp[]; readonly filer: string };

const arHandling = (handling: string): handling is Handling => Object.hasOwn(HANDLINGAR, handling);

/** En rad per klipp, i samma form som dockans. `fil` är filmens väg i lagret. Ett klipp med en okänd handling är inte med. */
export const filmrader = (klippen: readonly Dealerklipp[]): readonly Handrad[] =>
  klippen.flatMap(({ handling, plats, hand, franHand, kort, riktning, fran, till, rutor, bilderPerSekund, film }): Handrad[] => {
    if (!arHandling(handling)) return [];
    // Ett mål som saknas är inte samma sak som null för valet.
    const mal = {
      ...(plats === null ? {} : { plats }), ...(hand === null ? {} : { hand }), ...(kort === null ? {} : { kort }), ...(riktning === null ? {} : { riktning }),
      ...(franHand && { franHand }),
    };
    return [{
      handling, mal, fran, till, kravs: HANDLINGAR[handling].kravs, rutor: Math.round((rutor * VALETS_TAKT) / bilderPerSekund),
      val: 'forval', hurOfta: null, slutord: null, stamning: null, styrs: false, fil: film,
    }];
  });

const arHorn = (horn: unknown): horn is Fyrhorning =>
  Array.isArray(horn) && horn.length === 4 && horn.every((punkt) => Array.isArray(punkt) && punkt.length === 3 && punkt.every(Number.isFinite));

/** Spåret till just klippet: samma takt, och en plats för varje ruta. */
function arSpar(ra: unknown, { rutor, bilderPerSekund }: Dealerklipp): ra is Kortspar {
  return arObjekt(ra) && ra.form === 1 && ra.bilderPerSekund === bilderPerSekund && Array.isArray(ra.drag)
    && ra.drag.every((drag) => arObjekt(drag) && Array.isArray(drag.rutor) && drag.rutor.length === rutor && drag.rutor.every((horn) => horn === null || arHorn(horn)));
}

/** Kastar när filen saknas, är tom eller inte kommer. */
async function hamtaFilen(adress: string, avbrott: AbortSignal, hamta: typeof fetch): Promise<Blob> {
  const svar = await hamta(adress, { signal: avbrott });
  // Ett nej läses också till slutet, annars står hämtningen öppen och avbryts långt senare.
  const filen = await svar.blob();
  if (!svar.ok || filen.size === 0) throw new Error('Filen gick inte att hämta.');
  return filen;
}

export type Filmhanden = Pick<Handdelar<Filmrorelse>, 'rader' | 'rorelse'> & {
  /** Det som handen spelar med. Null när 3D-koden inte går att hämta. */
  readonly dealer: Handdelar<Filmrorelse>['docka'];
  /** Tar bort filmen ur scenen och släpper filerna. Scenen är kvar. */
  stang(): void;
};

/**
 * En filmdealer på scenen som redan visas. Inget hämtas före den första handen. Filmerna spelas ur minnet, och `videohuvud` släpper
 * deras adresser i webbläsaren när scenen stänger filmen. `hamta` och `ladda` är till för provet.
 */
export function skapaFilmhanden(
  scen: Pick<Uppspelare, 'film' | 'lagg'>,
  { klipp, filer }: Filmunderlag,
  { efter, hamta = fetch, ladda = () => import('@scout/visning-scen3d') }: {
    efter: Handdelar['efter'];
    hamta?: typeof fetch;
    ladda?: () => Promise<Pick<typeof import('@scout/visning-scen3d'), 'skapaFilmdealer' | 'filmlandningar' | 'videohuvud'>>;
  },
): Filmhanden {
  /** Filmerna som har kommit, efter sin väg. De hämtas inte en gång till. */
  const filmerna = new Map<string, Blob>();
  let dealern: Filmdealer | null = null;
  let stangd = false;

  // En och samma funktion för båda huvudena: då delar de adressen i minnet.
  const urMinnet = async (fil: string): Promise<Blob> => {
    const film = filmerna.get(fil);
    if (!film) throw new Error('Filmen är inte hämtad.');
    return film;
  };
  const somFilmled = (led: readonly Handensled<Filmrorelse>[]): readonly Filmdealerled[] => led.map(({ bakning: film, ...ett }) => ({ ...ett, film }));

  return {
    rader: filmrader(klipp),
    async rorelse(fil, avbrott) {
      const klippet = klipp.find(({ film }) => film === fil);
      if (!klippet) return null;
      try {
        const las = (vag: string): Promise<Blob> => hamtaFilen(`${filer}/${vag}`, avbrott, hamta);
        const [film, sparfil] = await Promise.all([las(fil), klippet.spar === null ? null : las(klippet.spar)]);
        const spar: unknown = sparfil && JSON.parse(await sparfil.text());
        if (stangd || (spar !== null && !arSpar(spar, klippet))) return null;
        filmerna.set(fil, film);
        const { rutor, slappruta, bilderPerSekund, bild, utsnitt, genomskinlighet } = klippet;
        return {
          klipp: { adress: fil, bilderPerSekund, bild, utsnitt, genomskinlighet }, rutor, slappruta,
          // Dragen är ett kort var, och i en ruta syns bara ett av dem.
          spar: Array.from({ length: rutor }, (_, ruta) => spar?.drag.find((drag) => drag.rutor[ruta])?.rutor[ruta] ?? null),
        };
      } catch {
        return null;
      }
    },
    async dealer() {
      const dorr = await ladda().catch(() => null);
      if (stangd || !dorr) return null;
      const { skapaFilmdealer, filmlandningar, videohuvud } = dorr;
      const den = (dealern ??= skapaFilmdealer({ scen, huvud: () => videohuvud(urMinnet), efter }));
      return {
        ...den,
        spela: (led, val) => den.spela(somFilmled(led), val),
        landningar: (led) =>
          filmlandningar(somFilmled(led)).flatMap((ruta, nr) => {
            const ljud = ljudetAv(led[nr]!);
            return ruta === null || !ljud ? [] : [{ ruta, ljud }];
          }),
      };
    },
    stang() {
      stangd = true;
      dealern?.stang();
      filmerna.clear();
    },
  };
}
