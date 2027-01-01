// Dockan i läget Justera, utan React: hämtar källan, räknar om den under draget och visar det som blev. Inget sparas, och bara
// filerna under `dockfiler` och bordet hämtas.
//
// Figurmodellen räknar varje ruta här i webbläsaren, och scenen visar den. Klippet spelas först när det är bakat, och bakningen är
// kvar tills läget stängs.
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import type { Bakare } from '@scout/innehall-rigg/baka';
import type { Bakning, Stallning } from '@scout/innehall-rigg/bakfil';
import type { Rorelse } from '@scout/innehall-rorelser/format';
import { frihet } from '@scout/innehall-rorelser/justera';
import { provaRorelse } from '@scout/innehall-rorelser/kontroll';
import type { Bordskort, Docka, Dockled, Uppspelare } from '@scout/visning-scen3d';
import type { Spelunderlag } from './dockscen.ts';
import type { Vald } from './grannar.ts';
import { angra, type Besked, borjan, type Del, type Drag, type Frihet, forstaRutan, franSkarmen, type Historik, kanFlyttas, laggPa, LAST, narmastFria, nuet, prova } from './justering.ts';
import { delaDarDeInteMots, planera } from './leden.ts';

/** Handtagets plats i CSS-punkter från ytans övre vänstra hörn. `fri` är falskt när det inte går att flytta vid den valda tiden. */
export type Handtag = { readonly x: number; readonly y: number; readonly fri: boolean };
/**
 * `tid` och `langd` är sekunder. `steg` är hur många drag som går att ångra. `gickInte` är sant när det senaste trycket på Spela inte
 * gick att visa. Ett handtag är null när det inte syns, och alla är det medan något spelas och medan `forut` visar källan. `friTid` är
 * den närmaste tiden där handtaget går att flytta, och null när det är låst i hela rörelsen.
 */
export type Justerlage =
  | { readonly slag: 'hamtar' }
  | { readonly slag: 'saknas' }
  | { readonly slag: 'fel' }
  | {
      readonly slag: 'klar'; readonly tid: number; readonly langd: number; readonly spelar: boolean; readonly forut: boolean;
      readonly gickInte: boolean; readonly steg: number; readonly besked: Besked; readonly handtag: Readonly<Record<'R' | 'L' | 'blick', Handtag | null>>;
      readonly friTid: Readonly<Record<'R' | 'L' | 'blick', number | null>>;
    };
export type Justerscen = {
  /** Stannar det som spelas och visar rutan närmast tiden. */
  tid(sekunder: number): void;
  /** Så många CSS-punkter från där draget började, inte från det förra anropet. Räknar bara rutan som syns. */
  dra(del: Del, sida: 'R' | 'L' | null, dx: number, dy: number, huvud: boolean): void;
  /** Draget är klart: det mäts, och läggs på om det går. */
  slapp(): void;
  /** Tar tillbaka det senaste draget, eller det som pågår. Visas källan går den tillbaka till det justerade, så att det som ändras syns. */
  angra(): void;
  /** Klippet med sina grannar, som det är eller som det var förut. Nekas aldrig: hur det gick står i läget. */
  spela(): Promise<void>;
  forut(pa: boolean): void;
  stang(): void;
};
/** Klippet, och grannarna i rundan ur `grannarna`. */
export type Justerfoljd = { readonly vald: Vald; readonly fore: Vald | null; readonly efter: Vald | null };
/** 3D-koden. Den är stor, och hämtas först när läget öppnas. */
export type Justerkod = Pick<typeof import('@scout/visning-scen3d'), 'skapaUppspelare'> & Pick<typeof import('@scout/innehall-rigg/baka'), 'skapaBakare' | 'baknyckel'>;

/** Samma gränser som i dockscen.ts: en fil, svaret och innehållet tillsammans, och 3D-koden. I ms. */
const LANGSTA_HAMTNING = 15_000;
const LANGSTA_KOD = 30_000;
/** Bakningens nyckel börjar med filmens avtryck. Här sparas inget, så den pekar inte på någon film. */
const INGEN_FILM = '0'.repeat(12);
/** Ligger kortet längre än så här från det som just lades är det nästa kort ur skon, i meter. Samma gräns som i dockspelaren. */
const ANNAT_KORT = 0.15;

async function laddaKoden(): Promise<Justerkod> {
  const [{ skapaUppspelare }, { skapaBakare, baknyckel }] = await Promise.all([import('@scout/visning-scen3d'), import('@scout/innehall-rigg/baka')]);
  return { skapaUppspelare, skapaBakare, baknyckel };
}

/** Nekas när tiden är ute. En import går inte att avbryta, och kan annars vänta för alltid. */
function inom<T>(ms: number, vad: Promise<T>): Promise<T> {
  const { promise: forSent, reject } = Promise.withResolvers<never>();
  const klocka = setTimeout(() => reject(new Error('Det tog för lång tid.')), ms);
  return Promise.race([vad, forSent]).finally(() => clearTimeout(klocka));
}

/** Släpper fram sidan en gång, så att knappen hinner ändras innan en bakning håller den upptagen. */
const paus = (): Promise<void> => new Promise((klar) => setTimeout(klar));

type Kallfil = { readonly docka: string; readonly rorelse: Rorelse };

/** Kastar när filen är trasig, eller när rörelsen inte går att justera. */
function lasKallan(fil: Uint8Array): Kallfil {
  const { docka, rorelse } = JSON.parse(new TextDecoder().decode(fil)) as Kallfil;
  const [brist] = provaRorelse(rorelse);
  if (brist) throw new Error(brist);
  if (rorelse.bordsform !== MATT.form || rorelse.gjordUr?.satt === 'justerad') throw new Error('Rörelsen går inte att justera vid det här bordet.');
  return { docka, rorelse };
}

/** Korten efter ett led. Det som tas försvinner först: ett vänt kort tas och läggs igen. */
const efterLedet = (kort: readonly Bordskort[], { lagger, tar = [] }: Pick<Dockled, 'lagger' | 'tar'>): readonly Bordskort[] =>
  [...kort.filter(({ id }) => !tar.includes(id)), ...(lagger ? [lagger] : [])];

/** Allt som är hämtat och uppställt. */
type Oppet = {
  readonly scen: Uppspelare; readonly docka: Docka; readonly bakare: Bakare; readonly baknyckel: Justerkod['baknyckel'];
  /** Figurens avtryck. En granne som hör till en annan figur räknas inte om. */
  readonly avtryck: string; readonly kalla: Rorelse; readonly fri: Frihet;
};

/** Skapas när läget öppnas, och börjar hämta genast. `hamta`, `ladda` och `vidBild` är till för provet: nätet, 3D-koden och skärmens bilder. */
export function skapaJusterscen(
  yta: HTMLCanvasElement,
  { bordsfil, dockfiler, bord, sko, slask }: Spelunderlag,
  { vald, fore, efter }: Justerfoljd,
  vidLage: (lage: Justerlage) => void,
  { hamta = fetch, ladda = laddaKoden, vidBild = (gor) => void requestAnimationFrame(gor) }: {
    hamta?: typeof fetch; ladda?: () => Promise<Justerkod>; vidBild?: (gor: () => void) => void;
  } = {},
): Justerscen {
  const folj = [fore, vald, efter].filter((ett) => ett !== null);
  const { led, bord: bordetForst } = planera(folj);
  const egen = folj.indexOf(vald);
  const { fil: egenFil, lagger, tar } = led[egen]!;
  /** Korten som ligger när klippet börjar. */
  const innan = led.slice(0, egen).reduce(efterLedet, bordetForst.kort);

  let scenen: Uppspelare | null = null;
  let oppet: Oppet | null = null;
  let stangd = false;

  let historik: Historik | null = null;
  let nr = 0;
  let visarForut = false;
  let spelar = false;
  let gickInte = false;
  /** Gäller tills något annat görs. Annars gäller beskedet i historiken. */
  let tillfalligt: Besked | null = null;
  /** Draget som pågår. `meter` är en CSS-punkts längd där det började. */
  let drar: { readonly drag: Omit<Drag, 'flytt'>; readonly meter: number; dx: number; dy: number } | null = null;
  let bildVantar = false;
  /** Korten som scenen har fått, eller null när dockan har lagt dem. */
  let ligger: string | null = null;
  /** Räknas upp för allt som avbryter en uppspelning, så att den inte börjar eller fortsätter efteråt. */
  let varv = 0;

  // Hämtningen --------------------------------------------------------------------------------------------------

  /** Null när filen inte finns. */
  const hamtaFil = async (fil: string): Promise<Uint8Array | null> => {
    const svar = await hamta(dockfiler + fil, { signal: AbortSignal.timeout(LANGSTA_HAMTNING) });
    if (svar.status === 404) return null;
    if (!svar.ok) throw new Error('Filen gick inte att hämta.');
    return new Uint8Array(await svar.arrayBuffer());
  };
  const hamtaKallan = async (fil: string): Promise<Kallfil | null> => {
    const innehall = await hamtaFil(`${fil}.spar`);
    return innehall && lasKallan(innehall);
  };

  const stangScenen = (): void => {
    const den = scenen;
    [scenen, oppet, drar] = [null, null, null];
    varv++;
    den?.stang();
  };
  const misslyckas = (): void => {
    if (stangd) return;
    stangScenen();
    vidLage({ slag: 'fel' });
  };

  const oppna = async (): Promise<void> => {
    const [kallan, figur] = await Promise.all([hamtaKallan(egenFil), hamtaFil('figur.glb')]);
    if (stangd) return;
    if (!kallan || !figur) return vidLage({ slag: 'saknas' });
    const { skapaUppspelare, skapaBakare, baknyckel } = await inom(LANGSTA_KOD, ladda());
    if (stangd) return;
    const scen = skapaUppspelare({
      yta,
      scen: {
        sceneId: 'justera', version: 1, dealer: { slag: 'stillbild' }, bord, mattversion: MATT.version, platsversion: PLATSVERSION,
        bakgrund: { slag: 'studio' }, sko, slask, stol: null, stillbild: null,
      },
      filer: { bord: bordsfil },
      niva: 'enkel',
      fel: () => void (scenen === scen && misslyckas()),
    });
    scenen = scen;
    scen.bytTillbehor({ sko, slask });
    const [bakare] = await Promise.all([skapaBakare({ fil: figur, avtryck: kallan.docka, lage: 'docka' }), scen.klar]);
    // Utan vila: hon syns först i klippets egen ruta, och inget hämtas för den.
    const docka = await scen.docka({ fil: `${dockfiler}docka.glb`, vila: null });
    if (scenen !== scen) return;
    const fri = frihet(kallan.rorelse, MATT);
    oppet = { scen, docka, bakare, baknyckel, avtryck: kallan.docka, kalla: kallan.rorelse, fri };
    historik = borjan(kallan.rorelse);
    nr = forstaRutan(fri);
    gor(visa);
    // Handtagen följer med när ytan ändrar storlek.
    if (scenen === scen) scen.vidPlatser(() => void (oppet && rapportera()));
  };

  // Det som syns ------------------------------------------------------------------------------------------------

  const sista = ({ spar }: Rorelse): number => spar.frames.length - 1;
  const synlig = ({ kalla }: Oppet): Rorelse => (visarForut ? kalla : nuet(historik!).rorelse);

  /** Korten på bordet i rutan, lagda och tagna i samma ruta som när dockan spelar klippet. */
  const bordetI = ({ kalla }: Oppet): readonly Bordskort[] => {
    const sist = sista(kalla);
    return efterLedet(innan, { lagger: nr >= (kalla.landning ?? sist) ? lagger : null, tar: lagger || nr === sist ? tar : [] });
  };
  /** Utan kortet när det ligger på bordet i rutan: där har scenen redan lagt det. Nästa kort ur skon är kvar i handen. */
  const utanLagt = (stallning: Stallning, rorelse: Rorelse): Stallning => {
    const { kort } = stallning;
    const landning = rorelse.landning ?? (lagger && tar.length ? sista(rorelse) : null);
    const lagt = landning !== null && nr >= landning ? rorelse.spar.frames[landning]!.card : null;
    return kort && lagt && Math.hypot(...kort.c.map((x, i) => x - lagt.c[i]!)) <= ANNAT_KORT ? { ...stallning, kort: null } : stallning;
  };

  function visa(det: Oppet, rorelse: Rorelse = synlig(det)): void {
    const { scen, bakare } = det;
    const kort = bordetI(det);
    const nyckel = kort.map(({ id }) => id).join(' ');
    // Korten först: posen stannar det hon gör, och lämnar bordet som det är.
    if (nyckel !== ligger) scen.lagg({ kort });
    ligger = nyckel;
    const [x, y, z] = rorelse.spar.frames[nr]!.g as [number, number, number];
    scen.visaPose({ stallning: utanLagt(bakare.ruta(rorelse, nr), rorelse), blick: [x, y, z] });
  }

  const handtaget = ({ scen, fri }: Oppet, del: Del, sida: 'R' | 'L' | null): Handtag | null => {
    const punkt = spelar || visarForut ? null : scen.punkt(del, sida);
    return punkt && { x: punkt.x, y: punkt.y, fri: kanFlyttas(fri, sida, nr) };
  };
  function rapportera(): void {
    const det = oppet!;
    const { bilderPerSekund: takt } = det.kalla;
    const friTid = (sida: 'R' | 'L' | null): number | null => {
      const ruta = narmastFria(det.fri, sida, nr);
      return ruta === null ? null : ruta / takt;
    };
    vidLage({
      slag: 'klar', tid: nr / takt, langd: sista(det.kalla) / takt, spelar, forut: visarForut, gickInte, steg: historik!.length - 1,
      besked: tillfalligt ?? nuet(historik!).besked,
      handtag: { R: handtaget(det, 'hand', 'R'), L: handtaget(det, 'hand', 'L'), blick: handtaget(det, 'blick', null) },
      friTid: { R: friTid('R'), L: friTid('L'), blick: friTid(null) },
    });
  }

  /** Gör det och säger hur det blev. Ett fel i räkningen eller bilden stänger scenen, så att läget aldrig låser sig. */
  function gor(vad: (det: Oppet) => void): void {
    if (!oppet) return;
    try {
      vad(oppet);
      if (oppet) rapportera();
    } catch {
      misslyckas();
    }
  }
  const avbryt = (): void => {
    if (spelar) ligger = null;
    [spelar, gickInte, drar, tillfalligt] = [false, false, null, null];
    varv++;
  };

  // Draget ------------------------------------------------------------------------------------------------------

  const draget = ({ drag, meter, dx, dy }: NonNullable<typeof drar>): Drag => ({ ...drag, flytt: franSkarmen(dx, dy, meter) });
  /** Flera drag mellan två bilder på skärmen blir en räkning, med det senaste. */
  const raknaVidBild = (): void => {
    if (bildVantar) return;
    bildVantar = true;
    vidBild(() => {
      bildVantar = false;
      const nu = drar;
      if (nu) gor((det) => visa(det, prova(det.kalla, historik!, draget(nu)).rorelse));
    });
  };

  // Spela -------------------------------------------------------------------------------------------------------

  const bakade = new WeakMap<Rorelse, Promise<Bakning | null>>();
  /** Null när rörelsen inte går att baka, till exempel för att en marker ligger på bordet. */
  const bakad = (rorelse: Rorelse): Promise<Bakning | null> => {
    const baka = async (): Promise<Bakning | null> => {
      await paus();
      if (!oppet) return null;
      const { bakare, baknyckel } = oppet;
      return (await bakare.bakad({ ...rorelse, id: baknyckel(INGEN_FILM, rorelse) })).bakning;
    };
    const redan = bakade.get(rorelse) ?? baka().catch(() => null);
    bakade.set(rorelse, redan);
    return redan;
  };

  const grannar = new Map<string, Promise<Bakning | null>>();
  /** Ur grannens spår, så att skarven räknas som klippet. Annars ur den bakade filen. Null när ingen av dem går att läsa. */
  const grannen = (fil: string): Promise<Bakning | null> => {
    const lasBakad = async (): Promise<Bakning | null> => {
      const [{ lasBakning }, innehall] = await Promise.all([inom(LANGSTA_HAMTNING, import('@scout/innehall-rigg/bakfil')), hamtaFil(fil)]);
      return innehall && lasBakning(innehall);
    };
    const las = async (): Promise<Bakning | null> => {
      const spar = await hamtaKallan(fil).catch(() => null);
      const egenBakning = spar && spar.docka === oppet?.avtryck ? await bakad(spar.rorelse) : null;
      const bakning = egenBakning ?? (await lasBakad().catch(() => null));
      // Den hämtas igen vid nästa tryck.
      if (!bakning) grannar.delete(fil);
      return bakning;
    };
    const redan = grannar.get(fil) ?? las();
    grannar.set(fil, redan);
    return redan;
  };

  const spela = async (): Promise<void> => {
    if (!oppet) return;
    const { docka } = oppet;
    const rorelse = synlig(oppet);
    // Hon står kvar i sin ruta medan klippen bakas.
    gor(() => {
      avbryt();
      spelar = true;
    });
    const mitt = varv;
    const galler = (): boolean => oppet !== null && mitt === varv;
    const bakningar = await Promise.all(led.map(({ fil }, plats) => (plats === egen ? bakad(rorelse) : grannen(fil))));
    if (!galler()) return;

    const stanna = (gick: boolean): void =>
      gor((det) => {
        avbryt();
        gickInte = !gick;
        visa(det);
      });
    const delar = delaDarDeInteMots(led.map((ett, plats): Dockled => ({ bakning: bakningar[plats]!, lagger: ett.lagger, tar: ett.tar })));
    const starta = (del: number): void => {
      const delen = delar[del];
      if (!delen) return stanna(true);
      try {
        docka.spela(delen, { ...(del === 0 ? { bord: bordetForst } : {}), klar: () => void (galler() && starta(del + 1)) });
      } catch {
        stanna(false);
      }
    };
    if (bakningar[egen]) starta(0);
    else stanna(false);
  };

  vidLage({ slag: 'hamtar' });
  oppna().catch(misslyckas);

  return {
    tid(sekunder) {
      gor((det) => {
        avbryt();
        nr = Math.min(sista(det.kalla), Math.max(0, Math.round(sekunder * det.kalla.bilderPerSekund)));
        visa(det);
      });
    },
    dra(del, sida, dx, dy, huvud) {
      if (!oppet || spelar || visarForut) return;
      const { scen, fri, kalla } = oppet;
      if (!kanFlyttas(fri, sida, nr)) {
        return gor(() => {
          avbryt();
          tillfalligt = LAST;
        });
      }
      const drag = { del, sida, tid: nr / kalla.bilderPerSekund, huvud: del === 'blick' && huvud };
      if (drar?.drag.del !== del || drar.drag.sida !== sida) {
        const punkt = scen.punkt(del, sida);
        if (!punkt) return;
        drar = { drag, meter: punkt.meter, dx, dy };
      }
      [drar.dx, drar.dy] = [dx, dy];
      raknaVidBild();
    },
    slapp() {
      const nu = drar;
      if (!nu) return;
      gor((det) => {
        avbryt();
        const lagt = laggPa(det.kalla, historik!, draget(nu), (a, b) => det.bakare.mat(a, b));
        [historik, tillfalligt] = [lagt.historik, lagt.besked];
        visa(det);
      });
    },
    angra() {
      gor((det) => {
        if (!drar) historik = angra(historik!);
        avbryt();
        visarForut = false;
        visa(det);
      });
    },
    spela,
    forut(pa) {
      gor((det) => {
        avbryt();
        visarForut = pa;
        visa(det);
      });
    },
    stang() {
      stangd = true;
      stangScenen();
    },
  };
}
