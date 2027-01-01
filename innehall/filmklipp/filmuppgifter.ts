// Vad som ska filmas för en dealer: raderna i schemat, minus det som redan är filmat, räknas fram eller ligger i en annan rad.
// Ren räkning över listan, som inte vet vad något ankare heter.
import { MATT } from '@scout/innehall-bord/matt';
import type { Ankare } from '@scout/innehall-rorelser/format';
import type { Lista, Rad } from '@scout/innehall-rorelser/paket/format';
import { SKON } from '@scout/innehall-rorelser/paket/graf';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { BORDETS_TIDER, FORSTA_RADERNA, STANDARD_1, standardUr } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Klippuppgift, Schemarad } from '@scout/innehall-rorelsescheman/format';
import { hogstMs, passar, vagen } from '@scout/innehall-rorelsescheman/kontroll';
import type { Filmuppgift } from './tagningsplan.ts';

/** En uppgift med raden den kommer ur. `id` är radens väg, så den är densamma i varje svar. */
export type Raduppgift = Filmuppgift & { readonly rad: Schemarad };

const ankarnyckel = ({ namn, version }: Ankare): string => JSON.stringify([namn, version]);
/** Vägen med ankarnas versioner: ett klipp som är filmat mot ett äldre ankare gör inte raden. */
const versionsvag = (rad: Pick<Schemarad, 'handling' | 'mal' | 'fran' | 'till'>): string =>
  JSON.stringify([vagen(rad), rad.fran.version, rad.till.version]);
/**
 * Får klippet ligga på radens kort? Samma prövning som när ett klippval sparas, så att inget räknas som filmat som servern sedan
 * nekar. Kameran prövas inte: ingen dealer har en bestämd kamera än.
 */
function duger(klipp: Klippuppgift, { handling, mal, fran, till }: Schemarad): boolean {
  const kort = { handling, mal, fran: fran.namn, till: till.namn };
  return klipp.slag === 'film' && passar(klipp, {
    ...kort, versioner: { fran: fran.version, till: till.version }, bordsform: MATT.form, kamera: null, hogstMs: hogstMs(kort, BORDETS_TIDER),
  }).length === 0;
}
/** Korten på en plats och hand, som alla räknas ur ett enda filmat. Null för allt annat, också dealerns egna kort. */
const gruppen = ({ handling, mal: { plats, hand, kort } }: Schemarad): string | null =>
  (plats === undefined || kort === undefined ? null : JSON.stringify([handling, plats, hand ?? null]));

type Radbit = { readonly bit: string; readonly slut: string | null };
/** Radens bitar i ordning och ställningen som var och en slutar i. En film som listan saknar är en egen bit, så den blir aldrig filmad. */
function bitarna({ kedja }: Schemarad, filmer: ReadonlyMap<string, Rad>): Radbit[] {
  return kedja.flatMap(({ avtryck, start, rutor }): Radbit[] => {
    const film = filmer.get(avtryck);
    if (!film) return [{ bit: `${avtryck} ${start}`, slut: null }];
    const { segment, skarvar = [], till } = film;
    return segment.flatMap((bit, nr) => {
      const borjan = skarvar[nr - 1]?.[1] ?? 0;
      return borjan >= start && borjan < start + rutor - 1 ? [{ bit, slut: skarvar[nr]?.[2] ?? till }] : [];
    });
  });
}

/**
 * `har` är klippen som dealern har och får använda. `rader` är förvalen, ett per väg.
 *
 * - `filmas` är det som behövs. Bland en plats kort räcker ett filmat, annars det lägsta, och resten är `raknasFram`.
 * - `finns` är raderna där klippen tillsammans har varje bit.
 * - `vagar` är de av dem som går mellan två ankare. Planeringen behöver dem som väg, fast de redan är filmade.
 * - `ingar` är raderna vars alla bitar ligger i en annan rad som filmas. De behöver ingen egen plats i en tagning.
 * - `stilla` är ankarna där en tagning får börja och sluta: vid skon och där dealern vilar.
 */
export function filmuppgifter(har: readonly Klippuppgift[], rader: readonly Schemarad[] = FORSTA_RADERNA, lista: Lista = LISTA): {
  readonly filmas: readonly Raduppgift[];
  readonly raknasFram: readonly Schemarad[]; readonly finns: readonly Schemarad[]; readonly stilla: readonly string[];
  readonly vagar: readonly Raduppgift[]; readonly ingar: readonly Schemarad[];
} {
  const filmer = new Map(lista.rader.map((rad) => [rad.avtryck, rad]));
  const alla = rader.map((rad): Raduppgift => {
    const bitar = bitarna(rad, filmer);
    return {
      id: vagen(rad), fran: ankarnyckel(rad.fran), till: ankarnyckel(rad.till), rutor: rad.rutor, rad, bitar: bitar.map(({ bit }) => bit),
      // En landning mitt i raden är ett ankare med ett mål. Handbytet har inget och får ingen bild.
      bilder: bitar.slice(0, -1).filter(({ slut }) => slut !== null && lista.poser[slut]?.mal !== undefined).length,
    };
  });

  // Ett klipp kan vara en del av en rad, som kortets väg ut. Då säger listans egen rad vilka bitar det har, och förvalet går före.
  const kanda = [...rader, ...(lista === LISTA ? STANDARD_1 : standardUr(lista))];
  const raden = new Map([...kanda.filter(({ val }) => val !== 'forval'), ...kanda.filter(({ val }) => val === 'forval').reverse()]
    .map((rad) => [versionsvag(rad), rad]));
  const filmade = new Set(har.flatMap((klipp) => {
    const rad = raden.get(versionsvag(klipp));
    return rad && duger(klipp, rad) ? bitarna(rad, filmer).map(({ bit }) => bit) : [];
  }));
  const arFilmad = ({ bitar }: Raduppgift): boolean => bitar.length > 0 && bitar.every((bit) => filmade.has(bit));

  const kallor = new Map<string, Raduppgift>();
  for (const en of alla) {
    const grupp = gruppen(en.rad);
    const forra = grupp === null ? undefined : kallor.get(grupp);
    if (grupp === null || (forra && arFilmad(forra))) continue;
    if (!forra || arFilmad(en) || en.rad.mal.kort! < forra.rad.mal.kort!) kallor.set(grupp, en);
  }
  const finns = alla.filter(arFilmad);
  const kvar = alla.filter((en) => !arFilmad(en));
  const raknasFram = kvar.filter((en) => {
    const grupp = gruppen(en.rad);
    return grupp !== null && kallor.get(grupp) !== en;
  });
  const behovs = kvar.filter((en) => !raknasFram.includes(en));
  const iEnAnnan = (en: Raduppgift, nr: number): boolean => behovs.some((annan, i) =>
    i !== nr && en.bitar.every((bit) => annan.bitar.includes(bit)) && (annan.bitar.length > en.bitar.length || i < nr));

  const skon = lista.poser[SKON];
  const vilar = rader.filter(({ handling }) => handling === 'vila').flatMap(({ fran, till }) => [fran, till]);
  return {
    filmas: behovs.filter((en, nr) => !iEnAnnan(en, nr)),
    ingar: behovs.filter(iEnAnnan).map(({ rad }) => rad),
    raknasFram: raknasFram.map(({ rad }) => rad),
    finns: finns.map(({ rad }) => rad),
    vagar: finns.filter(({ fran, till }) => fran !== till),
    stilla: [...new Set([...(skon ? [{ namn: skon.ankare, version: skon.version }] : []), ...vilar].map(ankarnyckel))],
  };
}
