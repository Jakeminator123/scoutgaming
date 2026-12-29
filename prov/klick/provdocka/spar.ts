// Tre provspår. Varje ruta är ledvridningar som räknas framåt genom skelettet. Spårets punkter och dockans animation
// kommer därför ur samma tal, och det ena är facit för det andra.
import { FINGERNAMN, plats, PROVLEDER, SIDOR, stallning, TECKEN, TOPPAR } from './skelett.ts';
import type { Sida, Stallning, Vridningar } from './skelett.ts';
import type { Provhand, Provruta, Provspar, Punkt, SparId } from './typer.ts';
import { bakat, enhet, ganger, ihop, INGEN, kryss, langd, minus, plus, prick, rikta, runt, vrid } from './vektor.ts';

/** Var en hand är. Grader: `inat` vrider fingrarna mot kroppens mitt, `ned` lutar dem mot filten, `boj` kröker dem. */
type Handlage = { handled: Punkt; inat: number; ned: number; boj: number };
type Lage = Record<Sida, Handlage> & { lutning: number; huvudNed: number; huvudVanster: number };
/** Läget i en ruta. `lyft` är hur högt händerna går över raka vägen dit från rutan före. */
type Hallplats = { ruta: number; lage: Lage; lyft?: number };

const RAD = Math.PI / 180;
const blanda = (a: number, b: number, t: number): number => a + (b - a) * t;

const VILA: Lage = {
  Right: { handled: [-0.14, 0.06, -1.4], inat: 20, ned: 8, boj: 10 },
  Left: { handled: [0.14, 0.06, -1.4], inat: 20, ned: 8, boj: 10 },
  lutning: 2,
  huvudNed: 20,
  huvudVanster: 0,
};
const med = (sida: Sida, hand: Partial<Handlage>, ovrigt: Partial<Lage> = {}): Lage => ({
  ...VILA,
  ...ovrigt,
  [sida]: { ...VILA[sida], ...hand },
});

function lageVid(hallplatser: readonly Hallplats[], ruta: number): Lage {
  const nasta = hallplatser.findIndex((h) => h.ruta >= ruta);
  const b = hallplatser[nasta]!;
  if (b.ruta === ruta) return b.lage;
  const a = hallplatser[nasta - 1]!;
  const jamnt = (ruta - a.ruta) / (b.ruta - a.ruta);
  const t = jamnt * jamnt * (3 - 2 * jamnt);
  const tal = (las: (l: Lage) => number): number => blanda(las(a.lage), las(b.lage), t);
  const hand = (sida: Sida): Handlage => ({
    handled: [
      tal((l) => l[sida].handled[0]),
      tal((l) => l[sida].handled[1]) + (a.lage[sida] === b.lage[sida] ? 0 : (b.lyft ?? 0) * 4 * t * (1 - t)),
      tal((l) => l[sida].handled[2]),
    ],
    inat: tal((l) => l[sida].inat),
    ned: tal((l) => l[sida].ned),
    boj: tal((l) => l[sida].boj),
  });
  return {
    Right: hand('Right'),
    Left: hand('Left'),
    lutning: tal((l) => l.lutning),
    huvudNed: tal((l) => l.huvudNed),
    huvudVanster: tal((l) => l.huvudVanster),
  };
}

/** Armens och handens vridningar, så att handleden hamnar rätt och armbågen pekar nedåt och utåt. */
function armen(ut: Vridningar, kropp: Stallning, sida: Sida, hand: Handlage): void {
  const x = TECKEN[sida];
  const langs: Punkt = [x, 0, 0];
  const axel = kropp.punkt(`${sida}Arm`);
  const over = langd(minus(plats(`${sida}ForeArm`), plats(`${sida}Arm`)));
  const under = langd(minus(plats(`${sida}Hand`), plats(`${sida}ForeArm`)));
  const stracka = minus(hand.handled, axel);
  const avstand = langd(stracka);
  if (avstand > over + under - 0.005) throw new Error(`Provspåret når inte: ${sida} hand är ${avstand} m från axeln.`);
  const mot = enhet(stracka);
  const onskad: Punkt = [x * 0.6, -1, -0.3];
  const tvars = enhet(minus(onskad, ganger(mot, prick(onskad, mot))));
  const fram = (avstand ** 2 + over ** 2 - under ** 2) / (2 * avstand);
  const armbage = plus(plus(axel, ganger(mot, fram)), ganger(tvars, Math.sqrt(over ** 2 - fram ** 2)));
  const overarm = enhet(minus(armbage, axel));
  const underarm = enhet(minus(hand.handled, armbage));
  const gangjarn = enhet(ganger(kryss(overarm, underarm), -x));

  const varldOver = rikta(langs, overarm, gangjarn);
  const varldUnder = rikta(langs, underarm, gangjarn);
  const [inat, ned] = [hand.inat * RAD, hand.ned * RAD];
  const varldHand = rikta(
    langs,
    [-x * Math.sin(inat) * Math.cos(ned), -Math.sin(ned), Math.cos(inat) * Math.cos(ned)],
    [-x * Math.sin(inat) * Math.sin(ned), Math.cos(ned), Math.cos(inat) * Math.sin(ned)],
  );
  const lokalHand = ihop(bakat(varldUnder), varldHand);
  ut[`${sida}Arm`] = ihop(bakat(kropp.vridning(`${sida}Shoulder`)), varldOver);
  ut[`${sida}ForeArm`] = ihop(bakat(varldOver), varldUnder);
  ut[`${sida}Hand`] = lokalHand;
  // Handens vridning runt underarmen delas av vridlederna: hälften mitt på armen och allt vid handleden.
  const vridning = 2 * Math.atan2(lokalHand[0], lokalHand[3]);
  const kortaste = Math.atan2(Math.sin(vridning), Math.cos(vridning));
  ut[`${sida}ForeArmTwist1`] = runt([1, 0, 0], kortaste / 2);
  ut[`${sida}ForeArmTwist2`] = runt([1, 0, 0], kortaste);
  for (const finger of FINGERNAMN) {
    const riktning = enhet(minus(TOPPAR[sida][finger], plats(`${sida}Hand${finger}1`)));
    const axeln = kryss(riktning, [0, -1, 0]);
    for (const [i, del] of [1, 0.8, 0.5].entries()) {
      ut[`${sida}Hand${finger}${i + 1}`] = runt(axeln, hand.boj * del * RAD);
    }
  }
}

/** Alla vridningar i ett läge. `andning` och `ogon` är små tillägg i grader. */
function vridningarna(lage: Lage, andning: number, ogon: number): Vridningar {
  const ut: Vridningar = {};
  for (const led of ['Spine', 'Spine1', 'Spine2']) ut[led] = runt([1, 0, 0], (lage.lutning + andning) * RAD);
  ut['Head'] = ihop(runt([0, 1, 0], lage.huvudVanster * RAD), runt([1, 0, 0], lage.huvudNed * RAD));
  ut['eye.L'] = ut['eye.R'] = runt([0, 1, 0], ogon * RAD);
  const kropp = stallning(ut);
  for (const sida of SIDOR) armen(ut, kropp, sida, lage[sida]);
  return ut;
}

const handen = (s: Stallning, sida: Sida): Provhand => ({
  axel: s.punkt(`${sida}Arm`),
  armbage: s.punkt(`${sida}ForeArm`),
  handled: s.punkt(`${sida}Hand`),
  punkter: [
    s.punkt(`${sida}Hand`),
    ...FINGERNAMN.flatMap((f) => [
      ...[1, 2, 3].map((n) => s.punkt(`${sida}Hand${f}${n}`)),
      s.punkt(`${sida}Hand${f}3`, TOPPAR[sida][f]),
    ]),
  ],
});

type Kortgrepp = { sida: Sida; hamta: number; slapp: number };

function spar(id: SparId, hallplatser: readonly Hallplats[], tillagg: { andning?: number; ogon?: number } = {}, grepp?: Kortgrepp): Provspar {
  const sista = hallplatser.at(-1)!.ruta;
  const vridningar = Array.from({ length: sista + 1 }, (_, ruta) => {
    const vag = Math.sin((Math.PI * ruta) / sista) ** 2;
    return vridningarna(lageVid(hallplatser, ruta), (tillagg.andning ?? 0) * vag, (tillagg.ogon ?? 0) * vag);
  });
  const lagen = vridningar.map(stallning);

  // Kortet sitter fast i handen. Greppet räknas ur släppet, där kortet ligger platt på filten under fingrarna.
  let kortet = (_ruta: number): Provruta['kort'] => null;
  if (grepp) {
    const hand = `${grepp.sida}Hand`;
    const slapp = lagen[grepp.slapp]!;
    const topp = slapp.punkt(`${hand}Middle3`, TOPPAR[grepp.sida].Middle);
    const framat = vrid(slapp.vridning(hand), [TECKEN[grepp.sida], 0, 0]);
    const loss = bakat(slapp.vridning(hand));
    const mitt = vrid(loss, minus([topp[0], 0, topp[2]], slapp.punkt(hand)));
    const langs = vrid(loss, enhet([framat[0], 0, framat[2]]));
    const normal = vrid(loss, [0, 1, 0]);
    kortet = (ruta) => {
      if (ruta < grepp.hamta || ruta > grepp.slapp) return null;
      const s = lagen[ruta]!;
      const q = s.vridning(hand);
      return { mitt: plus(s.punkt(hand), vrid(q, mitt)), langs: vrid(q, langs), normal: vrid(q, normal) };
    };
  }

  const rutor = lagen.map((s, ruta): Provruta => {
    const huvud = ganger(plus(s.punkt('eye.L'), s.punkt('eye.R')), 0.5);
    const blickriktning = vrid(s.vridning('eye.L'), [0, 0, 1]);
    const alla = Object.fromEntries(PROVLEDER.map(({ namn }) => [namn, vridningar[ruta]![namn] ?? INGEN]));
    return {
      hoger: handen(s, 'Right'),
      vanster: handen(s, 'Left'),
      huvud,
      // Där blicken möter filten. Huvudet lutar alltid nedåt i spåren.
      blick: plus(huvud, ganger(blickriktning, -huvud[1] / blickriktning[1])),
      kort: kortet(ruta),
      vridningar: alla,
    };
  });
  return { id, bilderPerSekund: 30, fran: 'vila', till: 'vila', slapp: grepp?.slapp ?? null, hoft: plats('Hips'), rutor };
}

const vidSkon = med('Left', { handled: [0.38, 0.12, -1.42], inat: -30, ned: 0 }, { huvudVanster: 25 });
const vidPlatsen = med('Left', { handled: [0.08, 0.058, -1.34], inat: 0 }, { lutning: 4, huvudNed: 28 });
const fingrarnaNed = { handled: [-0.14, 0.141, -1.32], inat: 0, ned: 35 } as const;

export const PROVSPAR: Readonly<Record<SparId, Provspar>> = {
  vila: spar('vila', [{ ruta: 0, lage: VILA }, { ruta: 60, lage: VILA }], { andning: 1, ogon: 8 }),
  'ge-kort': spar(
    'ge-kort',
    [
      { ruta: 0, lage: VILA },
      { ruta: 12, lage: vidSkon, lyft: 0.03 },
      { ruta: 15, lage: vidSkon },
      { ruta: 30, lage: vidPlatsen, lyft: 0.05 },
      { ruta: 32, lage: vidPlatsen },
      { ruta: 45, lage: VILA, lyft: 0.03 },
    ],
    {},
    { sida: 'Left', hamta: 14, slapp: 31 },
  ),
  // Fingrarna kröks 35 grader på en ruta. De är över filten före och efter men går i en båge genom den emellan.
  'lag-hand': spar('lag-hand', [
    { ruta: 0, lage: VILA },
    { ruta: 14, lage: med('Right', { ...fingrarnaNed, boj: 15 }), lyft: 0.04 },
    { ruta: 15, lage: med('Right', { ...fingrarnaNed, boj: 50 }) },
    { ruta: 30, lage: VILA, lyft: 0.04 },
  ]),
};
