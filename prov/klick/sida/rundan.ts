// En hel runda ur rörelsepaketets lista: vilka filmbitar som spelas, och vilka kort som ligger på bordet i varje ruta.
// Bara räkning. Rundans rutor räknas från 0, och rutan där två led möts räknas en gång.
import type { Fyrhorning, KortId, Kortlage, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, slaskmitt } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Lista } from '@scout/innehall-rorelser/paket/format';
import { grafUr, SKON, spela, type Steg, VILAN } from '@scout/innehall-rorelser/paket/graf';
import type { Bordsbild, Bordskort, Kortmotiv } from '@scout/visning-scen3d';
import type { Spelplan } from '../kontrakt.ts';

const VANDNING = 'vand-kort';
const INSAMLING = 'samla-in';
/** Dealerns andra kort. Det ligger med baksidan upp tills det vänds. */
const DOLT = 'DC2' satisfies KortId;
const MOTIV: Readonly<Partial<Record<KortId, Kortmotiv>>> = {
  P2H1C1: { r: 'K', s: '♠' },
  P2H1C2: { r: '9', s: '♥' },
  DC1: { r: '6', s: '♦' },
  DC2: { r: '10', s: '♣' },
  DC3: { r: '5', s: '♥' },
};

const spelarkort = (kort: 1 | 2): Steg => ({ handling: 'ge-kort', mal: { plats: 2, hand: 1, kort }, lagger: `P2H1C${kort}` });
const dealerkort = (kort: 1 | 2 | 3): Steg => ({ handling: 'ge-kort', mal: { kort }, lagger: `DC${kort}` });

/** En spelare på plats 2 som står på två kort. Dealern vänder och tar ett tredje. */
export const RUNDAN: readonly Steg[] = [
  spelarkort(1),
  dealerkort(1),
  spelarkort(2),
  { ...dealerkort(2), sedan: SKON },
  // Dealern väntar på spelaren.
  { handling: 'vila', fran: VILAN, till: VILAN, vantar: true },
  { handling: VANDNING, lagger: DOLT },
  { ...dealerkort(3), sedan: SKON },
  { handling: INSAMLING, fran: VILAN },
  { handling: INSAMLING, mal: { plats: 2 } },
  { handling: INSAMLING, till: VILAN },
];

/** Var bunten är när så stor del av ledet har gått. Mellan två hållpunkter går den rakt. */
type Hallpunkt = Omit<Kortlage, 'skala'> & { readonly andel: number };

/** När handen har nått platsens kort och börjar dra i dem. */
const TAGET = 0.46;
/** Här tar dealerns andra hand över bunten. */
const MOTET = { mitt: [0.13, 0, -1.25], vridning: 0 } satisfies Omit<Hallpunkt, 'andel'>;
const SLASKEN = slaskmitt(MATT);
const over = ([x, , z]: Punkt, y: number): Punkt => [x, y, z];

/**
 * Buntens väg under handen från plats 2 till mötet, och sedan förbi dealerns kort, upp över slaskens kant och ner i den.
 * Inställda för ögat mot filmerna, eftersom listan inte säger var handen är. Nya filmer kan behöva nya tal.
 */
const TILL_MOTET: readonly Hallpunkt[] = [
  { andel: 0.7, mitt: [0.25, 0, -1.32], vridning: 20 },
  { andel: 1, ...MOTET },
];
const TILL_SLASKEN: readonly Hallpunkt[] = [
  { andel: 0, ...MOTET },
  { andel: 0.12, mitt: [0.13, 0, -1.34], vridning: 0 },
  { andel: 0.16, mitt: [0.08, 0, -1.36], vridning: 0 },
  { andel: 0.33, mitt: [-0.22, 0, -1.36], vridning: 0 },
  { andel: 0.42, mitt: [-0.47, 0, -1.37], vridning: 0 },
  { andel: 0.52, mitt: [-0.6, 0.17, -1.46], vridning: SLASKEN.vridning },
  { andel: 0.62, mitt: over(SLASKEN.mitt, 0.17), vridning: SLASKEN.vridning },
  { andel: 0.7, ...SLASKEN },
];

const langs = (vagen: readonly Hallpunkt[], andel: number): Omit<Hallpunkt, 'andel'> => {
  const nasta = vagen.find((en) => en.andel >= andel) ?? vagen.at(-1)!;
  const fran = vagen.findLast((en) => en.andel <= andel) ?? nasta;
  const del = nasta.andel > fran.andel ? (andel - fran.andel) / (nasta.andel - fran.andel) : 0;
  const mellan = (a: number, b: number): number => a + (b - a) * del;
  const axel = (i: 0 | 1 | 2): number => mellan(fran.mitt[i], nasta.mitt[i]);
  return { mitt: [axel(0), axel(1), axel(2)], vridning: mellan(fran.vridning, nasta.vridning) };
};

const losKort = (motiv: Bordskort['motiv'], { mitt, vridning }: Omit<Hallpunkt, 'andel'>, nr: number) => ({
  motiv,
  horn: kortHorn({ mitt: over(mitt, mitt[1] + nr * MATT.kort.tjocklek), vridning, skala: 1 }) as Fyrhorning,
});

/** Platsens kort när `andel` av ledet har gått, från det att handen har nått dem. */
function motMitten(bunt: readonly Bordskort[], andel: number): Bordsbild {
  const losa = bunt.map(({ id, motiv }, nr) => losKort(motiv, langs([{ andel: TAGET, ...kortplats(id) }, ...TILL_MOTET], andel), nr));
  return { kort: [], losa };
}

/** Alla kort på väg till slasken. Dealerns ligger stilla tills bunten når dem, och hamnar underst. */
function tillSlasken(bunt: readonly Bordskort[], dealerns: readonly Bordskort[], andel: number): Bordsbild {
  if (andel >= TILL_SLASKEN.at(-1)!.andel) return { kort: [], losa: [] };
  const handen = langs(TILL_SLASKEN, andel);
  const vantar = dealerns.filter(({ id }) => kortplats(id).mitt[0] < handen.mitt[0]);
  const tagna = [...dealerns, ...bunt].map((ett, nr) => ({ ett, nr })).filter(({ ett }) => !vantar.includes(ett));
  return { kort: vantar, losa: tagna.map(({ ett, nr }) => losKort(ett.motiv, handen, nr)) };
}

/** Korten som steget samlar in: platsens, eller allt som är kvar när dealern går hem. */
const samlas = ({ handling, mal, till }: Steg, kort: readonly Bordskort[]): readonly Bordskort[] => {
  if (handling !== INSAMLING) return [];
  return mal ? kort.filter(({ id }) => id.startsWith(`P${mal.plats}`)) : till === undefined ? [] : kort;
};

export type Runda = {
  readonly plan: Spelplan;
  /** Korten i ledets ruta. Samma objekt så länge inget har ändrats. */
  kort(led: number, ruta: number): Bordsbild;
  /** Var i filmerna rundans ruta finns. */
  plats(ruta: number): { readonly led: number; readonly ruta: number };
};

export function planera(lista: Lista, steg: readonly Steg[] = RUNDAN): Runda {
  const spelning = spela(grafUr(lista), steg);
  if (spelning.stopp !== null || spelning.led.length === 0) throw new Error('Filmerna räcker inte till en runda.');
  const rader = new Map(lista.rader.map((rad) => [rad.avtryck, rad]));

  const led: { avtryck: string; forsta: number; sista: number; start: number }[] = [];
  const landar: { id: KortId; ruta: number }[] = [];
  const bilder: { fran: number; bild: Bordsbild }[] = [{ fran: 0, bild: { kort: [] } }];
  const bordet = (): readonly Bordskort[] => bilder.at(-1)!.bild.kort;
  const utan = (borta: readonly Bordskort[]): readonly Bordskort[] => bordet().filter((ett) => !borta.includes(ett));
  const ta = (fran: number, tagen: KortId): void => void bilder.push({ fran, bild: { kort: bordet().filter(({ id }) => id !== tagen) } });
  const lagg = (fran: number, id: KortId, handling: string): void => {
    const motiv = id === DOLT && handling !== VANDNING ? null : (MOTIV[id] ?? null);
    bilder.push({ fran, bild: { kort: [...bordet().filter((ett) => ett.id !== id), { id, motiv }] } });
    landar.push({ id, ruta: fran });
  };

  /** Kort som handen har dragit till mötet. */
  let bunt: readonly Bordskort[] = [];
  let nu = 0;
  const luckor = [...spelning.luckor];
  /** Ett steg utan film: korten hamnar ändå rätt, mellan stegen runt omkring. */
  const utanFilm = (fore: number): void => {
    while (luckor.length > 0 && luckor[0]! < fore) {
      const ett = steg[luckor.shift()!]!;
      if (ett.lagger) lagg(nu, ett.lagger, ett.handling);
      const borta = samlas(ett, bordet());
      if (borta.length > 0) bilder.push({ fran: nu, bild: { kort: utan(borta) } });
    }
  };

  let forra: { avtryck: string; nr: number } | null = null;
  for (const { kant, film, steg: index } of spelning.led) {
    if (index !== null) utanFilm(index);
    const { avtryck, start, nr } = film;
    const langd = kant.rutor - 1;
    const sist = led.at(-1);
    if (sist && forra?.avtryck === avtryck && forra.nr + 1 === nr && sist.sista === start) sist.sista += langd;
    else led.push({ avtryck, forsta: start, sista: start + langd, start: nu });
    forra = film;

    const iRundan = (ruta: number): number => nu + Math.min(langd, Math.max(0, ruta - start));
    const foljder = rader.get(avtryck)?.kort ?? [];
    if (kant.tar) ta(iRundan(foljder.find(({ tar }) => tar === kant.tar)?.rutor[0] ?? start), kant.tar);
    if (kant.lagger) lagg(iRundan(foljder.find(({ lagger }) => lagger === kant.lagger)?.rutor[1] ?? start + langd), kant.lagger, kant.handling);

    // Filmerna visar inga egna kort i insamlingen, så lagret flyttar dem.
    const ett = index === null ? undefined : steg[index];
    const borta = ett ? samlas(ett, bordet()) : [];
    if (borta.length + bunt.length > 0) {
      const kvar = utan(borta);
      const forst = ett?.mal ? Math.floor(langd * TAGET) + 1 : 1;
      for (let i = forst; i <= langd; i++) {
        const { kort, losa } = ett?.mal ? motMitten(borta, i / langd) : tillSlasken(bunt, borta, i / langd);
        bilder.push({ fran: nu + i, bild: { kort: [...kvar, ...kort], losa } });
      }
      bunt = ett?.mal ? borta : [];
    }
    nu += langd;
  }
  utanFilm(steg.length);

  return {
    plan: { led, rutor: nu + 1, landar },
    kort(nr, ruta) {
      const { start, forsta } = led[nr]!;
      return bilder.findLast(({ fran }) => fran <= start + ruta - forsta)!.bild;
    },
    plats(ruta) {
      const nr = led.findIndex(({ start, forsta, sista }) => ruta <= start + sista - forsta);
      if (!Number.isInteger(ruta) || ruta < 0 || nr < 0) throw new RangeError(`Rutan ${ruta} finns inte. Sista rutan är ${nu}.`);
      return { led: nr, ruta: led[nr]!.forsta + ruta - led[nr]!.start };
    },
  };
}
