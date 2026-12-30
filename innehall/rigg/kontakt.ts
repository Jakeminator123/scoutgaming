// Dealerns händer mot filten: var en hands lägsta punkt är, och ett litet lyft av underarmen när handen är under.
//
// Figurmodellen lägger redan händerna på filten, men mäter bara hud som mest hör till handen, och slutar efter tre försök.
// Här mäts mer av huden, på den docka som bakas.
import { MATT } from '@scout/innehall-bord/matt';
import { Matrix4, Quaternion, Vector3, type Object3D, type SkinnedMesh } from 'three';

const SIDOR = ['Right', 'Left'] as const;
/** Så stor del av hudens vikt ska sitta i handens leder. Med en fjärdedel kommer handledens undersida med. */
const HANDENS_DEL = 0.25;
/** Så högt över filten en lyft hand hamnar, i meter. Figurmodellen lägger fingrarna på samma höjd. */
const LUFT = 0.000_05;
/** Närmare än så här i sidled lyfter underarmen inte handen, utan drar den. */
const KORTAST_ARM = 0.05;
/** När handen lyfts kan en annan punkt bli den lägsta. Så många gånger prövas det. */
const FORSOK = 8;

type Hud = { readonly nat: SkinnedMesh; readonly horn: readonly number[]; readonly leder: ReadonlySet<number>; readonly matriser: Matrix4[] };
type Hand = { readonly underarm: Object3D; readonly hud: readonly Hud[] };

/** Ett tal för höger hand och ett för vänster, i meter. */
export type Hander = readonly [hoger: number, vanster: number];

export type Handmatare = {
  /** Varje hands lägsta punkt över filten. `Infinity` när handen inte är över filten. */
  lagst(): Hander;
  /** Lyfter varje hand som är lägre än `minst`, och svarar hur långt var och en lyftes. Noll: handen är inte rörd. */
  lyft(minst?: Hander): Hander;
};

export const overFilten = (x: number, z: number): boolean => {
  const { mitt, radie, bakkant } = MATT.filt;
  return z >= bakkant && (x - mitt[0]) ** 2 + (z - mitt[2]) ** 2 <= radie ** 2;
};

function handensHud(nat: SkinnedMesh, sida: string): Hud {
  const { skinIndex, skinWeight } = nat.geometry.attributes;
  const iHanden = nat.skeleton.bones.map(({ name }) => name.startsWith(`${sida}Hand`));
  const horn: number[] = [];
  const leder = new Set<number>();
  for (let i = 0; i < skinIndex!.count; i++) {
    let del = 0;
    for (let k = 0; k < 4; k++) if (iHanden[skinIndex!.getComponent(i, k)]) del += skinWeight!.getComponent(i, k);
    if (del < HANDENS_DEL) continue;
    horn.push(i);
    for (let k = 0; k < 4; k++) if (skinWeight!.getComponent(i, k)) leder.add(skinIndex!.getComponent(i, k));
  }
  return { nat, horn, leder, matriser: nat.skeleton.bones.map(() => new Matrix4()) };
}

/** Den lägsta punkten över filten, eller null. Ledernas matriser ska vara räknade. */
function lagstaPunkt(hand: Hand): Vector3 | null {
  const lagst = new Vector3(0, Infinity, 0);
  const lokal = new Vector3();
  for (const { nat, horn, leder, matriser } of hand.hud) {
    const { position, skinIndex, skinWeight } = nat.geometry.attributes;
    const { bones, boneInverses } = nat.skeleton;
    const bas = new Matrix4().multiplyMatrices(nat.matrixWorld, nat.bindMatrixInverse);
    for (const led of leder) matriser[led]!.multiplyMatrices(bas, bones[led]!.matrixWorld).multiply(boneInverses[led]!).multiply(nat.bindMatrix);
    for (const i of horn) {
      lokal.fromBufferAttribute(position!, i);
      const punkt = [0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const vikt = skinWeight!.getComponent(i, k);
        if (!vikt) continue;
        const m = matriser[skinIndex!.getComponent(i, k)]!.elements;
        for (let j = 0; j < 3; j++) punkt[j]! += vikt * (lokal.x * m[j]! + lokal.y * m[j + 4]! + lokal.z * m[j + 8]! + m[j + 12]!);
      }
      const [x, y, z] = punkt as [number, number, number];
      if (y < lagst.y && overFilten(x, z)) lagst.set(x, y, z);
    }
  }
  return Number.isFinite(lagst.y) ? lagst : null;
}

/** Vrider underarmen uppåt runt armbågen, så att `punkt` hamnar på höjden `mal`. Falskt när armen är för brant. */
function lyftUnderarmen(underarm: Object3D, punkt: Vector3, mal: number): boolean {
  const arm = punkt.clone().sub(underarm.getWorldPosition(new Vector3()));
  const [langd, sidled] = [arm.length(), Math.hypot(arm.x, arm.z)];
  if (sidled < KORTAST_ARM) return false;
  const vinkel = Math.asin(Math.min(1, (arm.y + mal - punkt.y) / langd)) - Math.atan2(arm.y, sidled);
  const axel = new Vector3(-arm.z, 0, arm.x).normalize().applyQuaternion(underarm.parent!.getWorldQuaternion(new Quaternion()).invert());
  underarm.quaternion.premultiply(new Quaternion().setFromAxisAngle(axel, vinkel)).normalize();
  underarm.updateMatrixWorld(true);
  return true;
}

export function handmatare(rot: Object3D): Handmatare {
  const nat: SkinnedMesh[] = [];
  rot.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) nat.push(o as SkinnedMesh);
  });
  const hander = SIDOR.map((sida): Hand => ({ underarm: rot.getObjectByName(`${sida}ForeArm`)!, hud: nat.map((n) => handensHud(n, sida)) }));
  if (hander.some(({ hud }) => !hud.some(({ horn }) => horn.length))) throw Error('Dockan har ingen hud på en av händerna.');

  const vardera = (gor: (hand: Hand, nr: 0 | 1) => number): Hander => {
    rot.updateMatrixWorld(true);
    return [gor(hander[0]!, 0), gor(hander[1]!, 1)];
  };
  return {
    lagst: () => vardera((hand) => lagstaPunkt(hand)?.y ?? Infinity),
    lyft: (minst = [0, 0]) =>
      vardera((hand, nr) => {
        const fore = lagstaPunkt(hand);
        if (!fore || fore.y >= minst[nr]) return 0;
        const mal = minst[nr] + LUFT;
        let punkt: Vector3 | null = fore;
        for (let forsok = 0; forsok < FORSOK && punkt && punkt.y < mal - 1e-7; forsok++) {
          if (!lyftUnderarmen(hand.underarm, punkt, mal)) break;
          punkt = lagstaPunkt(hand);
        }
        if (punkt && punkt.y < minst[nr]) throw Error('Handen är under filten och går inte att lyfta med underarmen.');
        return mal - fore.y;
      }),
  };
}
