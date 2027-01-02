// Gör en rad ur listan till en rörelse, och prövar på riktigt om ett kort som saknas går att räkna fram ur en annan rad.
//
// Bara servern: spåren når aldrig webbläsaren. `rorelsenUr` är den enda regeln för hur en filmad rad blir en rörelse, för
// bakningen, för mätningen av dockan och för framräkningen.
import { FilFel, type FilFelKod } from '@scout/grund-filer';
import type { HandNr, KortId, Kortlage, Plats } from '@scout/innehall-bord/format';
import { skomynning } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Ankare, Rorelse, Spar } from './format.ts';
import { baklanges, flyttaKort } from './harled.ts';
import { harSaker, provaRorelse } from './kontroll.ts';
import type { Lista, Rad } from './paket/format.ts';
import { Paketfel } from './paket/las.ts';
import type { Paketspar } from './paket/spar.ts';
import { type Kalla, type Skal, starKvar } from './vagar.ts';

/** Det går inte. Meningen går att visa som den är. */
export class Nekat extends Error {}

/** Schemats rad, i den form som mappen får känna till. En Schemarad passar. */
export type Filmrad = {
  readonly handling: string;
  readonly mal: { readonly plats?: number; readonly hand?: number; readonly kort?: number; readonly riktning?: 'ut' | 'in'; readonly franHand?: number };
  readonly fran: Ankare;
  readonly till: Ankare;
  readonly kedja: readonly { readonly avtryck: string }[];
  readonly rutor: number;
};

/** En rörelse att baka, vad den kallas i tabellen, och avtrycket av filmen som lägger kortet. */
export type Prov = { readonly vad: string; readonly avtryck: string; readonly rorelse: Rorelse };

/** Kortet i skon får ligga så här långt från mynningen, i meter, och vara vridet så här lite (cosinus). */
const I_SKON = { ifran: 0.001, vridet: 0.999 } as const;

/** Kortet ska ligga i skons mynning i första och sista rutan. `helGiv` prövar bara att kedjan slutar där den börjar. */
export function franSkon(rorelse: Rorelse): Rorelse {
  const { mitt, lang, ut } = skomynning(MATT);
  const langs = (a: readonly number[], b: readonly number[]): number => Math.abs(a.reduce((summa, x, i) => summa + x * b[i]!, 0));
  for (const [n, vad] of [[0, 'börjar'], [-1, 'slutar']] as const) {
    const kort = rorelse.spar.frames.at(n)?.card;
    if (!kort || Math.hypot(...kort.c.map((x, i) => x - mitt[i]!)) > I_SKON.ifran || langs(kort.l, lang) < I_SKON.vridet || langs(kort.n, ut) < I_SKON.vridet) {
      throw new Nekat(`Given ${vad} inte med kortet i skon.`);
    }
  }
  return rorelse;
}

/**
 * En film i listan som en egen rörelse. Landningen gäller bara ett kort med nummer, eller något som går ut eller in. Filmen som
 * vänder dealerns kort lägger det också, men dess mål har inget nummer, och då nekar kontrollen både landningen och spårets `rests`.
 */
export function delUr(lista: Lista, { rests, ...spar }: Spar, rad: Rad, vad: string): Prov {
  const { plats = null, hand = null, kort = null, riktning = null, franHand } = rad.mal ?? {};
  const landning = kort === null && riktning === null ? null : (rests ?? null);
  const ankare = (pos: string): Ankare => ({ namn: lista.poser[pos]!.ankare, version: lista.poser[pos]!.version });
  return {
    vad,
    avtryck: rad.avtryck,
    rorelse: {
      id: 'del', version: 1, namn: vad, handling: rad.handling!, plats, hand, ...(franHand && { franHand }), kort, riktning, bordsform: MATT.form,
      fran: ankare(rad.fran), till: ankare(rad.till), bilderPerSekund: lista.bilderPerSekund,
      landning, handbyte: null, gjordUr: null, spar: { ...spar, ...(landning === null ? {} : { rests: landning }) },
    },
  };
}

const sammaAnkare = (a: Ankare, b: Ankare): boolean => a.namn === b.namn && a.version === b.version;

/** Startinnehållet parar varje bakad fil med sin rad på just det här. Hellre ett nej nu än efter bakningen. */
function arRadens({ handling, plats, hand, franHand, kort, riktning, fran, till, spar }: Rorelse, rad: Filmrad): boolean {
  const { mal } = rad;
  return handling === rad.handling && plats === (mal.plats ?? null) && hand === (mal.hand ?? null) && franHand === mal.franHand && kort === (mal.kort ?? null)
    && riktning === (mal.riktning ?? null) && sammaAnkare(fran, rad.fran) && sammaAnkare(till, rad.till) && spar.frames.length === rad.rutor;
}

/** Radens filmer. En film som är kapad i en skarv står två gånger i kedjan. */
const filmerna = ({ kedja }: Filmrad): string[] => [...new Set(kedja.map(({ avtryck }) => avtryck))];

/** Ett kort är hela given från skon till skon, och allt annat är en enda film. Kastar Nekat eller Paketfel. */
export function rorelsenUr(rad: Filmrad, lista: Lista, paket: Paketspar, namn: string): { readonly avtryck: string; readonly rorelse: Rorelse } {
  const kedjan = filmerna(rad);
  const film = kedjan.map((avtryck) => lista.rader.find((en) => en.avtryck === avtryck)).find((en) => en?.handling === rad.handling);
  if (!film) throw new Nekat('filmen finns inte i listan.');
  const rorelse = rad.handling === 'ge-kort'
    ? franSkon(paket.helGiv(kedjan, { id: 'giv', version: 1, namn }))
    : delUr(lista, paket.klipp(film.avtryck), film, namn).rorelse;
  if (!arRadens(rorelse, rad)) throw new Nekat('rörelsen är inte den som raden beskriver.');
  return { avtryck: film.avtryck, rorelse };
}

// ---- Räkna fram ----

/** Kortet på kartan som saknar en rörelse. */
type Saknad = Omit<Filmrad, 'kedja' | 'rutor'>;
type Radkalla = Kalla & { readonly rad: Filmrad };

/** Id:t byts när rörelsen sparas. */
const NY = { id: 'framraknad', version: 1, namn: 'Egen rörelse' } as const;
/** Svarar inte lagret, eller har den som frågade gett upp, gäller det alla källorna. */
const GALLER_ALLA: ReadonlySet<FilFelKod> = new Set<FilFelKod>(['lagring', 'avbruten']);
/** Skälet som gäller när källorna svarar olika. En oläst källa går först: den kanske når. */
const FORST = ['sparen-saknas', 'saker-pa-bordet', 'nar-inte'] as const satisfies readonly Skal[];

/** Var målets kort ligger. Null när målet inte pekar ut ett kort: numret saknas, eller bara det ena av plats och hand finns. */
const laget = ({ plats, hand, kort }: Filmrad['mal']): Kortlage | null =>
  kort === undefined || (plats === undefined) !== (hand === undefined)
    ? null
    : kortplats((plats === undefined ? `DC${kort}` : `P${plats}H${hand}C${kort}`) as KortId);

/** Listans rader som kortet kan räknas ur, den med kortast flytt först. Ankarnas versioner ska stämma, annars hoppar dockan i skarven. */
function iOrdning({ handling, mal, fran, till }: Saknad, kallor: readonly Radkalla[]): readonly Radkalla[] {
  const samma = kallor.filter(({ rad }) => rad.handling === handling && rad.mal.plats === mal.plats);
  const efterId = (a: Kalla, b: Kalla): number => (a.id < b.id ? -1 : 1);
  if (mal.riktning === 'in') {
    return samma
      .filter(({ rad }) => rad.mal.riktning === 'ut' && rad.mal.hand === mal.hand && rad.mal.kort === mal.kort && sammaAnkare(rad.fran, till) && sammaAnkare(rad.till, fran))
      .toSorted(efterId);
  }
  const dit = laget(mal)?.mitt;
  if (mal.riktning !== undefined || !dit) return [];
  return samma
    .filter(({ rad }) => sammaAnkare(rad.fran, fran) && sammaAnkare(rad.till, till))
    .flatMap((kalla) => {
      const harifran = laget(kalla.rad.mal)?.mitt;
      return harifran ? [{ kalla, flytt: Math.hypot(harifran[0] - dit[0], harifran[2] - dit[2]) }] : [];
    })
    .toSorted((a, b) => a.flytt - b.flytt || efterId(a.kalla, b.kalla))
    .map(({ kalla }) => kalla);
}

/** Den nya rörelsen, eller skälet till att den inte duger. */
function framraknad({ mal }: Saknad, kalla: Rorelse): Rorelse | 'nar-inte' | 'saker-pa-bordet' {
  const { plats = null, hand = null, kort } = mal;
  let ny: Rorelse;
  try {
    ny = mal.riktning === 'in'
      ? baklanges(kalla, NY)
      : franSkon(flyttaKort(kalla, { ...NY, plats: plats as Plats | null, hand: hand as HandNr | null, kort: kort!, lage: laget(mal)! }, MATT));
  } catch (fel) {
    // harled.ts säger nej med ett vanligt fel och en mening. Allt annat är ett fel i koden och går ut.
    if (fel instanceof Nekat || (fel instanceof Error && fel.constructor === Error)) return 'nar-inte';
    throw fel;
  }
  if (provaRorelse(ny).length > 0) return 'nar-inte';
  return harSaker(ny.spar) ? 'saker-pa-bordet' : ny;
}

/**
 * Räknar fram rörelsen till ett kort som saknas, ur den närmaste av `kallor` som når dit. Svaret är `gar` bara när rörelsen är
 * färdigräknad och prövad. Går en källas spår inte att läsa prövas nästa, och når ingen blir skälet `sparen-saknas`.
 *
 * `spar` läser klippen med de avtryck den får, som lasSparUrLagret. Ett fel i databasen går ut som det är.
 */
export async function provaFramrakning({ kort, kallor, lista, spar }: {
  readonly kort: Saknad;
  readonly kallor: readonly Radkalla[];
  readonly lista: Lista;
  readonly spar: (klipp: readonly string[]) => Promise<Paketspar>;
}): Promise<{ readonly lage: 'gar'; readonly ur: Kalla; readonly rorelse: Rorelse } | { readonly lage: 'gar-inte'; readonly skal: Skal }> {
  if (starKvar(kort.mal.hand ?? null)) return { lage: 'gar-inte', skal: 'star-kvar' };
  const skalen = new Set<Skal>();
  for (const { id, version, rad } of iOrdning(kort, kallor)) {
    let kalla: Rorelse;
    try {
      kalla = rorelsenUr(rad, lista, await spar(filmerna(rad)), 'Källan').rorelse;
    } catch (fel) {
      if (!(fel instanceof FilFel || fel instanceof Paketfel || fel instanceof Nekat)) throw fel;
      skalen.add('sparen-saknas');
      if (fel instanceof FilFel && GALLER_ALLA.has(fel.kod)) break;
      continue;
    }
    const svar = framraknad(kort, { ...kalla, id, version });
    if (typeof svar !== 'string') return { lage: 'gar', ur: { id, version }, rorelse: svar };
    skalen.add(svar);
  }
  return { lage: 'gar-inte', skal: FORST.find((skal) => skalen.has(skal)) ?? 'ingen-kalla' };
}
