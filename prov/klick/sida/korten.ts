// Scenen Korten: korten på bordet, som ligger, vänds eller samlas in. Tiden räknas här, för scenen känner inte till den.
import type { HandNr, KortId, Plats } from '@scout/innehall-bord/format';
import { kortplats } from '@scout/innehall-bord/platser';
import { type Bordsbild, type Bordskort, insamling, type Kortmotiv, vandning } from '@scout/visning-scen3d';
import type { Kortsida } from '../kontrakt.ts';
import { startaBordet } from './bordet.ts';
import { fonster } from './webbtyper.ts';

const RUTOR_PER_SEKUND = 60;
const PLATSER: readonly Plats[] = [1, 2, 3, 4, 5, 6, 7];
const VALORER: readonly Kortmotiv['r'][] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const FARGER: readonly Kortmotiv['s'][] = ['♠', '♥', '♦', '♣'];

/** Samma kort varje gång. En plats har samma valör på första kortet i alla sina händer, som efter en delning. */
function motivet(plats: Plats | 0, hand: HandNr, nr: number): Kortmotiv {
  const valor = 8 + plats * 5 + (nr - 1) * (2 * hand + 1);
  return { r: VALORER[valor % VALORER.length]!, s: FARGER[(plats + hand + nr) % FARGER.length]! };
}

/** Dealerns andra kort. Det ligger med baksidan upp tills det vänds. */
const DOLT = 'DC2' satisfies KortId;
const DOLT_MOTIV = motivet(0, 1, 2);

const nummer = (antal: number): readonly number[] => Array.from({ length: antal }, (_, i) => i + 1);
const laggUt = (hander: readonly HandNr[], kortVar: number, dealerns: number): readonly Bordskort[] => [
  ...PLATSER.flatMap((plats) =>
    hander.flatMap((hand) => nummer(kortVar).map((nr): Bordskort => ({ id: `P${plats}H${hand}C${nr}`, motiv: motivet(plats, hand, nr) }))),
  ),
  ...nummer(dealerns).map((nr): Bordskort => ({ id: `DC${nr}`, motiv: nr === 2 ? null : motivet(0, 1, nr) })),
];

const KORTEN: Readonly<Record<string, readonly Bordskort[]>> = {
  tva: laggUt([1], 2, 2),
  delat: laggUt([1, 2, 3, 4], 2, 2),
  manga: laggUt([1], 7, 12),
};

/** En rörelse: först stilla, sedan på väg och till sist stilla igen. Talen är antalet rutor. */
type Rorelse = { fore: number; vagen: number; efter: number; bild(kort: readonly Bordskort[], andel: number): Bordsbild };

const RORELSER: Readonly<Record<string, Rorelse>> = {
  ligger: { fore: 1, vagen: 0, efter: 0, bild: (kort) => ({ kort }) },
  vands: {
    fore: 45,
    vagen: 45,
    efter: 75,
    bild(kort, andel) {
      if (andel === 0) return { kort };
      if (andel === 1) return { kort: kort.map((ett) => (ett.id === DOLT ? { id: DOLT, motiv: DOLT_MOTIV } : ett)) };
      const mjukt = (1 - Math.cos(Math.PI * andel)) / 2;
      return { kort: kort.filter(({ id }) => id !== DOLT), losa: [{ horn: vandning(kortplats(DOLT), mjukt), motiv: DOLT_MOTIV }] };
    },
  },
  samlas: { fore: 45, vagen: 400, efter: 45, bild: insamling },
};

export async function startaKorten(yta: unknown, val: Readonly<Record<string, string>>): Promise<Kortsida> {
  const kort = KORTEN[val.kort ?? ''];
  const rorelse = RORELSER[val.visa ?? ''];
  if (!kort || !rorelse) throw new Error('Valet finns inte.');
  const rutor = rorelse.fore + rorelse.vagen + rorelse.efter;
  const bordet = await startaBordet(yta, val);

  let visad = -1;
  /** Ritar bara när rutan är en annan, eftersom en skärm kan visa fler bilder än rörelsen har. */
  const visa = (ruta: number): void => {
    if (ruta === visad) return;
    const andel = Math.min(1, Math.max(0, (ruta - rorelse.fore + 1) / (rorelse.vagen + 1)));
    bordet.lagg(rorelse.bild(kort, andel));
    visad = ruta;
  };

  let nasta: number | null = null;
  const stanna = (): void => {
    if (nasta !== null) fonster.cancelAnimationFrame(nasta);
    nasta = null;
  };
  try {
    visa(0);
  } catch (fel) {
    bordet.stang();
    throw fel;
  }
  // Den som har bett om mindre rörelse får första rutan.
  if (rutor > 1 && !fonster.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let start: number | null = null;
    const spela = (nu: number): void => {
      nasta = fonster.requestAnimationFrame(spela);
      start ??= nu;
      visa(Math.floor(((nu - start) / 1000) * RUTOR_PER_SEKUND) % rutor);
    };
    nasta = fonster.requestAnimationFrame(spela);
  }

  return {
    ...bordet,
    rutor,
    stall(ruta) {
      if (!Number.isInteger(ruta) || ruta < 0 || ruta >= rutor) throw new RangeError(`Rutan ${ruta} finns inte. Sista rutan är ${rutor - 1}.`);
      stanna();
      visad = -1;
      visa(ruta);
    },
    punkt(led) {
      throw new Error(`Korten har inga leder, så ${led} finns inte.`);
    },
    lagg(bild) {
      stanna();
      visad = -1;
      bordet.lagg(bild);
    },
    stang() {
      stanna();
      bordet.stang();
    },
  };
}
