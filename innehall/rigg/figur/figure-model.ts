// Laddar en docka och ställer hela kroppen i en pose.
// Speglad ur games (rorelser/rigg/dockan/kropp/figure-model.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import { type Bone, Group, LoadingManager, MathUtils, Matrix4, type Mesh, type Object3D, Quaternion, type SkinnedMesh, TextureLoader, Vector3 } from 'three';
import {fackgolv, type Provfack} from './markerfack.ts';
import {nackstod} from './nacke.ts';
import {BORDSKALIBRERING_CM, REFERENSHOJD_CM} from './hojd.ts';
import {fingrar as FINGERS,fingertoppar,hand as handstandard,handpunkter} from './hand.ts';
import {blinkaMedFormer, OGONFORMER, ogonpar, sattMimik} from './rigg.ts';
import {falangplan,fingergrepp} from './fingergrepp.ts';
import {stodForTumme} from './kortgrepp.ts';
import {justeraHogerM1,platsForHogerfingrar,platsVidPekning} from './hogerfingrar.ts';
import {skyddaInsamling} from './insamling.ts';
import {friaVansterfingrar} from './vansterfingrar.ts';
import {fingerplats} from './fingerplats.ts';
import {ankarmal,naraSkon,skostod,spretning,vansterkort} from './handmatt.ts';
import {skogrepp} from './skogrepp.ts';
import {fingerlage,type Handlage} from './handplan.ts';
import {bordskontakt, hudmatt, relingsdjup, stodVidReling, vilovikt} from './bordskontakt.ts';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {CARD, type Vec3} from './bordet.ts';
import {dollFrame, dollNamed, GRUND, LIVE_DOLLS} from './doll.ts';
import {HANDLED, handledensBojning} from './hand-rule.ts';
import {LIVE, LIVE_CAMERA} from './bordet.ts';
import {fingertopp} from './fingertopp.ts';
import {stodhand,vilohand} from './vilohand.ts';
import {pappretsHojd} from './korttumboj.ts';
import {armbagslagen, armvridning, bandvridning, bojaxel, type Armbagsband} from './armbage.ts';
import {fotstod, hojArmbage, midjeniva} from './armbagslyft.ts';
import {armbagsriktning, fotplan, friHandled, grundhoft, hallning, vilokna, type Riggroll} from './individuell.ts';

type HeldCard = {c: number[]; l: number[]; n: number[]; b?: number[]; tumfas?: number; stack?: number; pinch?: number;
  oppningsgrepp?: number; tumgrepp?: number; langgrepp?: number; mjukOppning?: boolean};
type TableItem = {slag: string; plats?: string; yaw?: number; antal: number; c: number[]; tumgrepp?: number};
export type FigurePose = {
  armbagsvridRad?: readonly [number, number];
  provfack?: Provfack; handlage?: Handlage; anpassning?: 'individuell'; roll?: Riggroll; plattformCm?: number; vansterLyftCm?: number; sargRad?: readonly [number,number]; huvud?: Vec3; card?: HeldCard | null; hip: Vec3; shoulders: [Vec3, Vec3]; arms: {shoulder: Vec3; elbow: Vec3; wrist: Vec3}[]; hands: ({forward: Vec3; palm: Vec3; points?: Vec3[]; kantstod?:number} | null)[]; looks: Vec3; lookAt?: Vec3; headAt?: Vec3; headLate?: Vec3; headTilt?: number; face?: Record<string, number>; seated?: boolean};
type FrameArm = {s: number[]; e: number[]; w: number[]; p: number[][]; kantstod?:number};
export function poseOfFrame(f: {provfack?: Provfack; bord?: TableItem[]; card?: HeldCard | null; mjukOppning?: boolean; R: FrameArm; L: FrameArm; h: number[]; g: number[]; hv?: number[]; hvSen?: number[]; ht?: number; a?: Record<string, number> | null}, hip: number[]): FigurePose {
  const s3 = (p: number[], q: number[]): Vec3 => [p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!];
  const hand = (p: number[][], side: 1 | -1) => { const a = s3(p[5]!, p[0]!), b = s3(p[17]!, p[0]!), n: Vec3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    return {forward: s3([(p[9]![0]! + p[12]![0]!) / 2, (p[9]![1]! + p[12]![1]!) / 2, (p[9]![2]! + p[12]![2]!) / 2], p[0]!), palm: [n[0] * side, n[1] * side, n[2] * side] as Vec3, points: p as Vec3[]}; };
  const l = s3(f.g, f.h), n = Math.hypot(l[0], l[1], l[2]) || 1;
  const stack = f.bord?.find(b => b.plats === 'hand' && b.slag === 'kortbunt'), yaw = stack?.yaw ?? 0;
  const card = stack ? {c: stack.c, l: [Math.sin(yaw), 0, Math.cos(yaw)], n: [0, 1, 0], stack: stack.antal, pinch: stack.tumgrepp}
    : f.mjukOppning&&f.card ? {...f.card,mjukOppning:true} : f.card;
  return {card, huvud: f.h as Vec3, hip: hip as Vec3, shoulders: [f.R.s as Vec3, f.L.s as Vec3], arms: [f.R, f.L].map(x => ({shoulder: x.s as Vec3, elbow: x.e as Vec3, wrist: x.w as Vec3})),
    hands: [{...hand(f.R.p, 1),kantstod:f.R.kantstod}, hand(f.L.p, -1)], looks: [l[0] / n, l[1] / n, l[2] / n], lookAt: f.g as Vec3, face: f.a ?? {},
    ...(f.provfack ? {provfack:f.provfack} : {}),
    ...(f.hv ? {headAt: f.hv as Vec3} : {}), ...(f.hvSen ? {headLate: f.hvSen as Vec3} : {}), ...(f.ht ? {headTilt: f.ht} : {})};
}
export type Figure = {fingerHud(): Vec3[]; armsnitt(): Vector3[]; root: Group; scale: number; triangles: number; about: Record<string, unknown>; pose(p: FigurePose): void; seat(): Vec3; measure(): {sargRad: [number,number]; wristTargets: Vec3[]; roll: number[]; elbow: number[]; wrist: number[]; wristAsked: number[]; twist: number[]; wristTwist: number[]; gazeShort: number; headDir: number[]; eyeDir: number[]}};
const WRIST = HANDLED.kon * Math.PI / 180;
const FOREARM = {full: 70 * Math.PI / 180, most: 95 * Math.PI / 180};
const FOREARM_TWISTED = {full: 100 * Math.PI / 180, most: 120 * Math.PI / 180};
const STRAIGHT = 1e-4;
export const TWIST_NODES = [0, 0.5, 1] as const;
const TWIST_SHARE = TWIST_NODES.slice(1).map(u => (u - TWIST_NODES[0]) / (TWIST_NODES[2] - TWIST_NODES[0]));
const SPINE: readonly (readonly string[])[] = [['Hips'], ['Spine'], ['Spine1', 'Spine01', 'Chest'], ['Spine2', 'Spine02']];
const TRUNK = {hip: [12, 12, 30], spine: [2, 2, 2], collar: [4, 4, 30], steps: 4} as const;
const STANDING = {hipPitch: 4, taper: 0.4, protraction: 0.3} as const;
export const EVEN_TRUNK: ReadonlySet<string> = new Set(Object.keys(LIVE_DOLLS));
const UPRIGHT = {back: 0.04, hip: 0.012, reach: [0.7, 1], hand: [0.25, 0.4]} as const;
const SEATED = {drop: 7, out: 6, back: [10, 3], toes: 14} as const;
const SPINE_BEFORE = [[30, 30, 30], [8, 12, 8], [2, 3, 2], [1, 1, 1]] as const;
const HEAD = {most: 40 * Math.PI / 180, neck: 0.4}, EYES = 35 * Math.PI / 180;
export const EYE_SHAPES = OGONFORMER;

export type Storleksprov = number | 'fil';
export function dealerhojd(filCm: number, angiven: number | undefined, aldreExport: boolean, prov?: Storleksprov) {
  if (typeof prov === 'number') return prov;
  return angiven ?? (prov !== 'fil' && aldreExport && Math.abs(filCm-190) <= 0.25 ? REFERENSHOJD_CM : undefined);
}

function handensMatt(mesh: SkinnedMesh, sida: string, hand: Object3D) {
  const led = (namn: string) => hand.getObjectByName(sida+'Hand'+namn+'1')?.getWorldPosition(new Vector3());
  const mitt = led('Middle'), pek = led('Index'), lill = led('Pinky');
  if (!mitt || !pek || !lill) return null;
  const handled = hand.getWorldPosition(new Vector3()), fram = mitt.sub(handled), knoge = fram.length();
  fram.normalize();
  const tvars = pek.sub(lill);
  tvars.addScaledVector(fram,-tvars.dot(fram)).normalize();
  const {skinIndex,skinWeight} = mesh.geometry.attributes, p = new Vector3();
  const ingar = mesh.skeleton.bones.map(b => b.name.startsWith(sida+'Hand') && !b.name.includes('Thumb'));
  let min=Infinity, max=-Infinity, langd=0, antal=0;
  for(let i=0;i<skinIndex!.count;i++) {
    let k=0;
    for(let j=1;j<4;j++) if(skinWeight!.getComponent(i,j)>skinWeight!.getComponent(i,k)) k=j;
    if(!ingar[skinIndex!.getComponent(i,k)]) continue;
    mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld).sub(handled);
    const z=p.dot(fram);
    langd=Math.max(langd,z);
    if(Math.abs(z-knoge)>0.14*knoge) continue;
    antal++;
    const x=p.dot(tvars);
    min=Math.min(min,x);max=Math.max(max,x);
  }
  return antal>=10 && max>min && langd>knoge ? {bredd:max-min,langd} : null;
}

export function blickcentrum(mesh: SkinnedMesh, head: Object3D): Vector3 | null {
  const geo = mesh.geometry, former = geo.morphAttributes.position, index = mesh.morphTargetDictionary;
  if (!index || !former || !geo.morphTargetsRelative) return null;
  const mitt = (sida: string) => {
    const inat = former[index['eyeLookIn' + sida]!], utat = former[index['eyeLookOut' + sida]!];
    if (!inat || !utat) return null;
    const kandidater: {i: number; vikt: number}[] = [];
    for (let i = 0; i < inat.count; i++) {
      const vikt = Math.min(Math.abs(inat.getX(i)), Math.abs(utat.getX(i)));
      if (vikt > 0) kandidater.push({i, vikt});
    }
    const valda = kandidater.sort((a,b) => b.vikt-a.vikt).slice(0,40);
    if (!valda.length) return null;
    const summa = new Vector3();
    for (const {i} of valda) {
      const v = new Vector3().fromBufferAttribute(geo.attributes.position!, i);
      summa.add(mesh.localToWorld(mesh.applyBoneTransform(i, v)));
    }
    return summa.divideScalar(valda.length);
  };
  const l = mitt('Left'), r = mitt('Right');
  if (!l || !r) return null;
  const mellan = l.distanceTo(r);
  return mellan >= 0.03 && mellan <= 0.10 ? head.worldToLocal(l.lerp(r, 0.5)) : null;
}
const SIDES = ['Right', 'Left'] as const, v = (p: Vec3) => new Vector3(p[0], p[1], p[2]), round = (p: Vector3) => [p.x, p.y, p.z].map(n => Math.round(n * 1000) / 1000);

function uprightShare(p: FigurePose, arm: number): number {
  const fade = (x: number, [from, to]: readonly [number, number]) => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return 1 - t * t * (3 - 2 * t); };
  return p.arms.reduce((share, a) => share * fade(v(a.wrist).distanceTo(v(a.shoulder)) / arm, UPRIGHT.reach) * fade(a.wrist[1], UPRIGHT.hand), 1);
}
function liftOut(out: Vector3, dir: Vector3, off: number, high: number, side: 'Left' | 'Right'): void {
  const round = new Vector3().crossVectors(dir, out), top = Math.hypot(out.y, round.y) * off;
  if (out.y * off >= high || top < 1e-6) return;
  const mid = Math.atan2(round.y, out.y), half = Math.acos(Math.min(1, high / top));
  const outward = dir.z > 0 && out.y < 0 ? side === 'Left' : round.y > 0;
  const t = outward ? mid - half : mid + half;
  out.multiplyScalar(Math.cos(t)).addScaledVector(round, Math.sin(t));
}

function axes(points: Vector3[]): {centre: Vector3; axes: Vector3[]} {
  const c = points.reduce((s, p) => s.add(p), new Vector3()).multiplyScalar(1 / points.length), a = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], e = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (const p of points) { const d = [p.x - c.x, p.y - c.y, p.z - c.z]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) a[i]![j]! += d[i]! * d[j]!; }
  for (let sweep = 0; sweep < 24; sweep++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) { if (Math.abs(a[p!]![q!]!) < 1e-18) continue;
    const t = (a[q!]![q!]! - a[p!]![p!]!) / (2 * a[p!]![q!]!), tan = Math.sign(t || 1) / (Math.abs(t) + Math.sqrt(t * t + 1)), cos = 1 / Math.sqrt(tan * tan + 1), sin = tan * cos;
    for (let k = 0; k < 3; k++) { const x = a[k]![p!], y = a[k]![q!]; a[k]![p!] = cos * x! - sin * y!; a[k]![q!] = sin * x! + cos * y!; }
    for (let k = 0; k < 3; k++) { const x = a[p!]![k], y = a[q!]![k]; a[p!]![k] = cos * x! - sin * y!; a[q!]![k] = sin * x! + cos * y!; }
    for (let k = 0; k < 3; k++) { const x = e[k]![p!], y = e[k]![q!]; e[k]![p!] = cos * x! - sin * y!; e[k]![q!] = sin * x! + cos * y!; } }
  const order = [0, 1, 2].sort((i, j) => a[j]![j]! - a[i]![i]!);
  return {centre: c, axes: order.map(i => new Vector3(e[0]![i], e[1]![i], e[2]![i]).normalize())};
}

type Q4 = [number, number, number, number];
const qmul = (a: Q4, b: Q4): Q4 => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qexp = (x: number, y: number, z: number): Q4 => { const t = Math.hypot(x, y, z), s = t < 1e-12 ? 0.5 : Math.sin(t / 2) / t; return [x * s, y * s, z * s, Math.cos(t / 2)]; };
const qrot = (q: Q4, p: Vec3): Vec3 => { const [x, y, z, w] = q, tx = 2 * (y * p[2] - z * p[1]), ty = 2 * (z * p[0] - x * p[2]), tz = 2 * (x * p[1] - y * p[0]);
  return [p[0] + w * tx + y * tz - z * ty, p[1] + w * ty + z * tx - x * tz, p[2] + w * tz + x * ty - y * tx]; };
const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[p]![c]!)) p = r;
    [A[c], A[p]] = [A[p]!, A[c]!]; [b[c], b[p]] = [b[p]!, b[c]!];
    for (let r = c + 1; r < n; r++) { const k = A[r]![c]! / A[c]![c]!; for (let j = c; j < n; j++) A[r]![j]! -= k * A[c]![j]!; b[r]! -= k * b[c]!; } }
  const x = Array.from({length: n}, () => 0); for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let j = r + 1; j < n; j++) s! -= A[r]![j]! * x[j]!; x[r] = s! / A[r]![r]!; }
  return x;
}
function bendSpine(joints: Vec3[], shoulders: Vec3[], want: Vec3[], stiff: readonly (readonly number[])[]): Q4[] {
  const n = joints.length, steps = joints.slice(1).map((j, k) => sub3(j, joints[k]!)), ends = shoulders.map(s => sub3(s, joints[n - 1]!));
  const miss = (x: number[]) => { let R: Q4 = [0, 0, 0, 1], P = joints[0];
    for (let k = 0; k < n; k++) { R = qmul(qexp(x[3 * k]!, x[3 * k + 1]!, x[3 * k + 2]!), R); if (k < n - 1) P = add3(P!, qrot(R, steps[k]!)); }
    return ends.flatMap((e, s) => sub3(add3(P!, qrot(R, e)), want[s]!)); };
  const m = 3 * n, x = Array.from({length: m}, () => 0), w = stiff.flatMap(s => [...s]), MISS = 1e6, H = 1e-6;
  const cost = (y: number[], r: number[]) => MISS * r.reduce((s, q) => s + q * q, 0) + y.reduce((s, q, i) => s + w[i]! * q * q, 0);
  for (let step = 0; step < 40; step++) {
    const r = miss(x), J = Array.from({length: m}, (_, c) => { const y = x.slice(); y[c]! += H; return miss(y).map((q, i) => (q - r[i]!) / H); });
    const A = J.map((a, i) => J.map((b, j) => MISS * a.reduce((s, q, k) => s + q * b[k]!, 0) + (i === j ? w[i]! : 0))), g = J.map((a, i) => -(MISS * a.reduce((s, q, k) => s + q * r[k]!, 0) + w[i]! * x[i]!));
    const d = solve(A, g), now = cost(x, r); let part = 1, y = x;
    for (; part > 1e-4; part /= 2) { y = x.map((q, i) => q + part * d[i]!); if (cost(y, miss(y)) < now) break; }
    if (part <= 1e-4) break;
    for (let i = 0; i < m; i++) x[i] = y[i]!;
    if (Math.hypot(...d) * part < 1e-9) break;
  }
  return Array.from({length: n}, (_, k) => qexp(x[3 * k]!, x[3 * k + 1]!, x[3 * k + 2]!));
}
function bendTrunk(joints: Vec3[], roots: Vec3[], shoulders: Vec3[], want: Vec3[], standing: boolean): {spine: Q4[]; collars: Q4[]; glide: number[]} {
  const n = joints.length, steps = joints.slice(1).map((j, k) => sub3(j, joints[k]!)), offs = shoulders.map((s, i) => sub3(s, roots[i]!));
  const pitch = steps.map((_, k) => standing && n > 2 ? 1 + STANDING.taper * (1 - 2 * k / (n - 2)) : 1);
  const boneQ = (x: number[], k: number) => k ? qexp(x[3]! * pitch[k - 1]!, x[4]!, x[5]!) : qexp(x[0]!, x[1]!, x[2]!);
  const chain = (x: number[]) => { let R = boneQ(x, 0), P = joints[0]; for (let k = 1; k < n; k++) { P = add3(P!, qrot(R, steps[k - 1]!)); R = qmul(boneQ(x, k), R); } return {R, P}; };
  const collarQ = (x: number[], R: Q4, i: number): Q4 => { const d = qrot(R, offs[i]!), l = Math.hypot(...d); if (l < 1e-9) return [0, 0, 0, 1];
    const u: Vec3 = [d[0] / l, d[1] / l, d[2] / l], up: Vec3 = [-u[1] * u[0], 1 - u[1] * u[1], -u[1] * u[2]], lu = Math.hypot(...up), e1: Vec3 = [up[0] / lu, up[1] / lu, up[2] / lu];
    const forward = standing ? STANDING.protraction * Math.max(0, x[0]! + (n - 1) * x[3]!) : 0;
    const a = x[6 + 3 * i]! + (i ? -forward : forward), b = x[7 + 3 * i];
    const e2: Vec3 = [u[1] * e1[2] - u[2] * e1[1], u[2] * e1[0] - u[0] * e1[2], u[0] * e1[1] - u[1] * e1[0]];
    return qexp(a * e1[0] + b! * e2[0], a * e1[1] + b! * e2[1], a * e1[2] + b! * e2[2]); };
  let goal = want;
  const miss = (x: number[]) => { const {R, P} = chain(x);
    return shoulders.flatMap((_, i) => sub3(add3(add3(P!, qrot(R, sub3(roots[i]!, joints[n - 1]!))), qrot(qmul(collarQ(x, R, i), R), offs[i]!.map(q => q * (1 + x[8 + 3 * i]!)) as Vec3)), goal[i]!)); };
  const m = 12, x = Array.from({length: m}, () => 0), w = [...TRUNK.hip, ...TRUNK.spine.map(q => q * Math.max(1, n - 1)), ...TRUNK.collar, ...TRUNK.collar], MISS = 1e6, H = 1e-6;
  if (standing) w[0] = STANDING.hipPitch;
  const cost = (y: number[], r: number[]) => MISS * r.reduce((s, q) => s + q * q, 0) + y.reduce((s, q, i) => s + w[i]! * q * q, 0);
  for (let part = 1; part <= TRUNK.steps; part++) { goal = want.map((g, i) => add3(shoulders[i]!, sub3(g, shoulders[i]!).map(q => q * part / TRUNK.steps) as Vec3));
    for (let step = 0; step < 60; step++) {
      const r = miss(x), J = Array.from({length: m}, (_, c) => { const y = x.slice(); y[c]! += H; return miss(y).map((q, i) => (q - r[i]!) / H); });
      const A = J.map((a, i) => J.map((b, j) => MISS * a.reduce((s, q, k) => s + q * b[k]!, 0) + (i === j ? w[i]! : 0))), g = J.map((a, i) => -(MISS * a.reduce((s, q, k) => s + q * r[k]!, 0) + w[i]! * x[i]!));
      const d = solve(A, g), now = cost(x, r); let share = 1, y = x;
      for (; share > 1e-4; share /= 2) { y = x.map((q, i) => q + share * d[i]!); if (cost(y, miss(y)) < now) break; }
      if (share <= 1e-4) break;
      for (let i = 0; i < m; i++) x[i] = y[i]!;
      if (Math.hypot(...d) * share < 1e-9) break;
    } }
  const {R} = chain(x);
  return {spine: Array.from({length: n}, (_, k) => boneQ(x, k)), collars: [0, 1].map(i => collarQ(x, R, i)), glide: [x[8]!, x[11]!]};
}

export async function loadFigure(url: string | ArrayBuffer, {person = false, twistBones = true, arm = GRUND.upperArm + GRUND.forearm, doll = 'grund', upright = EVEN_TRUNK.has(doll), provLangdCm, provUtanHoftsankning = true}: {provLangdCm?: Storleksprov; provUtanHoftsankning?:boolean; person?: boolean; twistBones?: boolean; arm?: number; doll?: string; upright?: boolean} = {}): Promise<Figure> {
  const lokalt = new LoadingManager().setURLModifier(src => {
    if (!src.startsWith('blob:') && !src.startsWith('data:')) throw Error('Modellen kräver externa filer.');
    return src;
  });
  let bildfel = false;
  lokalt.onError = src => {
    bildfel = true;
    if (src.startsWith('blob:')) URL.revokeObjectURL(src);
  };
  const lasare = new GLTFLoader(lokalt);
  if (person && 'document' in globalThis) lasare.register(parser => {
    parser.textureLoader = new TextureLoader(lokalt);
    return {name:'GamesPersontextur'};
  });
  const gltf = typeof url === 'string' ? await new GLTFLoader().loadAsync(url) : await lasare.parseAsync(url, '');
  if (bildfel) throw Error('En inbäddad textur kunde inte läsas. Ladda om modellen före export.');
  const root = new Group(); root.add(gltf.scene); root.updateMatrixWorld(true);
  const bone = (name: string) => { const b = gltf.scene.getObjectByName(name); if (!b) throw Error(`The model has no bone ${name}.`); return b; };
  const ytor:SkinnedMesh[]=[];
  let skinned: SkinnedMesh | null = null, triangles = 0;
  gltf.scene.traverse(o => { const m = o as SkinnedMesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; triangles += (m.geometry.index?.count ?? m.geometry.attributes.position!.count) / 3; if(m.isSkinnedMesh) ytor.push(m); if (m.isSkinnedMesh && (!skinned || m.geometry.attributes.position!.count > skinned.geometry.attributes.position!.count)) skinned = m; } });
  if (!skinned) throw Error('The model has no skinned mesh.'); const mesh = skinned as SkinnedMesh;
  const shaped: Mesh[] = [];
  let eyes: Bone[] = [];
  gltf.scene.traverse(o => {
    const m = o as SkinnedMesh;
    if (m.isMesh && m.morphTargetDictionary && m.morphTargetInfluences?.length) shaped.push(m);
    if (!eyes.length && m.isSkinnedMesh) eyes = ogonpar(m.skeleton.bones);
  });
  const at = (o: Object3D) => o.getWorldPosition(new Vector3()), worldQ0 = (o: Object3D) => o.getWorldQuaternion(new Quaternion());
  const arms = SIDES.map(s => ({upper: bone(`${s}Arm`), fore: bone(`${s}ForeArm`), hand: bone(`${s}Hand`), thigh: bone(`${s}UpLeg`), shin: bone(`${s}Leg`), foot: bone(`${s}Foot`)}));
  const twists = SIDES.map(s => { const b = [1, 2].map(n => gltf.scene.getObjectByName(`${s}ForeArmTwist${n}`)); return twistBones && b.every(Boolean) ? b as Object3D[] : null; });
  const bands = (gltf.parser.json as {skins?: {extras?: {avatarElbows?: {bands?: Record<string, Armbagsband>}}}[]}).skins?.find(s => s.extras?.avatarElbows)?.extras?.avatarElbows?.bands;
  const armbagar = arms.map((a, i) => {
    const band = bands?.[SIDES[i]!];
    return band ? {band: {...band, pivot: a.fore.position.toArray()}, bones: band.helpers.map(bone), vrid: null as number | null} : null;
  });
  const above = (o: Object3D, b: Object3D) => { for (let x: Object3D | null = o; x; x = x.parent) if (x === b) return true; return false; };
  const spine = SPINE.flatMap((names, k) => { const b = names.map(n => gltf.scene.getObjectByName(n)).find(Boolean); return b && arms.every(a => above(a.upper, b)) ? [{bone: b, stiff: SPINE_BEFORE[k]}] : []; }), even = EVEN_TRUNK.has(doll);
  if (!spine.length || spine[0]!.bone.name !== 'Hips') throw Error('The model has no Hips bone above both shoulders.');
  const collars = !even ? null : (() => { const c = arms.map(a => a.upper.parent); return c.every(x => x && (x as Bone).isBone && x.parent === spine[spine.length - 1]!.bone) ? c as Object3D[] : null; })();
  const referensspets = [GRUND.hand!.right,GRUND.hand!.left].map(p=>
    FINGERS.map(([,j])=>v(p[j+3]!).distanceTo(v(p[j+2]!))));
  const fingers = SIDES.map(s => { const all = FINGERS.map(([name, start]) => ({start, bones: handstandard.styrleder.map(n => gltf.scene.getObjectByName(`${s}Hand${name}${n}`))}));
    return all.every(f => f.bones.every(Boolean)) ? all.map(f => ({start: f.start, bones: f.bones as Object3D[]})) : null; });
  const lengths = arms.map(a => [at(a.upper).distanceTo(at(a.fore)), at(a.fore).distanceTo(at(a.hand))]);
  const modelArm = lengths[1]![0]! + lengths[1]![1]!, angiven = gltf.parser.json.asset?.extras?.casinoLangdCm;
  const position = mesh.geometry.attributes.position, index = mesh.geometry.attributes.skinIndex, weight = mesh.geometry.attributes.skinWeight, about: Record<string, unknown> = {};
  const rigg = gltf.parser.json.asset?.extras?.casinoRig;
  const kalibrerat = rigg?.faceCalibration?.appliedToMorphDeltas;
  if (person && rigg?.version === 1 && rigg.faceCalibration?.version === 1 && kalibrerat) {
    about.kalibreradeFormer = Object.keys(kalibrerat).filter(k => Number.isFinite(kalibrerat[k]?.applied) && kalibrerat[k].applied > 0);
  }
  let scale = person ? 1 : arm / modelArm, headroom = 0, scenCm:number|undefined;
  if (!person && upright) {
    const hjassa = (d: typeof GRUND) => {
      const f = dollFrame(d);
      return f.head[1] + f.headRadius - f.shoulders[0][1];
    };
    headroom = Math.max(0, hjassa(dollNamed(doll)) - hjassa(GRUND) - 0.005) / 2;
    about.headroom = headroom;
  }
  if (person) {
    const point = new Vector3();
    let top = -Infinity, bottom = Infinity;
    for (const yta of ytor) {
      yta.skeleton.update();
      for (let i=0;i<yta.geometry.attributes.position!.count;i++) {
        yta.getVertexPosition(i,point).applyMatrix4(yta.matrixWorld);
        top=Math.max(top,point.y); bottom=Math.min(bottom,point.y);
      }
    }
    const filCm = (top-bottom)*100;
    const aldreExport = !!bands?.Left && !!bands?.Right && upright;
    const cm = dealerhojd(filCm,angiven,aldreExport,provLangdCm);
    if (!(top > bottom) || (cm != null && (!Number.isFinite(cm) || cm <= 0 || cm > 300))) throw Error('Ogiltig kroppslängd i 3D-modellen.');
    about.filLangdCm = filCm;
    about.autoCm = dealerhojd(filCm,angiven,aldreExport) ?? filCm;
    about.skattad = angiven == null && about.autoCm !== filCm;
    about.langdAngiven = angiven != null;
    if (cm != null) {
      scale = cm / 100 / (top - bottom);
      scenCm = cm;
      const ref = dollFrame(GRUND);
      const aboveShoulders = (top - (at(arms[0]!.upper).y + at(arms[1]!.upper).y) / 2) * scale;
      headroom = Math.max(0, aboveShoulders - (ref.head[1] + ref.headRadius - ref.shoulders[0][1]));
      about.headroom = headroom;
    }
    if (aldreExport) {
      about.handmatt = arms.every((a,i)=>!!handensMatt(mesh,SIDES[i]!,a.hand));
    }
  }
  const gamesHand=person && !!gltf.parser.json.asset?.extras?.gamesGrundperson;
  const mattSpets=!!gltf.parser.json.asset?.extras?.gamesDockaHud;
  const toppar: number[] = [];
  const tipOf = (b2: Object3D, b3: Object3D): Vector3 | null => { const which = mesh.skeleton.bones.indexOf(b3 as Bone), idx = mesh.geometry.attributes.skinIndex, wt = mesh.geometry.attributes.skinWeight, moln: Vec3[] = [], index:number[] = [], q = new Vector3();
    for (let i = 0; i < idx!.count; i++) for (let k = 0; k < 4; k++) if (idx!.getComponent(i, k) === which && wt!.getComponent(i, k) >= 0.5) { mesh.getVertexPosition(i, q).applyMatrix4(mesh.matrixWorld); moln.push([q.x, q.y, q.z]); index.push(i); }
    const p = (o: Object3D): Vec3 => { const w = at(o); return [w.x, w.y, w.z]; }, tip = fingertopp(p(b2), p(b3), moln);
    let bast=Infinity, vertex=-1;
    if(tip) for(const [i,p] of moln.entries()){
      const avstand=v(p).distanceToSquared(v(tip.punkt));
      if(avstand<bast){ bast=avstand; vertex=index[i]!; }
    }
    toppar.push(vertex);
    return tip ? v(tip.punkt) : null; };
  const fingerLengths = fingers.map(side => side?.map(() => [] as number[]));
  const fingerWays = fingers.map((side, i) => side && side.map((f, j) => f.bones.map((b, n) => { const tip = n === 2 ? tipOf(f.bones[1]!, f.bones[2]!) : null;
    const markor=n===2&&gamesHand?b.children.find(c=>c.name===b.name.slice(0,-1)+handstandard.spets):null;
    const slut=markor && (mattSpets || !tip) ? at(markor) : tip;
    const line = slut ? slut.sub(at(b)) : at(f.bones[Math.min(n, 1) + 1]!).sub(at(f.bones[Math.min(n, 1)]!));
    fingerLengths[i]![j]!.push(line.length());
    return line.normalize().applyQuaternion(b.getWorldQuaternion(new Quaternion()).invert()); })));
  const neck = gltf.scene.getObjectByName('neck') ?? bone('Neck'), head = bone('Head');
  const halsprofil = () => {
    const d = at(head).sub(at(neck));
    return d.y > 1e-6 ? Math.atan2(d.z,d.y) : 0;
  };
  const nackvila = halsprofil();
  const headRest = worldQ0(head), headForward = new Vector3(0, 0, 1).applyQuaternion(headRest.clone().invert()), eyeForward = eyes.map(e => new Vector3(0, 0, 1).applyQuaternion(worldQ0(e).invert()));
  const posed = [...spine.map(s => s.bone), ...(collars ?? []), ...arms.flatMap(a => [a.upper, a.fore, a.hand, a.thigh, a.shin, a.foot]), ...twists.flatMap(t => t ?? []), neck, head, ...eyes, ...fingers.flatMap(side => side ? side.flatMap(f => f.bones) : [])], bind = new Map(posed.map(b => [b, b.quaternion.clone()]));
  const fit = person || doll !== GRUND.name;
  const handAxes = arms.map((a, side) => {
    const own = fingers[side];
    if (own) { const [, index, middle, , little] = own, from = at(a.hand), forward = at(middle!.bones[0]!).sub(from).normalize(), local = a.hand.getWorldQuaternion(new Quaternion()).invert();
      const palm = new Vector3().crossVectors(at(index!.bones[0]!).sub(from), at(little!.bones[0]!).sub(from)).multiplyScalar(side ? -1 : 1); palm.sub(forward.clone().multiplyScalar(palm.dot(forward))).normalize();
      about[`${SIDES[side]}Hand`] = {fingers: true, forward: round(forward), palm: round(palm)};
      return {forward: forward.clone().applyQuaternion(local), palm: palm.applyQuaternion(local), long: from.distanceTo(at(middle!.bones[0]!)) + at(middle!.bones[0]!).distanceTo(at(middle!.bones[2]!)) * 1.5}; }
    const which = mesh.skeleton.bones.indexOf(a.hand as Bone), cloud: Vector3[] = [];
    for (let i = 0; i < position!.count; i++) for (let k = 0; k < 4; k++) if (index!.getComponent(i, k) === which && weight!.getComponent(i, k) > 0.6) cloud.push(mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld));
    const wrist = at(a.hand), along = at(a.hand).sub(at(a.fore)).normalize(), toLocal = a.hand.getWorldQuaternion(new Quaternion()).invert();
    if (cloud.length < 50) { about[`${SIDES[side]}Hand`] = `only ${cloud.length} vertices hang on the hand bone; its directions are guessed`; return {forward: along.clone().applyQuaternion(toLocal), palm: new Vector3(wrist.x > 0 ? -0.7 : 0.7, -0.7, 0).applyQuaternion(toLocal), long: 0.17}; }
    const whole = axes(cloud), forward = whole.axes[0]!.clone(); if (forward.dot(along) < 0) forward.negate();
    const reach = cloud.map(p => p.clone().sub(wrist).dot(forward)), far = Math.max(...reach), flat = axes(cloud.filter((_, i) => reach[i]! < far * 0.55));
    const palm = flat.axes[2]!.clone(); palm.sub(forward.clone().multiplyScalar(palm.dot(forward))).normalize();
    const across = new Vector3().crossVectors(palm, forward).normalize(), widths = cloud.map(p => p.clone().sub(whole.centre).dot(across)), mean = widths.reduce((s, n) => s + n, 0) / widths.length, skew = widths.reduce((s, n) => s + (n - mean) ** 3, 0) / widths.length;
    const thumb = across.clone().multiplyScalar(Math.sign(skew) || 1); palm.copy(side ? new Vector3().crossVectors(forward, thumb) : new Vector3().crossVectors(thumb, forward)).normalize();
    about[`${SIDES[side]}Hand`] = {vertices: cloud.length, long: Math.round(far * 1000) / 1000, forward: round(forward), thumb: round(thumb), palm: round(palm)};
    return {forward: forward.applyQuaternion(toLocal), palm: palm.applyQuaternion(toLocal), long: far}; });
  const hinges = arms.map((a,i) => {
    const upper=at(a.fore).sub(at(a.upper)), fore=at(a.hand).sub(at(a.fore));
    const n=bojaxel(upper,fore,person && !!armbagar[i] && !!twists[i]);
    return n.applyQuaternion(a.upper.getWorldQuaternion(new Quaternion()).invert());
  });
  const vilovrid = arms.map((a,i)=>{
    const axel=at(a.hand).sub(at(a.fore)).normalize();
    const handflata=handAxes[i]!.palm.clone().applyQuaternion(a.hand.getWorldQuaternion(new Quaternion())).projectOnPlane(axel).normalize();
    const inat=new Vector3(i?-1:1,0,0).projectOnPlane(axel).normalize();
    return Math.atan2(handflata.clone().cross(inat).dot(axel),handflata.dot(inat));
  });
  const last = {sargRad: [0,0], wristTargets: [] as Vec3[], roll: [0, 0], elbow: [0, 0], wrist: [0, 0], wristAsked: [0, 0], twist: [0, 0], wristTwist: [0, 0], gazeShort: 0, headDir: [0, 0, 1], eyeDir: [0, 0, 1]}, degrees = (n: number) => Math.round(n * 1800 / Math.PI) / 10;
  const lastRoll = [0, 0];
  const armAt = arms.map(a => a.upper.position.clone());
  root.scale.setScalar(scale); root.updateMatrixWorld(true); about.arm = lengths.map(l => l.map(n => Math.round(n * scale * 1000) / 1000)); about.shouldersApart = Math.round(at(arms[0]!.upper).distanceTo(at(arms[1]!.upper)) * 1000) / 1000; about.forearmTwistBones = twists.map(t => !!t); about.faceShapes = [...new Set(shaped.flatMap(m => Object.keys(m.morphTargetDictionary!)))];
  const width = at(arms[0]!.upper).distanceTo(at(arms[1]!.upper));
  const knuckles = fingers.map((side, i) => side?.map(f => at(f.bones[0]!).sub(at(arms[i]!.hand)).applyQuaternion(arms[i]!.hand.getWorldQuaternion(new Quaternion()).invert())));
  function restingOnFelt(card: HeldCard, points: Vec3[]) {
    return !card.stack && card.c[1]! < 0.003 && points[0]![1] < 0.024 &&
      fingertoppar.every(tip => Math.abs(points[tip]![1] - 0.0095) < 0.002);
  }
  function kortFor(p:FigurePose,i:number): HeldCard | null | undefined {
    const kort=p.card, hand=p.hands[i]?.points;
    if (SIDES[i]!==skogrepp.sida || !fit || p.seated || !kort || !hand) return kort;
    return vansterkort(kort,hand);
  }
  function grip(p: FigurePose, i: number): Vector3 {
    const wrist = v(p.arms[i]!.wrist), pts = p.hands[i]?.points, card = kortFor(p,i), side = fingers[i];
    if (!fit || p.seated || !card || !side || pts?.length !== handpunkter || !card.c || !card.l || !card.n || restingOnFelt(card, pts)) return wrist;
    const c = v(card.c as Vec3), l = v(card.l as Vec3).normalize(), n = v(card.n as Vec3).normalize(), across = n.clone().cross(l);
    const fwd = v(pts[9]!).sub(v(pts[0]!)).normalize();
    const palm = flatten(v(pts[5]!).sub(v(pts[0]!)).cross(v(pts[17]!).sub(v(pts[0]!))).multiplyScalar(i ? -1 : 1), fwd);
    const basis = (x: Vector3, y: Vector3) => new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)));
    const turn = basis(fwd, palm).multiply(basis(handAxes[i]!.forward, handAxes[i]!.palm).invert());
    const correction = new Vector3();
    const kantstod=p.hands[i]?.kantstod;
    let sum = 0;
    side.forEach(({start}, j) => {
      const tip = v(pts[start + 3]!), rel = tip.clone().sub(c);
      const distance = Math.hypot(rel.dot(n), Math.max(0, Math.abs(rel.dot(l)) - CARD.height / 2), Math.max(0, Math.abs(rel.dot(across)) - CARD.width / 2));
      const weight = kantstod===undefined ? 1 - MathUtils.smoothstep(distance, 0.008, 0.035)
        : j===1 ? kantstod : 0;
      if (!weight) return;
      const offset = knuckles[i]![j]!.clone().applyQuaternion(turn);
      fingerLengths[i]![j]!.forEach((len, k) => offset.addScaledVector(v(pts[start + k + 1]!).sub(v(pts[start + k]!)).normalize(), len * scale));
      if(kantstod!==undefined)correction.x+=weight*.003;
      correction.addScaledVector(tip.sub(wrist).sub(offset), weight); sum += weight;
    });
    wrist.addScaledVector(correction, 1 / Math.max(1, sum));
    if(gamesHand&&i===1&&kantstod===undefined&&!card.stack){
      const tumrot=knuckles[i]![0]!.clone().applyQuaternion(turn);
      const tumlangd=scale*fingerLengths[i]![0]!.reduce((a,b)=>a+b,0);
      stodForTumme(wrist,v(pts[4]!),tumrot,tumlangd,card);
    }
    return wrist;
  }
  about.eyes = eyes.length ? 'bones' : EYE_SHAPES.every(n => (about.faceShapes as string[]).includes(n)) ? 'shapes' : 'none';
  mesh.skeleton.update();
  const formogon = about.eyes === 'shapes' && gltf.parser.json.asset?.extras?.munBlick?.drivning?.ogon;
  const blick = about.eyes === 'shapes' ? blickcentrum(mesh, head) : null;
  if (blick) about.eyeOrigin = 'estimated from eyeLook';
  const legs = arms.map((a, i) => {
    const footBones = new Set(mesh.skeleton.bones.flatMap((b, n) => above(b, a.foot) ? [n] : []));
    let bottom = Infinity, front = -Infinity;
    const vertex = new Vector3();
    for (let n = 0; n < position!.count; n++) {
      let main = 0;
      for (let k = 1; k < 4; k++) if (weight!.getComponent(n, k) > weight!.getComponent(n, main)) main = k;
      if (!footBones.has(index!.getComponent(n, main))) continue;
      mesh.getVertexPosition(n, vertex).applyMatrix4(mesh.matrixWorld); bottom = Math.min(bottom, vertex.y); front = Math.max(front, vertex.z);
    }
    if (!Number.isFinite(bottom)) throw Error(`The model has no skin on its ${SIDES[i]} foot.`);
    const thighBone = mesh.skeleton.bones.indexOf(a.thigh as Bone), top = at(a.thigh), knee = at(a.shin); let under = 0;
    for (let n = 0; n < position!.count; n++) {
      let main = 0;
      for (let k = 1; k < 4; k++) if (weight!.getComponent(n, k) > weight!.getComponent(n, main)) main = k;
      if (index!.getComponent(n, main) !== thighBone) continue;
      mesh.getVertexPosition(n, vertex).applyMatrix4(mesh.matrixWorld); const along = (top.y - vertex.y) / (top.y - knee.y);
      if (along >= 0.25 && along <= 0.6) under = Math.max(under, top.z + (knee.z - top.z) * along - vertex.z);
    }
    return {
      under, hipOffset: at(a.thigh).sub(at(spine[0]!.bone)), thigh: at(a.thigh).distanceTo(at(a.shin)), shin: at(a.shin).distanceTo(at(a.foot)),
      sole: at(a.foot).y - bottom, footRotation: worldQ0(a.foot), toe: (front - at(a.foot).z) * 0.85,
    };
  });
  const middle = (a: Vector3, b: Vector3) => a.clone().add(b).multiplyScalar(0.5), own = middle(at(arms[0]!.upper), at(arms[1]!.upper)).sub(at(spine[0]!.bone)), trunk = own.length(), leansBack = Math.max(0, -own.z), camera = new Vector3(0, LIVE_CAMERA.height, 0);
  let knasankning=0;
  if(scenCm!=null && !provUtanHoftsankning) {
    const golv=fotplan('staende-dealer',fotstod(scenCm));
    const bas=grundhoft('staende-dealer',new Vector3(),legs,modelArm*scale,golv);
    const rygg=spine.find(s=>s.bone.name==='Spine');
    const midja=bas.y+(rygg?at(rygg.bone).y-at(spine[0]!.bone).y:trunk*.34);
    const rakare=MathUtils.clamp(midjeniva-midja-.018,0,.002);
    knasankning=MathUtils.clamp(Math.max(midja-midjeniva,(scenCm-BORDSKALIBRERING_CM)/100-rakare),-rakare,.22);
  }
  about.hoftsankningCm=knasankning*100;
  const stance = (mid: Vector3, hip: Vector3, share: number) => {
    const long = mid.distanceTo(hip), seat = long > 1e-6 ? mid.clone().addScaledVector(hip.clone().sub(mid), trunk / long) : hip.clone(), step = mid.clone().sub(camera).multiplyScalar(UPRIGHT.back * share / (camera.z - mid.z));
    if (share > 0) { seat.z += Math.min(leansBack, UPRIGHT.hip) * share; seat.y = mid.y + step.y - Math.sqrt(Math.max(0, trunk ** 2 - (mid.x + step.x - seat.x) ** 2 - (mid.z + step.z - seat.z) ** 2)); }
    seat.y -= headroom;
    step.y -= headroom;
    return {seat, step};
  };
  const rest = upright ? dollFrame(dollNamed(doll)) : null, stands = rest ? stance(middle(v(rest.shoulders[0]), v(rest.shoulders[1])), v(rest.hip), 1).seat.sub(v(rest.hip)) : new Vector3();
  const lastTwist: (number | null)[] = [null, null];

  const worldQ = new Quaternion(), parentQ = new Quaternion(), turn = new Quaternion();
  const turned = (b: Object3D, q: Quaternion) => { b.getWorldQuaternion(worldQ).premultiply(q); b.parent!.getWorldQuaternion(parentQ); b.quaternion.copy(parentQ.invert().multiply(worldQ)); b.updateMatrixWorld(true); };
  const swing = (b: Object3D, from: Vector3, to: Vector3) => turned(b, turn.setFromUnitVectors(from.clone().normalize(), to.clone().normalize()));
  const pads = new Map<Object3D, number[][]>();
  const fingeryta = new Map<Object3D, number[]>();
  if (fit) {
    for (const hand of fingers) hand?.slice(0, 3).forEach(f => pads.set(f.bones[2]!, []));
    const joint = Array.from({length: index!.count}, (_, i) => {
      let best = 0;
      for (let k = 1; k < 4; k++) if (weight!.getComponent(i, k) > weight!.getComponent(i, best)) best = k;
      return mesh.skeleton.bones[index!.getComponent(i, best)];
    });
    const falanger=new Map<Object3D,number[]>();
    for (const f of [...(fingers[1]?.slice(1) ?? []),...(fingers[0] ?? [])]) {
      const hud:number[]=[];
      for(const b of f.bones.slice(1))falanger.set(b,hud);
      fingeryta.set(f.bones[0]!,hud);
    }
    joint.forEach((b,i)=>falanger.get(b!)?.push(i));
    const ix = mesh.geometry.index;
    for (let i = 0; i < (ix?.count ?? index!.count); i += 3) {
      const tri = [i, i + 1, i + 2].map(j => ix ? ix.getX(j) : j);
      for (const id of tri) {
        const pad = pads.get(joint[id]!);
        if (pad) { pad.push(tri); break; }
      }
    }
  }
  function clip(poly: Vector3[], axis: 'x' | 'z', sign: number, bound: number) {
    const out: Vector3[] = [];
    for (let i = 0; i < poly.length; i++) {
      const from = poly[(i + poly.length - 1) % poly.length], to = poly[i];
      const b = bound - sign * from![axis], e = bound - sign * to![axis];
      if ((b >= 0) !== (e >= 0)) out.push(from!.clone().lerp(to!, b / (b - e)));
      if (e >= 0) out.push(to!);
    }
    return out;
  }
  function contact(card: HeldCard, side: number, points: Vector3[], stod:number,kantstod?:number) {
    const n = v(card.n as Vec3).normalize(), l = v(card.l as Vec3).normalize(), a = n.clone().cross(l), c = v(card.c as Vec3);
    const stack = card.stack ?? 0;
    const oppning = side===1 && !stack && card.oppningsgrepp!==undefined;
    if(oppning){
      const djup=(CARD.width*Math.abs(a.y)+CARD.thickness*Math.abs(n.y)+CARD.height*Math.abs(l.y))/2;
      c.y=Math.max(djup+.00005,c.y+CARD.thickness/2);
    }
    for (const [j, {bones, start}] of fingers[side]!.entries()) {
      const plant = n.y > 0.99 || (egenHand && n.y < -0.99);
      if(kantstod!==undefined&&j!==1)continue;
      const slide = j === (kantstod===undefined?2:1) && !stack && about.handmatt && plant && c.y >= 0 && c.y < 0.003 && points[start+3]!.y > c.y;
      const vidSko=stod>0 && (j===1||j===2);
      const vandgrepp=oppning && (j===0||j===2);
      const fas=j===0?card.tumgrepp:card.langgrepp;
      const grepp=vandgrepp?MathUtils.clamp(fas??card.oppningsgrepp!,0,1):0;
      if (stack ? side || j > 1 : j !== 0 && !slide && !vidSko && !vandgrepp) continue;
      const src = points[start + 3]!.clone().sub(c), x = src.dot(a), z = src.dot(l), y = src.dot(n);
      const sign = vandgrepp && grepp>0 ? (j===0?1:-1) : y < 0 ? -1 : 1;
      const height = stack ? (j ? 0 : stack * CARD.thickness) : sign * CARD.thickness / 2;
      const distance = Math.hypot(y - height, Math.max(0, Math.abs(x) - CARD.width / 2), Math.max(0, Math.abs(z) - CARD.height / 2));
      const sakraTumme = m1 && card.mjukOppning && vandgrepp && j===0 &&
        card.langgrepp===1 && grepp<1 && y>.003;
      const weight = sakraTumme ? 1 : vandgrepp ? grepp : vidSko ? stod*(1-MathUtils.smoothstep(distance,.035,.060))
        : (1 - MathUtils.smoothstep(distance, 0.010, 0.016)) * (stack ? card.pinch ?? 0 : kantstod??1);
      const skin = pads.get(bones[2]!);
      if (!skin?.length || weight <= 0) continue;
      const joint = at(bones[0]!), q = new Vector3(), nearest = new Vector3();
      const kortande=naturlig && side===1 && j===0 && card.tumfas!==undefined;
      const rx = CARD.width / 2 - (stack || slide || vandgrepp ? 0 : 0.003);
      const rz = CARD.height / 2 - (slide || vandgrepp || kortande ? 0 : 0.003);
      let axis: Vector3 | undefined, angle = 0, speed = 0;
      let inside: {angle: number; gap: number} | undefined, outside: typeof inside;
      for (let pass = 0; pass < (stack ? 3 : 8); pass++) {
        const vertices = new Map<number, Vector3>();
        const local = (id: number) => {
          let point = vertices.get(id);
          if (!point) {
            mesh.getVertexPosition(id, q).applyMatrix4(mesh.matrixWorld).sub(c);
            point = new Vector3(q.dot(a), q.dot(n), q.dot(l));
            vertices.set(id, point);
          }
          return point;
        };
        let gap = Infinity;
        for (const tri of skin) {
          let poly = tri.map(local);
          for (const edge of [-1, 1]) {
            poly = clip(poly, 'x', edge, rx);
            poly = clip(poly, 'z', edge, rz);
          }
          for (const pt of poly) {
            const yta=vandgrepp ? 0 : pappretsHojd(pt.x, pt.z, card.tumfas, card.b);
            const d = sign * (pt.y - yta - height);
            if (d < gap) { gap = d; nearest.copy(pt); }
          }
        }
        const radius = (pt: Vector3) => c.clone().addScaledVector(a, pt.x).addScaledVector(n, pt.y).addScaledVector(l, pt.z).sub(joint);
        if (sakraTumme && (!Number.isFinite(gap) || (gap>0 && !grepp))) break;
        if (!Number.isFinite(gap) && !stack && (!slide||vandgrepp) && !vidSko && pass < 2 && !axis) {
          let best = Infinity;
          const shift = new Vector3();
          for (const pt of vertices.values()) {
            const dx = MathUtils.clamp(pt.x, -rx + 0.002, rx - 0.002) - pt.x;
            const dz = MathUtils.clamp(pt.z, -rz + 0.002, rz - 0.002) - pt.z;
            const dist = Math.hypot(dx, dz, pt.y - height);
            if (dist < best) { best = dist; nearest.copy(pt); shift.copy(a).multiplyScalar(dx).addScaledVector(l, dz); }
          }
          const r = radius(nearest), to = r.clone().addScaledVector(shift, weight);
          const turn = new Quaternion().setFromUnitVectors(r.normalize(), to.normalize());
          turned(bones[0]!, new Quaternion().rotateTowards(turn, 0.1));
          continue;
        }
        if (!Number.isFinite(gap) || Math.abs(gap) < 0.00005) break;
        if (!axis || stack) {
          axis = radius(nearest).cross(n).multiplyScalar(sign);
          if(vidSko){
            const kedjor=fingers[side]!;
            const tvars=at(kedjor[1]!.bones[0]!).sub(at(kedjor[4]!.bones[0]!)).normalize();
            axis.projectOnVector(tvars);
          }
          speed = axis.length();
          if (speed < 1e-5) break;
          axis.normalize();
        }
        if (gap < 0) inside = {angle, gap}; else outside = {angle, gap};
        const goal = !stack && inside && outside
          ? inside.angle + (outside.angle - inside.angle) * (-inside.gap / (outside.gap - inside.gap))
          : angle - MathUtils.clamp(gap / Math.max(0.015, speed), -0.1, 0.1);
        const maxBoj = handprofilVersion>=3 ? MathUtils.degToRad(9) : 0.045;
        const limit = vidSko ? MathUtils.degToRad(skogrepp.knogbojGrader[j===2?"Middle":"Index"])*weight
          : slide && !vandgrepp ? maxBoj * weight * (1 - MathUtils.smoothstep(c.y, 0.001, 0.003)) : 0.3;
        const next = MathUtils.clamp(angle + (goal - angle) * weight, -limit, limit);
        if (next === angle) break;
        turned(bones[0]!, new Quaternion().setFromAxisAngle(axis, next - angle));
        angle = next;
      }
    }
  }
  function platsVidSkon(n:Vector3,stod:number){
    const vanster=fingers[1]!;
    for(const k of [2,1]){
      const led=vanster[k]!.bones, granne=vanster[k+1]!.bones[0];
      const vinkel=spretning(mesh,fingeryta.get(led[0]!)!,fingeryta.get(granne!)!,
        at(led[0]!),at(led[2]!),at(granne!),n,stod);
      if(vinkel)turned(led[0]!,new Quaternion().setFromAxisAngle(n,vinkel));
    }
  }
  const aimAt = (b: Object3D, tip: Object3D, target: Vector3) => swing(b, at(tip).sub(at(b)), target.clone().sub(at(b)));
  const flatten = (n: Vector3, axis: Vector3) => n.clone().sub(axis.clone().multiplyScalar(n.dot(axis))).normalize();
  const arr = (p: Vector3): Vec3 => [p.x, p.y, p.z];
  const forearmShare = (a: number, {full, most} = FOREARM) => { const m = Math.abs(a); return Math.sign(a) * (m <= full ? m : full + (most - full) * Math.tanh((m - full) / (most - full))); };
  function plantLeg(a: typeof arms[number], i: number, anchorHip: Vector3, vila?: number, golv = -LIVE.floor.feltOverFloor) {
    const leg = legs[i], restHip = anchorHip.clone().add(leg!.hipOffset), ankleY = golv + leg!.sole;
    const long = (bend: number) => Math.sqrt(leg!.thigh ** 2 + leg!.shin ** 2 + 2 * leg!.thigh * leg!.shin * Math.cos(bend * Math.PI / 180)), relaxed = long(vila ?? (i ? 24 : 20));
    const step = Math.sqrt(Math.max(0, relaxed ** 2 - (restHip.y - ankleY) ** 2));
    const outside = Math.min(0.065, step), ahead = Math.sqrt(Math.max(0, step ** 2 - outside ** 2));
    const footSide = i ? 1 : -1;
    const ankle = new Vector3(restHip.x + footSide * outside, ankleY, restHip.z - footSide * ahead);
    const thigh = at(a.thigh), towards = ankle.clone().sub(thigh), distance = Math.min(towards.length(), long(6));
    towards.normalize();
    const forward = flatten(new Vector3(0, 0, 1), towards);
    const along = (leg!.thigh ** 2 - leg!.shin ** 2 + distance ** 2) / (2 * distance);
    const knee = thigh.clone().addScaledVector(towards, along).addScaledVector(forward, Math.sqrt(Math.max(0, leg!.thigh ** 2 - along ** 2)));
    aimAt(a.thigh, a.shin, knee);
    aimAt(a.shin, a.foot, thigh.clone().addScaledVector(towards, distance));
    const lift = Math.max(0, at(a.foot).y - ankleY), heel = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.asin(Math.min(1, lift / leg!.toe)));
    a.foot.parent!.getWorldQuaternion(parentQ);
    a.foot.quaternion.copy(parentQ.invert().multiply(heel).multiply(leg!.footRotation)); a.foot.updateMatrixWorld(true);
  }
  function sitLeg(a: typeof arms[number], i: number) {
    const leg = legs[i], side = i ? 1 : -1, rad = Math.PI / 180, drop = SEATED.drop * rad, out = SEATED.out * rad, back = SEATED.back[i]! * rad;
    aimAt(a.thigh, a.shin, at(a.thigh).add(new Vector3(side * Math.sin(out) * Math.cos(drop), -Math.sin(drop), Math.cos(out) * Math.cos(drop)).multiplyScalar(leg!.thigh)));
    aimAt(a.shin, a.foot, at(a.shin).add(new Vector3(0, -Math.cos(back), -Math.sin(back)).multiplyScalar(leg!.shin)));
    a.foot.parent!.getWorldQuaternion(parentQ);
    a.foot.quaternion.copy(parentQ.invert().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), SEATED.toes * rad)).multiply(leg!.footRotation)); a.foot.updateMatrixWorld(true);
  }
  const fingerHud = () => {
    root.updateMatrixWorld(true);
    mesh.skeleton.update();
    if (toppar.length !== 10 || toppar.some(n => n < 0)) throw Error('Kan inte mäta alla tio fingertoppar på ' + doll);
    return toppar.map(i => arr(mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld)));
  };

  let tinning: {huvud:number[]; hand:number[]} | undefined;
  function hudVidTinningen() {
    const huvud:number[] = [], hand:number[] = [];
    const {skinIndex:si,skinWeight:sw} = mesh.geometry.attributes;
    const namn = mesh.skeleton.bones.map(b=>b.name);
    for(let i=0;i<si!.count;i++){
      let h=0,k=0;
      for(let j=0;j<4;j++) {
        const name=namn[si!.getComponent(i,j)], vikt=sw!.getComponent(i,j);
        if(name==='Head')h+=vikt;
        if(name?.startsWith('RightHand'))k+=vikt;
      }
      if(h>0.6)huvud.push(i);
      if(k>0.6)hand.push(i);
    }
    return {huvud,hand};
  }
  function franHuvudet() {
    tinning ??= hudVidTinningen();
    mesh.skeleton.update();
    const punkt=(i:number)=>mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld);
    const huvud=tinning.huvud.map(punkt).sort((a,b)=>a.x-b.x);
    let ut=0;
    for(const i of tinning.hand){
      const p=punkt(i);
      for(const h of huvud){
        if(p.x+0.004<=h.x+ut)break;
        const avstand=(p.y-h.y)**2+(p.z-h.z)**2;
        ut=Math.max(ut,p.x-h.x+0.004-avstand/0.04);
      }
    }
    return ut;
  }
  const handhud = SIDES.map(sida => {
    const ben = mesh.skeleton.bones.map(b => b.name.startsWith(sida+'Hand'));
    const hud: number[] = [];
    for (let i=0; i<position!.count; i++) {
      let w=0;
      for (let j=0; j<4; j++) if (ben[index!.getComponent(i,j)]) w+=weight!.getComponent(i,j);
      if (w>0.6) hud.push(i);
    }
    return hud;
  });
  const egenHand = person && !!gltf.parser.json.asset?.extras?.handprofil;
  const handprofilVersion = egenHand ? gltf.parser.json.asset.extras.handprofilVersion ?? 1 : 0;
  const kontakt = arms.map((arm,i)=>person
    ? bordskontakt(mesh,arm,fingers[i]!,handprofilVersion)
    : bordskontakt(mesh,arm,null,0,0));
  const djupVidKant = upright ? arms.map(arm=>relingsdjup(mesh,arm,person ? .0005 : 0)) : [];
  const handmat = handhud.map(h=>hudmatt(mesh,h));
  const handtyp=gltf.parser.json.asset?.extras?.handprofil;
  const m1=handtyp==="m1"&&handprofilVersion>=5;
  const naturlig=handtyp==="naturlig"||m1;
  const anatomidocka=gltf.parser.json.asset?.extras?.gamesProv===2;
  const geFingerplats=(naturlig&&handprofilVersion===4)||m1||anatomidocka;
  const gePlats=m1?fingerplats(mesh,turned):null;
  const hogerVila=gamesHand&&fingers[0]?vilohand(mesh,arms[0]!.hand,fingers[0],naturlig):null;
  function handledsvinkel(i:number) {
    const {hand,fore}=arms[i]!;
    return degrees(at(hand).sub(at(fore)).angleTo(handAxes[i]!.forward.clone().applyQuaternion(worldQ0(hand))));
  }
  function underFilten(i: number, hud=handhud[i], fack?: Provfack) {
    const q = new Vector3(), {centre,radius,edgeZ} = LIVE.felt;
    const mat=hud===handhud[i]?handmat[i]:null;
    mat?.uppdatera();
    let djup=0;
    for (const n of hud!) {
      if(mat)mat.punkt(n,q);
      else mesh.getVertexPosition(n,q).applyMatrix4(mesh.matrixWorld);
      if (q.y < -djup && q.z>=edgeZ && (q.x-centre[0])**2+(q.z-centre[2])**2<=radius**2)
        djup = fack ? Math.max(djup, fackgolv(fack,i,q.x,q.z)-q.y) : -q.y;
    }
    return djup;
  }
  const kontakthud = fingers.map(f=>[0,1].map(j=>[...new Set(f ? pads.get(f[j]!.bones[2]!)?.flat() : [])]));
  function greppVidFilt(kort: HeldCard, i:number, pts:Vector3[], stod:number,kantstod?:number) {
    const k=kantstod===undefined?0:1;
    const knoge=fingers[i]![k]!.bones[0], hud=kontakthud[i]![k];
    if (!hud!.length || kort.stack || kort.c[1]!>0.05) return contact(kort,i,pts,stod,kantstod);
    const fore=knoge!.quaternion.clone();
    contact(kort,i,pts,stod,kantstod);
    if (underFilten(i,hud)<=0.00001) return;
    const efter=knoge!.quaternion.clone();
    const stallFinger=(t:number)=>{
      knoge!.quaternion.slerpQuaternions(fore,efter,t);
      knoge!.updateMatrixWorld(true);
    };
    let lo=0, hi=1;
    for(let n=0;n<10;n++){
      const mitt=(lo+hi)/2;
      stallFinger(mitt);
      if(underFilten(i,hud)>0) hi=mitt; else lo=mitt;
    }
    stallFinger(lo);
  }
  function pose(p: FigurePose) {
    const vrid = p.armbagsvridRad;
    if (vrid && (vrid.length !== 2 || !Number.isFinite(vrid[0]) || !Number.isFinite(vrid[1])))
      throw Error("Armbågens vridtillägg kräver två ändliga vinklar i radianer.");
    grundpose(p);
    if (!vrid) return;
    for (const [i, rad] of vrid.entries()) if (rad) vridArmbage(p, i, rad);
  }

  function vridArmbage(p: FigurePose, i: number, rad: number) {
    const {upper, fore, hand} = arms[i]!;
    const axel = at(upper), w = at(hand), e = at(fore), dir = w.clone().sub(axel).normalize();
    const ut = e.clone().sub(axel).projectOnPlane(dir);
    if (!dir.lengthSq() || ut.lengthSq() < 1e-12) return;
    const punkter = p.hands[i]?.points;
    const fram = handAxes[i]!.forward.clone().applyQuaternion(worldQ0(hand));
    const sida = (a: Vector3) => punkter?.length === handpunkter
      ? handledensBojning(arr(a), arr(w), punkter, i ? -1 : 1).sida : 0;
    const min = Math.min(-HANDLED.tumsidan, sida(e)), max = Math.max(HANDLED.lillfingret, sida(e));
    const kon = Math.max(WRIST, w.clone().sub(e).angleTo(fram));
    const fri = (a: Vector3) => {
      const utat = sida(a);
      return utat >= min - 1e-9 && utat <= max + 1e-9 && w.clone().sub(a).angleTo(fram) <= kon + 1e-9;
    };
    const prova = (v: number) => fri(e.clone().sub(axel).applyAxisAngle(dir,v).add(axel));
    if (!prova(rad)) {
      let lo = 0, hi = rad;
      for (let j = 0; j < 12; j++) {
        const mitt = (lo + hi) / 2;
        if (prova(mitt)) lo = mitt; else hi = mitt;
      }
      rad = lo;
    }
    if (!rad) return;
    const start = upper.quaternion.clone(), lokal = hand.quaternion.clone(), mal = worldQ0(hand);
    turned(upper, new Quaternion().setFromAxisAngle(dir, rad));
    hand.quaternion.copy(worldQ0(hand.parent!).invert().multiply(mal));
    hand.updateMatrixWorld(true);
    const sarg = kontakt[i]!(0);
    if (sarg && (sarg * rad > 0 || Math.abs(sarg) >= Math.abs(rad) || !fri(at(fore)))) {
      upper.quaternion.copy(start);
      hand.quaternion.copy(lokal);
      upper.updateMatrixWorld(true);
      return;
    }
    last.sargRad[i]! += sarg;
    if (p.hands[i]) last.wristAsked[i] = last.wrist[i] = handledsvinkel(i);
  }

  function grundpose(p: FigurePose) {
    last.sargRad.fill(0);
    if (p.anpassning === 'individuell') {
      lastRoll.fill(0);
      lastTwist.fill(null);
      for(const h of armbagar)if(h)h.vrid=null;
      const roll = p.roll ?? (p.seated ? 'sittande-spelare' : 'staende-dealer');
      p = {...p, roll, seated: roll === 'sittande-spelare'};
      if (roll === 'neutral') {
        const vila = dollFrame(GRUND);
        return stall({...p, card: null, hands: [null, null], shoulders: vila.shoulders, hip: vila.hip});
      }
    }
    const nara = fit && !p.seated && p.huvud && p.hands[0]?.points &&
      (!p.card?.c || v(p.arms[0]!.wrist).distanceTo(v(p.card.c as Vec3))>0.3) &&
      v(p.arms[0]!.wrist).distanceTo(v(p.huvud))<0.32 && p.arms[0]!.wrist[0]<p.huvud[0]-0.06;
    if(p.seated) return stall(p);
    const twist=lastTwist.slice(), roll=lastRoll.slice();
    const vrid=armbagar.map(h=>h?.vrid);
    const lyft=[0,0];
    const igen=()=>{
      lastTwist.splice(0,2,...twist); lastRoll.splice(0,2,...roll);
      armbagar.forEach((h,i)=>{if(h)h.vrid=vrid[i]!;});
      stall(p,lyft);
    };
    stall(p);
    const ut=nara ? franHuvudet() : 0;
    if (ut>0) {
      const wrist=arr(v(p.arms[0]!.wrist).add(new Vector3(-ut,0,0)));
      p={...p,arms:[{...p.arms[0]!,wrist},p.arms[1]!]};
      igen();
    }
    const fri = djupVidKant.map((_,i)=>((!person&&!p.anpassning)||p.roll==='staende-dealer') &&
      p.hands[i]?.kantstod===undefined &&
      (!p.card || !p.hands[i]?.points?.some(q=>v(q).distanceTo(v(p.card!.c as Vec3))<.115)));
    const stod=hogerVila&&fri[0]?stodhand(p):0;
    if(stod)hogerVila!.bojFingrar(stod);
    const mjukM1=m1&&p.card?.mjukOppning&&p.roll==='staende-dealer';
    for (let steg=0; steg<(mjukM1?10:3); steg++) {
      mesh.skeleton.update();
      let flytta=false;
      for (let i=0; i<2; i++) {
        if (!p.hands[i]?.points || last.wristTargets[i]![1]>0.25) continue;
        const djup=Math.max(underFilten(i,handhud[i],p.provfack),fri[i]?djupVidKant[i]!():0);
        const sank=!i&&stod&&!steg?stod*MathUtils.clamp(hogerVila!.avstand()-.00055,0,.010):0;
        if (djup>0.00001||sank>.00005) {
          const marginal=mjukM1&&i===1 ? .00035 : .00005;
          lyft[i]!+=djup>0.00001?djup+marginal:-sank;
          flytta=true;
        }
      }
      if(!flytta) break;
      igen();
      if(stod)hogerVila!.bojFingrar(stod);
    }
    if(!person && upright && !p.anpassning){
      root.updateMatrixWorld(true);
      kontakt.forEach((justera,i)=>{
        if(!stodVidReling(p.arms[i]!.wrist))last.sargRad[i]=justera(0);
      });
    }else if(person && p.anpassning==='individuell' && (p.roll==='staende-dealer'||p.roll==='sittande-dealer')){
      root.updateMatrixWorld(true);
      kontakt.forEach((justera,i)=>{
        last.sargRad[i]=justera(vilovikt(p,i)*(i?1:1-stod),p.sargRad?.[i]);
        if(!i&&geFingerplats&&p.roll==='staende-dealer'&&p.card&&!p.card.stack&&
           p.hands[i]?.points&&p.hands[i].kantstod===undefined&&fingers[i]&&!stod)
          platsForHogerfingrar(mesh,fingers[i],fingeryta,turned,vilovikt(p,i));
        if(i===1&&anatomidocka&&p.roll==='staende-dealer'&&
           p.hands[i]?.points&&fingers[i]&&!p.card?.stack&&p.hands[i].kantstod===undefined)
          platsVidPekning(mesh,fingers[i],fingeryta,turned,p.hands[i].points,p.card?.c);
      });
      if((anatomidocka||m1)&&p.roll==='staende-dealer')skyddaInsamling(p,fingers,turned,m1);
      if(m1&&p.roll==='staende-dealer'&&fingers[0])
        justeraHogerM1(p,mesh,fingers[0],fingeryta,turned);
      if(m1&&p.roll==='staende-dealer'&&p.hands[1]?.points&&fingers[1]&&p.hands[1].kantstod===undefined&&
        p.card?.oppningsgrepp===undefined)
        friaVansterfingrar(mesh,fingers[1],fingeryta,turned,vilovikt(p,1));
      gePlats?.(p);
      for(let i=0;i<2;i++)if(p.hands[i])last.wrist[i]=handledsvinkel(i);
    }
  }
  function stall(p: FigurePose, lyft?: number[]) {
    for (const [b, q] of bind) b.quaternion.copy(q);
    arms.forEach((a, i) => a.upper.position.copy(armAt[i]!));
    root.quaternion.identity(); root.position.set(0, 0, 0); root.updateMatrixWorld(true);
    const roll = p.anpassning === 'individuell' ? p.roll : undefined;
    const golv = roll ? fotplan(roll, p.plattformCm) : -LIVE.floor.feltOverFloor;
    const hip = v(p.hip), hips = at(spine[0]!.bone), share = upright ? uprightShare(p, modelArm * scale) : 0;
    const mid = middle(v(p.shoulders[0]), v(p.shoulders[1]));
    const vila = roll ? dollFrame(GRUND).shoulders : null;
    const rackvidd = roll ? Math.max(...p.arms.map(a => a.wrist[2] - LIVE.felt.edgeZ)) : 0;
    const benbas = roll && grundhoft(roll, hip, legs, modelArm * scale, golv);
    const hoft = benbas?.clone();
    if(hoft && roll==='staende-dealer')hoft.y-=knasankning;
    const {seat, step} = roll && vila && hoft
      ? hallning(roll, hoft, mid, middle(v(vila[0]), v(vila[1])), trunk, rackvidd)
      : stance(mid, hip, share);
    const want = p.shoulders.map(s => v(s).add(step));
    const wrists = arms.map((_, i) => grip(p, i));
    if(roll==='staende-dealer')wrists.forEach((w,i)=>{
      if(naturlig && !i && p.hands[i]?.kantstod===undefined)w.z+=.008*stodhand(p);
      if(!i && m1 && p.card?.mjukOppning){
        const nara=1-MathUtils.smootherstep(p.arms[1]!.wrist[0]-p.arms[0]!.wrist[0],.195,.25);
        w.x-=.010*nara*MathUtils.smootherstep(p.card.n[1]!,0,.95);
      }
      if(egenHand)w.y=MathUtils.lerp(w.y,Math.min(w.y,.019),vilovikt(p,i)*(1-stodVidReling(p.arms[i]!.wrist)));
      friHandled(w);
    });
    if (roll === 'neutral') wrists.forEach((w, i) => {
      const sign = i ? 1 : -1;
      const [over, under] = lengths[i]!.map(l => l * scale);
      w.copy(want[i]!).setX(seat.x + sign * width / 2)
        .addScaledVector(new Vector3(sign * 0.23, -1, -0.07).normalize(), over!)
        .addScaledVector(new Vector3(sign * 0.02, -1, 0.20).normalize(), under!);
    });
    if (lyft) wrists.forEach((w,i)=>w.y+=lyft[i]!);
    last.wristTargets = wrists.map(arr);
    function lean(from: Vector3[], forbered = false) {
      const move = new Vector3();
      if ((fit && !p.seated) || roll) for (let pass = 0; pass < 3; pass++) for (const [i, shoulder] of from.entries()) {
        const toward = wrists[i]!.clone().sub(shoulder).sub(move);
        let short = toward.length() - (lengths[i]![0]! + lengths[i]![1]!) * scale + (roll ? 0.008 : 0.003);
        if (forbered && !pass && Math.abs(short) < 0.06) short = (short + 0.06) ** 2 / 0.24;
        if (short > 0) move.addScaledVector(toward.normalize(), short);
      }
      return move;
    }
    if ((fit && !p.seated) || roll) {
      const mid = middle(want[0]!, want[1]!), span = want[1]!.clone().sub(want[0]!).setLength(width / 2);
      want[0]!.copy(mid).sub(span); want[1]!.copy(mid).add(span);
      const reach = lean(want, !!roll && roll !== 'neutral');
      want.forEach(s => s.add(reach));
    }
    root.position.copy(seat).sub(hips); root.updateMatrixWorld(true);
    if (!even) { const bends = bendSpine(spine.map(s => arr(at(s.bone))), arms.map(a => arr(at(a.upper))), want.map(arr), spine.map(s => s.stiff!)); spine.forEach((s, k) => turned(s.bone, new Quaternion(...bends[k]!))); } else {
    const shoulders = arms.map(a => arr(at(a.upper))), bent = bendTrunk(spine.map(s => arr(at(s.bone))), collars ? collars.map(c => arr(at(c))) : shoulders, shoulders, want.map(arr), roll === 'staende-dealer');
    spine.forEach((s, k) => turned(s.bone, new Quaternion(...bent.spine[k]!))); collars?.forEach((c, i) => { turned(c, new Quaternion(...bent.collars[i]!)); arms[i]!.upper.position.copy(armAt[i]!).multiplyScalar(fit ? 1 : 1 + bent.glide[i]!); arms[i]!.upper.updateMatrixWorld(true); }); }
    const left = want[0]!.clone().sub(at(arms[0]!.upper)).add(want[1]!.clone().sub(at(arms[1]!.upper))).multiplyScalar(0.5);
    if (fit || roll) left.add(lean(arms.map(a => at(a.upper).add(left))));
    if (left.lengthSq() > 1e-10) { root.position.add(left); root.updateMatrixWorld(true); }
    arms.forEach((a, i) => {
      if (p.seated || roll === 'sittande-dealer') sitLeg(a, i);
      else if (roll) plantLeg(a, i, benbas!, vilokna[i], golv);
      else plantLeg(a, i, hip.clone().add(stands));
      const w = wrists[i], l1 = lengths[i]![0]! * scale, l2 = lengths[i]![1]! * scale;
      const own = v(p.arms[i]!.wrist).sub(v(p.arms[i]!.shoulder)).normalize(), side = flatten(v(p.arms[i]!.elbow).sub(v(p.arms[i]!.shoulder)), own);
      const s = at(a.upper), bow = (s: Vector3) => { const far = Math.min(l1 + l2 - STRAIGHT, Math.max(Math.abs(l1 - l2) + STRAIGHT, s.distanceTo(w!))), dir = w!.clone().sub(s).normalize(), along = (l1 * l1 - l2 * l2 + far * far) / (2 * far);
        return {dir, foot: s.clone().addScaledVector(dir, along), off: Math.sqrt(Math.max(0, l1 * l1 - along * along)), out: flatten(side, dir)}; }, {dir, foot, off, out} = bow(s);
      if (roll === 'neutral') {
        out.set(i ? 0.23 : -0.23, -1, -0.07).projectOnPlane(dir).normalize();
      } else if (roll) {
        armbagsriktning(out, dir, foot, off, s, w!, i, p.hands[i]!, WRIST, l1);
        if (roll==='staende-dealer' && i===1 && p.vansterLyftCm)
          hojArmbage(out,dir,off,p.vansterLyftCm);
      } else if (upright && (share > 0 || headroom > 0)) {
        const was = bow(s.clone().sub(step)), high = was.foot.y + was.out.y * was.off;
        liftOut(out, dir, off, high - foot.y, SIDES[i]!);
      }
      const elbow = foot.clone().addScaledVector(out, off);
      aimAt(a.upper, a.fore, elbow);
      const upper = elbow.clone().sub(s).normalize(), fore = w!.clone().sub(elbow).normalize(), bend = new Vector3().crossVectors(out, dir);
      if (bend.lengthSq() > 1e-6) { const has = flatten(hinges[i]!.clone().applyQuaternion(a.upper.getWorldQuaternion(new Quaternion())), upper), want = flatten(bend, upper); lastRoll[i] = Math.atan2(new Vector3().crossVectors(has, want).dot(upper), has.dot(want)); }
      turned(a.upper, turn.setFromAxisAngle(upper, lastRoll[i]!)); last.roll[i] = degrees(lastRoll[i]!);
      aimAt(a.fore, a.hand, w!); last.elbow[i] = degrees(upper.angleTo(fore));
      const hand = p.hands[i]; last.twist[i] = 0; last.wristTwist[i] = 0;
      if (!hand) {
        if (roll) last.wristAsked[i] = last.wrist[i] = 0;
        lastTwist[i] = null; return;
      }
      let bent = hand.points?.length === handpunkter && fingers[i] ? hand.points.map(v) : null;
      const kort=kortFor(p,i);
      const styr=fit && handprofilVersion>=skogrepp.minHandprofilVersion && roll===skogrepp.roll && !p.seated;
      if(styr && bent && p.handlage)bent=fingerlage(bent,SIDES[i]!,p.handlage);
      const vidSko=styr && SIDES[i]===skogrepp.sida && kort && !kort.stack;
      const stod=vidSko && bent ? skostod(kort.c,kort.n,hand.points!) : 0;
      if(bent&&stod)bent=ankarmal(bent,stod);
      const palmWay = bent ? new Vector3().crossVectors(bent[5]!.clone().sub(bent[0]!), bent[17]!.clone().sub(bent[0]!)).multiplyScalar(i ? -1 : 1) : v(hand.palm);
      const forward = (bent ? bent[9]!.clone().sub(bent[0]!) : v(hand.forward)).normalize();
      const vila = egenHand && roll==='staende-dealer' ? vilovikt(p,i) : 0;
      const reling = vila*stodVidReling(p.arms[i]!.wrist);
      if(vila>0){
        const tak=Math.sin(MathUtils.degToRad(5));
        forward.y=MathUtils.lerp(forward.y,Math.min(forward.y,tak),vila)
          -reling*Math.sin(MathUtils.degToRad(6));
        forward.normalize();
      }
      if(handprofilVersion>=3 && roll==='staende-dealer' && bent && lyft?.[i]){
        const mjuk=MathUtils.smoothstep;
        const platt=kort && !kort.stack && kort.c[1]!>=0 && Math.abs(kort.n[1]!)>.99
          ? (1-mjuk(kort.c[1]!,.001,.005)) *
            (1-mjuk(bent[12]!.distanceTo(v(kort.c as Vec3)),.056,.080)) : 0;
        const grader=6*vila*mjuk(lyft[i],.014,.021)+9*(1-vila)*platt*mjuk(lyft[i],.007,.017);
        if(grader>0){
          const lutning=Math.asin(MathUtils.clamp(forward.y,-1,1))-MathUtils.degToRad(grader);
          forward.setY(0).setLength(Math.cos(lutning));
          forward.y=Math.sin(lutning);
        }
      }
      const reach = handAxes[i]!.long * scale, clear = 0.012, axis = at(a.hand).sub(at(a.fore)).normalize(), asked = axis.angleTo(forward); last.wristAsked[i] = degrees(asked);
      const handQ = a.hand.getWorldQuaternion(new Quaternion()), restPalm = handAxes[i]!.palm.clone().applyQuaternion(handQ), restForward = handAxes[i]!.forward.clone().applyQuaternion(handQ);
      const thumb = (palm: Vector3, fwd: Vector3) => i ? new Vector3().crossVectors(palm, fwd) : new Vector3().crossVectors(fwd, palm);
      const across = (n: Vector3) => n.clone().sub(axis.clone().multiplyScalar(n.dot(axis))).length();
      let has = thumb(restPalm, restForward), wants = thumb(flatten(palmWay, forward), forward);
      if (across(has) < 0.3 || across(wants) < 0.3) { has = restPalm; wants = palmWay.clone(); }
      has = flatten(has, axis); wants = flatten(wants, axis);
      let twist = Math.atan2(new Vector3().crossVectors(has, wants).dot(axis), has.dot(wants)); const before = lastTwist[i];
      if (before !== null && Math.abs(twist - before!) > Math.PI) { const other = twist - Math.sign(twist - before!) * 2 * Math.PI; if (Math.abs(other - before!) < 1) twist = other; }
      const tw = twists[i]; lastTwist[i] = twist;
      const egen = person && tw && armbagar[i];
      if(person && !tw && (roll==='staende-dealer'||roll==='sittande-dealer'))
        twist=armvridning(twist,vilovrid[i]!,0).rest;
      let flytta=0;
      if (egen) {
        const fordelning=armvridning(twist,vilovrid[i]!,lastRoll[i]!);
        twist=fordelning.rest;
        flytta=fordelning.flytta;
      }
      const band = egen ? bandvridning(twist) : 0;
      if (flytta) {
        const foreWorld=a.fore.getWorldQuaternion(new Quaternion());
        turned(a.upper,turn.setFromAxisAngle(upper,flytta));
        foreWorld.premultiply(turn.setFromAxisAngle(axis,flytta));
        a.fore.quaternion.copy(a.upper.getWorldQuaternion(new Quaternion()).invert().multiply(foreWorld));
        a.fore.updateMatrixWorld(true);
        last.roll[i]=degrees(lastRoll[i]!+flytta);
      }
      if (band) turned(a.fore, turn.setFromAxisAngle(axis,band));
      const forearm = forearmShare(twist-band, tw ? FOREARM_TWISTED : FOREARM);
      if (tw) tw.forEach((b, n) => turned(b, turn.setFromAxisAngle(axis, forearm * TWIST_SHARE[n]!))); else turned(a.fore, turn.setFromAxisAngle(axis, forearm));
      last.twist[i] = degrees((band+forearm) * (i ? -1 : 1)); last.wristTwist[i] = degrees((twist - band - forearm) * (i ? -1 : 1));
      if (asked > WRIST) { const to = axis.clone().applyQuaternion(new Quaternion().slerp(new Quaternion().setFromUnitVectors(axis, forward), WRIST / asked)).normalize(), back = new Quaternion().setFromUnitVectors(forward, to), pivot = at(a.hand);
        forward.copy(to); palmWay.applyQuaternion(back); if (bent) bent = bent.map(q => q.sub(pivot).applyQuaternion(back).add(pivot)); }
      if (!bent && w!.y > clear && w!.y + forward.y * reach < clear) { forward.y = (clear - w!.y) / reach; const k = Math.sqrt(Math.max(0, 1 - forward.y * forward.y)) / (Math.hypot(forward.x, forward.z) || 1); forward.x *= k; forward.z *= k; }
      const want = flatten(palmWay, forward), lay = () => { swing(a.hand, handAxes[i]!.forward.clone().applyQuaternion(a.hand.getWorldQuaternion(new Quaternion())), forward);
        return flatten(handAxes[i]!.palm.clone().applyQuaternion(a.hand.getWorldQuaternion(new Quaternion())), forward); };
      swing(a.hand, lay(), want);
      last.wrist[i] = handledsvinkel(i);
      if (bent) { const pts = bent;
        fingers[i]!.forEach((f, k) => {
          const riktning=k===2 ? Math.max(vila,stod) : vila;
          const grepp = person && roll==="staende-dealer"
            ? fingergrepp(at(f.bones[0]!),pts,f.start,fingerLengths[i]![k]!,scale,riktning,egenHand?referensspets[i]![k]:0,
              gamesHand && kort && hand.kantstod===undefined ? kort : undefined) : null;
          const eget=grepp&&k!==0&&gamesHand?falangplan(grepp,want):grepp;
          f.bones.forEach((b,n)=>{
            const to=eget?.[n] ?? pts[f.start+n+1]!.clone().sub(pts[f.start+n]!);
            if(to.lengthSq()>1e-10) swing(b, fingerWays[i]![k]![n]!.clone().applyQuaternion(b.getWorldQuaternion(new Quaternion())), to);
          });
        });
        if (fit && !p.seated && kort && !restingOnFelt(kort, hand.points!)) greppVidFilt(kort, i, kort.stack ? pts : hand.points!.map(v),stod,hand.kantstod);
        if (vidSko){
          const nara=naraSkon(hand.points!);
          if(nara)platsVidSkon(v(kort.n as Vec3).normalize(),nara);
        }
      }
    });
    armbagar.forEach((h, i) => {
      if (!h) return;
      const {leder, vrid} = armbagslagen(arms[i]!.fore.quaternion, h.band, h.vrid);
      h.vrid = vrid;
      leder.forEach((l, k) => {
        h.bones[k]!.position.copy(l.lage);
        h.bones[k]!.quaternion.copy(l.vridning);
        h.bones[k]!.scale.setScalar(l.skala);
      });
    });
    const eyesAt = () => eyes.length ? eyes.reduce((s, e) => s.add(at(e)), new Vector3()).multiplyScalar(1 / eyes.length) : at(head);
    const goal = p.lookAt ? v(p.lookAt) : eyesAt().addScaledVector(v(p.looks).normalize(), 1.5), headGoal = p.headLate && about.eyes !== 'none' ? v(p.headLate) : p.headAt ? v(p.headAt) : goal;
    const aim = (from: Vector3) => {
      neck.quaternion.copy(bind.get(neck)!); head.quaternion.copy(bind.get(head)!); neck.updateMatrixWorld(true);
      const now = headForward.clone().applyQuaternion(head.getWorldQuaternion(new Quaternion())), to = headGoal.clone().sub(from).normalize(), angle = now.angleTo(to);
      const ahead = angle > 1e-6 ? now.clone().applyQuaternion(new Quaternion().slerp(new Quaternion().setFromUnitVectors(now, to), Math.min(1, HEAD.most / angle))).normalize() : now;
      const up = flatten(new Vector3(0, 1, 0), ahead).applyAxisAngle(ahead, (p.headTilt ?? 0) * Math.PI / 180), level =new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(up, ahead), up, ahead)).multiply(headRest);
      turned(neck, new Quaternion().slerp(level.clone().multiply(head.getWorldQuaternion(new Quaternion()).invert()), HEAD.neck));
      if (roll === 'staende-dealer') {
        const stod = nackstod(halsprofil(), nackvila);
        if (stod > 0) turned(neck, new Quaternion().setFromAxisAngle(new Vector3(1,0,0), -stod));
      }
      turned(head, level.clone().multiply(head.getWorldQuaternion(new Quaternion()).invert()));
    };
    aim(eyesAt()); aim(eyesAt());
    const gazeFrom = blick ? head.localToWorld(blick.clone()) : eyesAt();
    last.gazeShort = degrees(headForward.clone().applyQuaternion(head.getWorldQuaternion(new Quaternion())).angleTo(goal.clone().sub(gazeFrom)));
    eyes.forEach((e, k) => { const now = eyeForward[k]!.clone().applyQuaternion(e.getWorldQuaternion(new Quaternion())), to = goal.clone().sub(at(e)).normalize(), angle = now.angleTo(to);
      if (angle > 1e-6) turned(e, new Quaternion().slerp(new Quaternion().setFromUnitVectors(now, to), Math.min(1, EYES / angle))); });
    if (p.face) for (const m of shaped) sattMimik(m.morphTargetDictionary!, m.morphTargetInfluences!, p.face);
    if (about.eyes === 'shapes') { const to = goal.clone().sub(gazeFrom).normalize().applyQuaternion(head.getWorldQuaternion(new Quaternion()).invert()).applyQuaternion(headRest), yaw = Math.atan2(to.x, to.z), pitch = Math.asin(to.y);
      const look = (name: string, angle: number) => { for (const m of shaped) { const i = m.morphTargetDictionary![name]; if (i !== undefined && p.face?.[name] === undefined) m.morphTargetInfluences![i] = Math.min(1, Math.max(0, angle / EYES)); } };
      for (const [side, out] of [['Left', yaw], ['Right', -yaw]] as const) { look('eyeLookOut' + side, out); look('eyeLookIn' + side, -out); look('eyeLookUp' + side, pitch); look('eyeLookDown' + side, -pitch); } }
    if (formogon && p.face) for (const m of shaped) blinkaMedFormer(m.morphTargetDictionary!, m.morphTargetInfluences!, formogon);
    const faces = headForward.clone().applyQuaternion(head.getWorldQuaternion(new Quaternion()));
    const looks = eyes.length ? eyes.reduce((s, e, k) => s.add(eyeForward[k]!.clone().applyQuaternion(e.getWorldQuaternion(new Quaternion()))), new Vector3()).normalize()
      : faces.clone();
    if (about.eyes === 'shapes') {
      const vikt = (namn: string) => {
        const m = shaped.find(m => m.morphTargetDictionary![namn] !== undefined)!;
        return m.morphTargetInfluences![m.morphTargetDictionary![namn]!];
      };
      looks.set(0, 0, 0);
      for (const sida of SIDES) {
        const yaw = (vikt('eyeLookOut' + sida)! - vikt('eyeLookIn' + sida)!) * (sida === 'Left' ? EYES : -EYES);
        const pitch = (vikt('eyeLookUp' + sida)! - vikt('eyeLookDown' + sida)!) * EYES;
        looks.add(new Vector3().setFromSphericalCoords(1, Math.PI / 2 - pitch, yaw));
      }
      looks.normalize().applyQuaternion(headRest.clone().invert()).applyQuaternion(head.getWorldQuaternion(new Quaternion()));
    }
    last.headDir = round(faces); last.eyeDir = round(looks);
  }
  const seat = (): Vec3 => { const [r, l] = arms.map(a => at(a.thigh)); return [(r!.x + l!.x) / 2, Math.min(r!.y, l!.y) - Math.max(legs[0]!.under, legs[1]!.under), (r!.z + l!.z) / 2]; };
  const snitt = armbagar.flatMap(h=>{
    if(!h)return [];
    const axel=new Vector3().fromArray(h.band.axis)
      .applyQuaternion(new Quaternion().fromArray(h.band.bindRotation).invert());
    return h.bones.map((led,k)=>({
      led, mitt:axel.clone().multiplyScalar(h.band.halfLength*(2*(k+1)/(h.bones.length+1)-1)),
    }));
  });
  const armsnitt=()=>snitt.map(({led,mitt})=>mitt.clone().applyMatrix4(led.matrixWorld));
  return {root, fingerHud, armsnitt, scale, triangles: Math.round(triangles), about, pose, seat, measure: () => JSON.parse(JSON.stringify(last))};
}
