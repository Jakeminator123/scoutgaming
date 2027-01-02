// Vägarna mellan paketets ställningar: vilka filmer som går att spela efter varandra, och den kortaste följden för en hel
// runda. Bara räkning över listan, så filen går att köra i webbläsaren. Vad en runda är vet den som anropar.
import type { KortId } from '@scout/innehall-bord/format';
import type { Lista, Mal, Rad } from './format.ts';

/** Vilan och skon, som nycklar i listans `poser`. */
export const VILAN: string = 'A1';
export const SKON: string = 'A2.3';

/** En bit av en film: filmens avtryck, rutan där biten börjar och bitens nummer i filmen, från 0. Nästa nummer är fortsättningen. */
export type Bit = { readonly avtryck: string; readonly start: number; readonly nr: number };

/** Ett segment, hur många filmer som än har det. `fran` och `till` är nycklar i `poser`, och `rutor` räknar båda skarvrutorna. */
export type Kant = {
  readonly segment: string;
  readonly fran: string;
  readonly till: string;
  readonly rutor: number;
  readonly handling: string;
  readonly mal?: Mal;
  readonly tar?: KortId;
  readonly lagger?: KortId;
  /**
   * En bit som varken tar eller lägger ett kort, efter filmens första eller i en film som gör det i en annan bit. Den bär
   * filmens handling men gör den inte.
   */
  readonly hemvag: boolean;
  /** Filmen som handlingen och målet kommer ur står först, sedan de andra i listans ordning. */
  readonly filmer: readonly Bit[];
};

/** `ut` är kanterna från varje ställning. */
export type Graf = { readonly poser: Lista['poser']; readonly ut: ReadonlyMap<string, readonly Kant[]> };

/**
 * Det som ska hända. Målet ska vara exakt filmens: saknas `mal` duger bara en film utan mål. En delning utan `franHand` är den
 * från handen närmast före, och finns bara en från en annan hand är steget en lucka. `lagger`, `fran` och `till` prövas bara när
 * de står här, mot bitarna som gör handlingen.
 */
export type Steg = {
  readonly handling: string;
  readonly mal?: Mal;
  readonly lagger?: KortId;
  readonly fran?: string;
  readonly till?: string;
  /** Ställningen som handen går till efteråt. Gäller inte när steget är en lucka. */
  readonly sedan?: string;
  /** En slinga som spelas tills något händer. Den räknas inte i tiden. */
  readonly vantar?: true;
};

/**
 * En kant i följden. `steg` är stegets index, eller null för en förbindelse. Tar filmen kortet i en bit och lägger det i en
 * senare har alla led däremellan samma index.
 */
export type Led = { readonly kant: Kant; readonly film: Bit; readonly steg: number | null };

/**
 * `luckor` är index för steg som ingen film gör. `stopp` är steget som har film men inte går att nå, eller vars `sedan` inte
 * går att nå. Då är `led` och `rutor` det som hann spelas.
 */
export type Spelning = {
  readonly led: readonly Led[];
  readonly rutor: number;
  readonly luckor: readonly number[];
  readonly stopp: number | null;
};

/** Handlingarna som får binda ihop två steg. */
const FORBINDELSER: ReadonlySet<string> = new Set(['till-skon', 'fran-skon', 'dra-kort']);

/** `hand-hem` är samma bilder som slutet av en giv, som egen film. Målet är kortet som handen lämnar, så det hindrar inte. */
const arForbindelse = ({ hemvag, handling, mal, tar, lagger }: Kant): boolean =>
  hemvag || (!tar && !lagger && (handling === 'hand-hem' || (!mal && FORBINDELSER.has(handling))));

/** Handen som kortet tas från, som `kallhand` i delning.ts. Saknas den är det handen närmast före, också i steget. */
const kallan = ({ hand, franHand }: Mal): number => franHand ?? (hand ?? 0) - 1;
const sammaMal = (a: Mal = {}, b: Mal = {}): boolean =>
  a.plats === b.plats && a.hand === b.hand && a.kort === b.kort && a.riktning === b.riktning && kallan(a) === kallan(b);

const gor = (bitar: readonly Kant[], { handling, mal, lagger, fran, till }: Steg): boolean => {
  const sist = bitar.at(-1)!;
  return (
    sist.handling === handling &&
    sammaMal(sist.mal, mal) &&
    (lagger === undefined || sist.lagger === lagger) &&
    (fran === undefined || bitar[0]!.fran === fran) &&
    (till === undefined || sist.till === till)
  );
};

/**
 * Bitarna som gör varje films handling: från den första till den sista som tar eller lägger ett kort. Utan kort är det filmens
 * första bit. En film vars sista sådana bit bär en annan films handling är inte med, se `grafUr`.
 */
function utforanden({ ut }: Graf): Kant[][] {
  const filmer = new Map<string, Kant[]>();
  for (const kant of [...ut.values()].flat()) {
    for (const { avtryck, nr } of kant.filmer) {
      const bitar = filmer.get(avtryck) ?? [];
      bitar[nr] = kant;
      filmer.set(avtryck, bitar);
    }
  }
  return [...filmer].flatMap(([avtryck, bitar]) => {
    const medKort = bitar.flatMap(({ tar, lagger }, nr) => (tar || lagger ? [nr] : []));
    const gors = bitar.slice(medKort[0] ?? 0, (medKort.at(-1) ?? 0) + 1);
    return gors.at(-1)?.filmer[0]!.avtryck === avtryck ? [gors] : [];
  });
}

/** Filmen kapad vid varje inre skarv. Står den still i en skarv hör rutorna däremellan inte till någon bit. */
function bitarna({ avtryck, fran, till, rutor, skarvar = [], segment, handling, mal, kort = [] }: Rad & { readonly handling: string }): Kant[] {
  const harKort = kort.some(({ tar, lagger }) => tar || lagger);
  return segment.map((ett, nr) => {
    const [, start, borjan] = skarvar[nr - 1] ?? [0, 0, fran];
    const [slut, nasta, slutet] = skarvar[nr] ?? [rutor - 1, rutor - 1, till];
    const fore = skarvar[nr - 1]?.[0] ?? 0;
    // Ett kort i skarven hör till biten där det rör sig: taget till den som börjar där, lagt till den som slutar där.
    const tar = kort.find(({ rutor: [forsta], tar: plats }) => plats && fore <= forsta && forsta < slut)?.tar;
    const lagger = kort.find(({ rutor: [, sista], lagger: plats }) => plats && start < sista && sista <= nasta)?.lagger;
    return {
      segment: ett,
      fran: borjan,
      till: slutet,
      rutor: slut - start + 1,
      handling,
      ...(mal ? { mal } : {}),
      ...(tar ? { tar } : {}),
      ...(lagger ? { lagger } : {}),
      hemvag: !tar && !lagger && (nr > 0 || harKort),
      filmer: [{ avtryck, start, nr }],
    };
  });
}

/** Hela filmer med handling och nivå. En del är en bit av en hel film, och en film utan nivå är parkerad. */
const arMed = (rad: Rad): rad is Rad & { readonly handling: string } =>
  rad.ur === undefined && rad.handling !== undefined && rad.niva !== undefined;

export function grafUr({ poser, rader }: Lista): Graf {
  // En film utan skarv är precis sitt segment. Dess handling och mål går före en bit ur en längre film. Har två hela filmer
  // samma bilder men olika handling gäller den första i listan, och den andras handling blir en lucka: samma bilder kan inte
  // betyda två saker.
  const med = rader.filter(arMed);
  const ordning = [...med.filter(({ segment }) => segment.length === 1), ...med.filter(({ segment }) => segment.length > 1)];
  const kanter = [...Map.groupBy(ordning.flatMap(bitarna), ({ segment }) => segment).values()].map((lika) => ({
    ...lika[0]!,
    filmer: lika.flatMap(({ filmer }) => filmer),
  }));
  return { poser, ut: Map.groupBy(kanter, ({ fran }) => fran) };
}

/** Kortaste vägen hit: rutor utan den allra första, antal kanter, och den sista kanten. */
type Vag = { readonly pos: string; readonly rutor: number; readonly antal: number; readonly sist?: Omit<Led, 'film'>; readonly forra?: Vag };
type Vagar = Map<string, Vag>;

/** Lika många rutor avgörs av antalet kanter och sedan av segmentets avtryck, aldrig av listans ordning. */
const battre = (a: Vag, b: Vag | undefined): boolean => {
  if (!b) return true;
  if (a.rutor !== b.rutor) return a.rutor < b.rutor;
  if (a.antal !== b.antal) return a.antal < b.antal;
  return (a.sist?.kant.segment ?? '') < (b.sist?.kant.segment ?? '');
};
const bast = (vagar: Iterable<Vag>): Vag | undefined => {
  let vald: Vag | undefined;
  for (const vag of vagar) if (battre(vag, vald)) vald = vag;
  return vald;
};
function lagg(vagar: Vagar, vag: Vag): void {
  if (battre(vag, vagar.get(vag.pos))) vagar.set(vag.pos, vag);
}
const vidare = (forra: Vag, kant: Kant, steg: number | null, raknas = true): Vag => ({
  pos: kant.till,
  rutor: forra.rutor + (raknas ? kant.rutor - 1 : 0),
  antal: forra.antal + 1,
  sist: { kant, steg },
  forra,
});

/** Alla ställningar som går att nå genom förbindelser. Den närmaste tas alltid först, så en vald väg ändras aldrig. */
function viaForbindelser({ ut }: Graf, fran: Vagar): Vagar {
  const oppna: Vagar = new Map(fran);
  const klara: Vagar = new Map();
  for (let vag = bast(oppna.values()); vag; vag = bast(oppna.values())) {
    oppna.delete(vag.pos);
    klara.set(vag.pos, vag);
    for (const kant of ut.get(vag.pos) ?? []) {
      if (arForbindelse(kant) && !klara.has(kant.till)) lagg(oppna, vidare(vag, kant, null));
    }
  }
  return klara;
}
const bara = (vagar: Vagar, pos: string): Vagar => new Map([...vagar].filter(([namn]) => namn === pos));

/** Kanterna i ordning, med så få byten av film som möjligt: varje film får räcka så långt den kan. */
function medFilm(slutet: Vag | undefined): Led[] {
  const kanter: Omit<Led, 'film'>[] = [];
  for (let vag = slutet; vag?.sist; vag = vag.forra) kanter.unshift(vag.sist);
  const led: Led[] = [];
  while (led.length < kanter.length) {
    const borjan = led.length;
    let filmer = kanter[borjan]!.kant.filmer;
    let antal = 1;
    for (; borjan + antal < kanter.length; antal += 1) {
      const { kant } = kanter[borjan + antal]!;
      const kvar = filmer.filter((film) => fortsattning(film, kant, antal));
      if (!kvar.length) break;
      filmer = kvar;
    }
    const forst = filmer[0]!;
    for (const [i, ett] of kanter.slice(borjan, borjan + antal).entries()) led.push({ ...ett, film: fortsattning(forst, ett.kant, i)! });
  }
  return led;
}
const fortsattning = ({ avtryck, nr }: Bit, { filmer }: Kant, efter: number): Bit | undefined =>
  filmer.find((film) => film.avtryck === avtryck && film.nr === nr + efter);

/** Den kortaste följden som gör stegen i ordning, räknad i rutor över alla steg på en gång. */
export function spela(graf: Graf, steg: readonly Steg[], fran: string = VILAN): Spelning {
  const alla = utforanden(graf);
  const luckor: number[] = [];
  let vagar: Vagar = new Map([[fran, { pos: fran, rutor: 0, antal: 0 }]]);
  let stopp: number | null = null;
  for (const [index, ett] of steg.entries()) {
    const som = alla.filter((bitar) => gor(bitar, ett));
    const framme = viaForbindelser(graf, vagar);
    let efter: Vagar = new Map();
    if (som.length) {
      for (const bitar of som) {
        const hit = framme.get(bitar[0]!.fran);
        if (hit) lagg(efter, bitar.reduce((vag, kant) => vidare(vag, kant, index, !ett.vantar), hit));
      }
      if (efter.size) vagar = efter;
      if (efter.size && ett.sedan !== undefined) efter = bara(viaForbindelser(graf, efter), ett.sedan);
    } else {
      // Ingen film gör steget. Dealern går till vilan och står kvar där.
      efter = bara(framme, VILAN);
      if (efter.size) luckor.push(index);
    }
    if (!efter.size) {
      stopp = index;
      break;
    }
    vagar = efter;
  }
  const led = medFilm(bast(vagar.values()));
  // Skarvrutan mellan två kanter räknas en gång, så bara den första kanten har sin första ruta kvar.
  const raknade = led.filter((ett) => ett.steg === null || !steg[ett.steg]!.vantar);
  return { led, rutor: raknade.reduce((summa, { kant }) => summa + kant.rutor - 1, raknade.length ? 1 : 0), luckor, stopp };
}

/** Ett steg mellan två ställningar. */
export function kedja(graf: Graf, { fran, till, steg }: { readonly fran: string; readonly till: string; readonly steg: Steg }): Spelning {
  return spela(graf, [{ ...steg, sedan: till }], fran);
}
