// Klippet för varje moment i en plan, och slumpen bland varianterna. Ren: varken three, tid eller egen slump. Förlagan är
// casino 27cce132d, filmen/spel/vagvaljare.ts och dockan/kropp/vilval.ts.
//
// Hela planen väljs på en gång, för om ett kort får överlapp beror på nästa.
import type { Ankarnamn, Klippmal, Moment, Schemarad } from '@scout/innehall-rorelsescheman/format';

/** Det väljaren läser av en rad. Allt annat i raden följer med orört. */
export type Klipprad = Pick<
  Schemarad,
  'handling' | 'mal' | 'kravs' | 'fran' | 'till' | 'rutor' | 'val' | 'hurOfta' | 'slutord' | 'stamning' | 'styrs'
>;
/** Tal nummer `nr`, från 0 till men inte med 1. Samma nummer ger alltid samma tal. */
export type Slump = (nr: number) => number;
/** `moment` är minst ett, i följd. Utan klipp gäller trappan, och ett helt kort är då ett enda svar. */
export type Valt<R extends Klipprad> = { readonly moment: readonly Moment[]; readonly klipp: R | null; readonly variant: boolean };

/** Vid skon, och handbytet där nästa kort redan är draget. Samma ankare som i innehall/rorelsescheman. */
const SKON = 'A2.3';
const HANDBYTET = 'A2M';
/** Momenten som bara flyttar handen. Ett klipp får täcka dem på köpet, före och efter det som det gör. */
const FORBINDELSER: ReadonlySet<string> = new Set(['till-skon', 'fran-skon', 'dra-kort', 'hand-hem']);
/** Hur ofta förvalet och varianterna kommer, i förhållande till varandra. En variant utan svar kommer ibland. */
const HUR_OFTA = { forval: 12, ofta: 6, ibland: 3, sallan: 1 } as const;
/**
 * Vad ett val kostar. Den billigaste planen vinner: först film till allt som ska göras, sedan inga övergångar, sedan överlapp,
 * sedan hela givar före kedjor. Kortet i handen räknas dyrast, så ett överlapp väljs aldrig när nästa kort saknar film.
 */
const KOSTAR = { kortKvarIHanden: 3e6, utanFilm: 1e6, overgang: 1e4, utanForbindelse: 5e3, kedja: 1e3, drag: 5, rad: 1, overlapp: -10 } as const;

/** Raderna på en väg, med samma ankare och versioner. Den bortvalda är aldrig med. */
type Vag<R> = { readonly fran: Schemarad['fran']; readonly till: Schemarad['till']; readonly rader: R[] };
/** Var handen är. Utan version duger vilken som helst. */
type Har = { readonly namn: Ankarnamn; readonly version: string | null };
type Drag<R> = { readonly moment: readonly Moment[]; readonly vag: Vag<R> | null };
type Plan<R> = { readonly kostar: number; readonly drag: readonly Drag<R>[] };

/** Det som ska göras. Källhanden står sist och bara när den finns, så en delning från fel hand är aldrig samma uppgift. */
export const uppgift = (handling: string, { plats, hand, kort, riktning, franHand }: Klippmal): string =>
  JSON.stringify([handling, plats ?? null, hand ?? null, kort ?? null, riktning ?? null, ...(franHand === undefined ? [] : [franHand])]);
const binder = (moment: Moment | undefined): boolean => moment !== undefined && FORBINDELSER.has(moment.handling);

/** Vägarna efter vad de gör, i radernas ordning. */
function vagarna<R extends Klipprad>(rader: readonly R[]): ReadonlyMap<string, readonly Vag<R>[]> {
  const alla = new Map<string, Vag<R>[]>();
  for (const rad of rader) {
    if (rad.val === 'bortvald') continue;
    const nyckel = uppgift(rad.handling, rad.mal);
    const vagar = alla.get(nyckel) ?? [];
    alla.set(nyckel, vagar);
    const samma = ({ fran, till }: Vag<R>): boolean =>
      fran.namn === rad.fran.namn && fran.version === rad.fran.version && till.namn === rad.till.namn && till.version === rad.till.version;
    const vag = vagar.find(samma);
    if (vag) vag.rader.push(rad);
    else vagar.push({ fran: rad.fran, till: rad.till, rader: [rad] });
  }
  return alla;
}

/** Vägen genom hela planen. Två klipp i följd möts alltid i namn och version. */
function planera<R extends Klipprad>(moment: readonly Moment[], rader: readonly R[]): readonly Drag<R>[] {
  const alla = vagarna(rader);
  const raknat = new Map<string, Plan<R>>();

  /** Sista momentet som vägen kan täcka när den gör moment `gor`. Tomt när den slutar någon annanstans. */
  const sluten = (gor: number, { till }: Vag<R>): readonly number[] => {
    for (let nr = gor; nr === gor || binder(moment[nr]); nr++) {
      const mal = moment[nr]!.till;
      if (mal === till.namn) return [nr];
      // Utan överlapp går handen till skon. Då kan nästa kort dras för sig, i momentet som skulle ha slutat i handbytet.
      if (mal === HANDBYTET && till.namn === SKON) return nr > gor ? [nr, nr - 1] : [nr];
    }
    return [];
  };

  /** Det billigaste från moment `i` till planens slut. `fritt`: det förra saknar film, så dockan får gå dit med en övergång. */
  const fran = (i: number, har: Har, fritt: boolean): Plan<R> => {
    const nu = moment[i];
    if (!nu) return { kostar: 0, drag: [] };
    const nyckel = JSON.stringify([i, har.namn, har.version, fritt]);
    const redan = raknat.get(nyckel);
    if (redan) return redan;

    let bast: Plan<R> = { kostar: Infinity, drag: [] };
    const prova = (kostar: number, drag: Drag<R>, sedan: Plan<R>): void => {
      if (kostar + sedan.kostar < bast.kostar) bast = { kostar: kostar + sedan.kostar, drag: [drag, ...sedan.drag] };
    };
    /** Kortet är inte draget när handen inte redan är i handbytet. */
    const borjar = nu.fran === HANDBYTET ? SKON : nu.fran;
    const vagenDit = ({ fran: start }: Vag<R>): number | null => {
      if (start.namn !== nu.fran && start.namn !== borjar) return null;
      if (start.namn === har.namn && (har.version ?? start.version) === start.version) return 0;
      return fritt && start.namn === borjar ? KOSTAR.overgang : null;
    };
    let gar = false;
    const spela = (gor: number, vag: Vag<R>, pris: number): void => {
      const dit = vagenDit(vag);
      if (dit === null) return;
      const overlapp = vag.till.namn === HANDBYTET && !binder(moment[gor]) ? KOSTAR.overlapp : 0;
      for (const sist of sluten(gor, vag)) {
        gar ||= dit === 0;
        prova(dit + pris + overlapp + KOSTAR.rad, { moment: moment.slice(i, sist + 1), vag }, fran(sist + 1, vag.till, false));
      }
    };

    // Ett klipp som gör det första momentet, eller det första som är mer än en förbindelse.
    let gor = i;
    while (binder(moment[gor])) gor++;
    for (const nr of new Set([i, moment[gor] ? gor : i])) {
      const { handling, mal } = moment[nr]!;
      const pris = handling === 'dra-kort' ? KOSTAR.drag : handling === 'hand-hem' ? KOSTAR.kedja : 0;
      for (const vag of alla.get(uppgift(handling, mal)) ?? []) spela(nr, vag, pris);
    }
    if (nu.handling === 'hand-hem' && nu.till === HANDBYTET && har.namn === SKON) {
      for (const vag of alla.get(uppgift('dra-kort', {})) ?? []) {
        if (vag.till.namn === HANDBYTET && vag.fran.namn === SKON && vag.fran.version === har.version) {
          prova(KOSTAR.drag + KOSTAR.rad, { moment: [nu], vag }, fran(i + 1, vag.till, false));
        }
      }
    }
    // Ingen film: hela kortet i ett svar, och handen stannar där den är.
    let slut = i;
    if (nu.handling === 'dra-kort' && moment[i + 1] && !binder(moment[i + 1])) slut++;
    if (!binder(moment[slut]) && moment[slut + 1]?.handling === 'hand-hem') slut++;
    const tackta = moment.slice(i, slut + 1);
    const framme = har.namn === nu.till;
    const pris = !tackta.every(binder) ? KOSTAR.utanFilm + (har.namn === HANDBYTET ? KOSTAR.kortKvarIHanden : 0) : framme ? 0 : KOSTAR.utanForbindelse;
    // En väg som har film hoppas aldrig över, om handen inte redan är framme.
    if (pris >= KOSTAR.utanFilm || framme || !gar) prova(pris, { moment: tackta, vag: null }, fran(slut + 1, har, true));

    raknat.set(nyckel, bast);
    return bast;
  };
  return fran(0, { namn: moment[0]?.fran ?? '', version: null }, false).drag;
}

/**
 * Ett klipp för varje moment i planen, i samma ordning. En rad täcker flera moment i följd när den börjar och slutar i deras
 * ankare. Överlapp väljs bara när det här och nästa kort båda har film för det. Annars en hel giv, sedan kedjan dra, ge och hem.
 *
 * `slump` får numret på svarets första moment, så samma plan ger samma klipp på varje skärm. `vikt` gör en rad vanligare eller
 * ovanligare: 1 är som förut och 0 är aldrig. En variant kommer aldrig två gånger i rad när det finns något annat på vägen.
 */
export function valjKlipp<R extends Klipprad>(
  moment: readonly Moment[], rader: readonly R[], slump: Slump, vikt: (rad: R) => number = () => 1,
): readonly Valt<R>[] {
  /** Den senaste raden för varje handling. */
  const forra = new Map<string, R>();
  const igen = (rad: R): boolean => {
    const sist = forra.get(rad.handling);
    return rad.val === 'variant' && sist?.val === 'variant' && (sist === rad || (rad.slutord !== null && sist.slutord === rad.slutord));
  };
  const tyngd = (rad: R): number => {
    const tal = HUR_OFTA[rad.val === 'variant' ? (rad.hurOfta ?? 'ibland') : 'forval'] * vikt(rad);
    return Number.isFinite(tal) && tal > 0 ? tal : 0;
  };
  const dra = ({ rader: pa }: Vag<R>, nr: number): R => {
    const nya = pa.filter((rad) => !igen(rad));
    const bland = nya.length > 0 ? nya : pa;
    const tyngder = bland.map(tyngd);
    let kvar = slump(nr) * tyngder.reduce((summa, tal) => summa + tal, 0);
    return bland.find((_, i) => (kvar -= tyngder[i]!) < 0) ?? bland.find(({ val }) => val === 'forval') ?? bland[0]!;
  };
  return planera(moment, rader).map(({ moment: tackta, vag }) => {
    const klipp = vag && dra(vag, tackta[0]!.nr);
    if (klipp) forra.set(klipp.handling, klipp);
    return { moment: tackta, klipp, variant: klipp?.val === 'variant' };
  });
}
