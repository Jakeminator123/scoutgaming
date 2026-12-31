// Två helt påhittade rörelselistor av olika form. De visar att räkningen inte är låst till ett visst pakets ankare, handlingar,
// antal, takt eller bildstorlek. Avtryck, versioner och namn är påhittade och har bara listans form.
import type { Kortfoljd, Lista, Mal, Pos, Rad, Skarv } from '@scout/innehall-rorelser/paket/format';

/** Avtrycket för påhittad film nummer `nr`, 1 till 255. */
export const avtryck = (nr: number): string => nr.toString(16).padStart(2, '0').repeat(32);

type Uppgift = Pick<Rad, 'handling' | 'mal' | 'kort' | 'skarvar'>;

function film(nr: number, fran: string, till: string, rutor: number, uppgift: Uppgift): Rad {
  const segment = Array.from({ length: (uppgift.skarvar?.length ?? 0) + 1 }, (_, i) => `${nr}-${i}`.padStart(12, '0'));
  return { avtryck: avtryck(nr), kategori: 'prov', mapp: 'L1', niva: 1, fran, till, rutor, segment, ...uppgift };
}

/**
 * En serie: filmerna efter varandra som en enda film utan handling. `stilla` säger hur många rutor extra dealern står still
 * efter en film, räknat från 0.
 */
function serie(nr: number, filmer: readonly Rad[], stilla: Readonly<Record<number, number>> = {}): Rad {
  const skarvar: Skarv[] = [];
  const kort: Kortfoljd[] = [];
  let start = 0;
  for (const [i, ett] of filmer.entries()) {
    for (const foljd of ett.kort ?? []) kort.push({ ...foljd, rutor: [start + foljd.rutor[0], start + foljd.rutor[1]] });
    const slut = start + ett.rutor - 1;
    start = slut + (stilla[i] ?? 0);
    if (i < filmer.length - 1) skarvar.push([slut, start, ett.till]);
  }
  return {
    avtryck: avtryck(nr),
    kategori: 'prov',
    mapp: 'L1',
    niva: 1,
    fran: filmer[0]!.fran,
    till: filmer.at(-1)!.till,
    rutor: start + 1,
    skarvar,
    segment: filmer.flatMap(({ segment }) => segment),
    kort,
  };
}

const pos = (ankare: string, version: string, mal?: Mal): Pos => ({ ankare, version: version.repeat(16), ...(mal ? { mal } : {}) });

const HELA_FILMER: readonly Rad[] = [
  film(1, 'vilar', 'vid-lucka', 11, { handling: 'hamta' }),
  film(2, 'vid-lucka', 'greppet', 7, { handling: 'ta' }),
  film(3, 'greppet', 'greppet', 21, { handling: 'lagg', mal: { plats: 2, hand: 1, kort: 1 }, kort: [{ rutor: [0, 12], lagger: 'P2H1C1' }] }),
  film(4, 'greppet', 'greppet', 25, { handling: 'lagg', mal: { plats: 5, hand: 1, kort: 1 }, kort: [{ rutor: [0, 14], lagger: 'P5H1C1' }] }),
  film(5, 'greppet', 'vilar', 31, { handling: 'lagg', mal: { kort: 1 }, kort: [{ rutor: [0, 10], lagger: 'DC1' }] }),
];
const { niva: _, ...PARKERAD } = film(7, 'vilar', 'vilar', 13, { handling: 'vinka' });

/** Få och hela givar, och en serie av dem: film 6. Film 7 är parkerad, alltså utan nivå. */
export const HELA: Lista = {
  bilderPerSekund: 30,
  bild: { bredd: 640, hojd: 360 },
  poser: { vilar: pos('vilar', 'a'), 'vid-lucka': pos('vid-lucka', 'b'), greppet: pos('greppet', 'c') },
  rader: [...HELA_FILMER, serie(6, HELA_FILMER), PARKERAD],
};

const [TREDJE, FJARDE]: readonly [Mal, Mal] = [{ plats: 3, hand: 2, kort: 3 }, { plats: 3, hand: 2, kort: 4 }];
const KAPADE_FILMER: readonly Rad[] = [
  film(17, 'norr', 'oster', 9, { handling: 'strack' }),
  film(18, 'oster', 'soder', 6, { handling: 'nyp' }),
  film(19, 'soder', 'mal-tre', 14, { handling: 'kort-ut', mal: TREDJE, kort: [{ rutor: [0, 11], lagger: 'P3H2C3' }] }),
  film(20, 'mal-tre', 'soder', 8, { handling: 'kort-hem', mal: TREDJE }),
  film(21, 'soder', 'mal-fyra', 14, { handling: 'kort-ut', mal: FJARDE, kort: [{ rutor: [0, 11], lagger: 'P3H2C4' }] }),
  film(22, 'mal-fyra', 'soder', 8, { handling: 'kort-hem', mal: FJARDE }),
];
/** Slutet av serien. Ingen egen film visar de bilderna, så den står inte i listan. */
const OKAND_BIT = film(99, 'soder', 'norr', 10, { kort: [{ rutor: [0, 6], lagger: 'P1H1C1' }] });

/** Visar samma bilder som de två första filmerna, i en film. Den är alltså ingen av seriens bitar. */
const TVA_I_EN: Rad = {
  ...film(26, 'norr', 'soder', 14, { handling: 'strack-och-nyp', skarvar: [[8, 8, 'oster']] }),
  segment: KAPADE_FILMER.slice(0, 2).flatMap(({ segment }) => segment),
};

/**
 * Kapade led: kortet läggs i en film och handen går hem i nästa. Serien är film 24. I den står dealern still i fyra rutor extra
 * efter film 18, och slutet har ingen egen film. Film 23 har en handling och en skarv inuti. Film 25 har en riktning.
 * Film 26 står först och visar de två första filmerna i en.
 */
export const KAPADE: Lista = {
  bilderPerSekund: 25,
  bild: { bredd: 360, hojd: 640 },
  poser: {
    norr: pos('norr', '1'),
    oster: pos('oster', '2'),
    soder: pos('soder', '3'),
    'mal-tre': pos('over-filten', '4', TREDJE),
    'mal-fyra': pos('over-filten', '5', FJARDE),
    'mal-egen': pos('over-filten', '6', { kort: 5 }),
  },
  rader: [
    TVA_I_EN,
    serie(24, [...KAPADE_FILMER, OKAND_BIT], { 1: 4 }),
    ...KAPADE_FILMER,
    film(23, 'soder', 'norr', 26, {
      handling: 'kort-hela', mal: { kort: 5 }, skarvar: [[12, 12, 'mal-egen']], kort: [{ rutor: [0, 10], lagger: 'DC5' }],
    }),
    film(25, 'soder', 'soder', 12, { handling: 'skjut', mal: { plats: 3, riktning: 'ut' } }),
  ],
};
