// Provdockan: klossar som sitter fast i lederna, fem ansiktsformer och en animation per provspår.
import { skrivGlb } from './glb.ts';
import type { Klipp, Yta } from './glb.ts';
import { laggKloss } from './kloss.ts';
import type { Ande } from './kloss.ts';
import { FINGERNAMN, lednummer, plats, PROVLEDER, SIDOR, TECKEN, TOPPAR } from './skelett.ts';
import { PROVSPAR } from './spar.ts';
import type { Provled, Provspar, Punkt } from './typer.ts';
import { minus, plus } from './vektor.ts';

const FORMER = ['jawOpen', 'eyeBlinkLeft', 'eyeBlinkRight', 'mouthSmileLeft', 'mouthSmileRight'] as const;
type Form = (typeof FORMER)[number];

const LIME: Punkt = [0.55, 0.8, 0.12];
const BLACK: Punkt = [0.05, 0.06, 0.12];
const MORK: Punkt = [0.01, 0.01, 0.02];

function kroppen() {
  const hud: NonNullable<Yta['hud']> = [];
  const farger: Punkt[] = [];
  const yta: Yta = { platser: [], normaler: [], trianglar: [], farger, hud };
  const flytt = new Map<Form, Punkt[]>(FORMER.map((f) => [f, []]));

  /** Varje ände sitter fast i en led, eller lika mycket i två. Med `form` flyttas hela klossen av ansiktsformen. */
  function kloss(farg: Punkt, fran: Ande, till: Ande, leder: [string | [string, string], string | [string, string]], form?: [Form, Punkt]): void {
    for (const ande of laggKloss(yta, fran, till)) {
      const led = leder[ande]!;
      const [a, b] = (typeof led === 'string' ? [led, led] : led).map(lednummer) as [number, number];
      hud.push(a === b ? { leder: [a, 0, 0, 0], vikter: [1, 0, 0, 0] } : { leder: [a, b, 0, 0], vikter: [0.5, 0.5, 0, 0] });
      farger.push(farg);
      for (const [namn, lista] of flytt) lista.push(form?.[0] === namn ? form[1] : [0, 0, 0]);
    }
  }
  const vid = (led: string, sida: number, upp: number, flyttad: Punkt = [0, 0, 0]): Ande => ({ mitt: plus(plats(led), flyttad), sida, upp });

  kloss(BLACK, vid('Hips', 0.15, 0.09, [0, -0.08, 0]), vid('Spine', 0.14, 0.09), ['Hips', ['Hips', 'Spine']]);
  kloss(BLACK, vid('Spine', 0.14, 0.09), vid('Spine2', 0.17, 0.1), [['Hips', 'Spine'], ['Spine1', 'Spine2']]);
  kloss(BLACK, vid('Spine2', 0.17, 0.1), vid('neck', 0.14, 0.06, [0, -0.02, 0]), [['Spine1', 'Spine2'], 'Spine2']);
  kloss(LIME, vid('neck', 0.05, 0.05, [0, -0.03, 0]), vid('Head', 0.05, 0.05, [0, 0.03, 0]), ['neck', 'Head']);

  // Huvudet: skallen, hakan, ögonen med lock, och mungiporna.
  const iHuvudet = (farg: Punkt, mitt: Punkt, [x, y, z]: Punkt, led = 'Head', form?: [Form, Punkt]): void => {
    const ande = (tecken: number): Ande => ({ mitt: plus(mitt, [0, 0, tecken * z]), sida: x, upp: y });
    kloss(farg, ande(-1), ande(1), [led, led], form);
  };
  const huvud = plats('Head');
  iHuvudet(LIME, plus(huvud, [0, 0.13, 0]), [0.075, 0.09, 0.09]);
  iHuvudet(LIME, plus(huvud, [0, 0.02, 0.01]), [0.06, 0.02, 0.075], 'Head', ['jawOpen', [0, -0.025, 0]]);
  for (const sida of SIDOR) {
    const oga = plats(sida === 'Left' ? 'eye.L' : 'eye.R');
    iHuvudet(MORK, oga, [0.012, 0.01, 0.008], sida === 'Left' ? 'eye.L' : 'eye.R');
    iHuvudet(LIME, plus(oga, [0, 0.022, 0.004]), [0.016, 0.011, 0.01], 'Head', [`eyeBlink${sida}`, [0, -0.02, 0]]);
    iHuvudet(MORK, plus(huvud, [TECKEN[sida] * 0.02, 0.055, 0.09]), [0.018, 0.004, 0.004], 'Head', [`mouthSmile${sida}`, [TECKEN[sida] * 0.006, 0.01, 0]]);
  }

  for (const sida of SIDOR) {
    const led = (namn: string): string => `${sida}${namn}`;
    kloss(BLACK, vid(led('Shoulder'), 0.05, 0.05), vid(led('Arm'), 0.05, 0.05), [led('Shoulder'), [led('Shoulder'), led('Arm')]]);
    kloss(BLACK, vid(led('Arm'), 0.05, 0.05), vid(led('ForeArm'), 0.04, 0.04), [[led('Shoulder'), led('Arm')], [led('Arm'), led('ForeArm')]]);
    // Underarmen vrids jämnt: vid armbågen inget, på mitten hälften och vid handleden allt.
    const mitten = plus(plats(led('ForeArm')), minus(plats(led('Hand')), plats(led('ForeArm'))).map((v) => v / 2) as unknown as Punkt);
    kloss(BLACK, vid(led('ForeArm'), 0.04, 0.04), { mitt: mitten, sida: 0.033, upp: 0.033 }, [[led('Arm'), led('ForeArm')], led('ForeArmTwist1')]);
    kloss(BLACK, { mitt: mitten, sida: 0.033, upp: 0.033 }, vid(led('Hand'), 0.027, 0.02), [led('ForeArmTwist1'), led('ForeArmTwist2')]);
    kloss(LIME, vid(led('Hand'), 0.025, 0.014), vid(led('HandMiddle1'), 0.042, 0.01, [0, 0, -0.01]), [led('Hand'), led('Hand')]);
    for (const finger of FINGERNAMN) {
      const [a, b, c] = [1, 2, 3].map((n) => led(`Hand${finger}${n}`)) as [string, string, string];
      const topp: Ande = { mitt: TOPPAR[sida][finger], sida: 0.005, upp: 0.005 };
      kloss(LIME, vid(a, 0.009, 0.008), vid(b, 0.008, 0.007), [a, [a, b]]);
      kloss(LIME, vid(b, 0.008, 0.007), vid(c, 0.007, 0.006), [[a, b], [b, c]]);
      kloss(LIME, vid(c, 0.007, 0.006), topp, [[b, c], c]);
    }
    kloss(BLACK, vid(led('UpLeg'), 0.075, 0.08), vid(led('Leg'), 0.06, 0.06), [led('UpLeg'), [led('UpLeg'), led('Leg')]]);
    kloss(BLACK, vid(led('Leg'), 0.06, 0.06), vid(led('Foot'), 0.045, 0.045), [[led('UpLeg'), led('Leg')], led('Foot')]);
    kloss(MORK, vid(led('Foot'), 0.045, 0.04, [0, -0.04, -0.06]), vid(led('Foot'), 0.045, 0.025, [0, -0.055, 0.17]), [led('Foot'), led('Foot')]);
  }
  return { yta, former: FORMER.map((namn) => ({ namn, flytt: flytt.get(namn)! })) };
}

function klippet({ id, bilderPerSekund, rutor }: Provspar): Klipp {
  // Hon blinkar en gång mitt i Vila. De andra klippen håller ansiktet stilla.
  const mitt = Math.floor(rutor.length / 2);
  const blink = (ruta: number): number => (id === 'vila' ? Math.max(0, 1 - Math.abs(ruta - mitt) / 4) : 0);
  return {
    namn: id,
    tider: rutor.map((_, i) => i / bilderPerSekund),
    // Varje led får en kanal, så att ett klipp aldrig lämnar kvar en led i läget från klippet före.
    vridningar: PROVLEDER.map(({ namn }, nod) => ({ nod, varden: rutor.map((r) => r.vridningar[namn]!) })),
    former: rutor.map((_, i) => FORMER.map((f) => (f.startsWith('eyeBlink') ? blink(i) : 0))),
  };
}

/** Fingrarnas ändmarkörer: en led utan hud i varje fingertopp, med namnet som games standard ger den. */
const andmarkorer = (): Provled[] =>
  SIDOR.flatMap((sida) =>
    FINGERNAMN.map((finger) => ({
      namn: `${sida}Hand${finger}4_End`,
      foralder: lednummer(`${sida}Hand${finger}3`),
      plats: TOPPAR[sida][finger],
    })),
  );

/** Med `andmarkorer` slutar varje finger i en ändmarkör. Utan den är filen densamma som förut, byte för byte. */
export function provdocka(val: { andmarkorer?: boolean } = {}): Uint8Array<ArrayBuffer> {
  const { yta, former } = kroppen();
  // Markörerna ligger sist, så att varje led i PROVLEDER behåller sitt nummer i huden och i klippen.
  const leder = val.andmarkorer ? [...PROVLEDER, ...andmarkorer()] : PROVLEDER;
  return skrivGlb({
    noder: leder.map(({ namn, foralder, plats: egen }, nr) => ({
      namn,
      plats: foralder < 0 ? egen : minus(egen, leder[foralder]!.plats),
      barn: leder.flatMap((l, i) => (l.foralder === nr ? [i] : [])),
    })),
    rot: lednummer('Hips'),
    ytor: [{ material: 'docka', farg: [1, 1, 1], yta }],
    hud: leder.map((l) => l.plats),
    former,
    klipp: Object.values(PROVSPAR).map(klippet),
  });
}
