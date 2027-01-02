// Ledernas och ansiktsformernas namn, och hur en mimik sätts.
// Speglad ur games (rorelser/rigg/standarden/rigg.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import standard from '../leder.json' with { type: "json" };
import mimik from '../mimik.json' with { type: "json" };
import games from '../standard.json' with {type:"json"};
export const RIGGVERSION = standard.version;
const sidor = ['Left', 'Right'];
const par = (...namn: string[]) => namn.flatMap(n => sidor.map(s => n + s));
export const LEDER: readonly string[] = standard.leder;
export const HALS: readonly string[] = standard.hals;
export const OGONFORMER = par('eyeLookUp', 'eyeLookDown', 'eyeLookIn', 'eyeLookOut');
export const LAPPSYNK = ['mouthFunnel', ...par('mouthStretch', 'mouthUpperUp', 'mouthLowerDown'),
  'mouthRollLower', 'mouthRollUpper', 'tongueUp', 'teethLowerDown'];
export const GEMENSAM_MIMIK = mimik.gemensam;
export const PERSONEXTRA = mimik.personextra;
export const PERSONFORMER = games.mimik;

export const RESERV: Readonly<Record<string, string>> = {eyeSquintLeft: 'cheekSquintLeft', eyeSquintRight: 'cheekSquintRight'};
export function sattMimik(index: Record<string, number>, vikter: number[], signal: Record<string, number>) {
  vikter.fill(0);
  for (const [namn, andel] of Object.entries(signal)) {
    const i = index[namn] ?? index[RESERV[namn]!];
    if (Number.isInteger(i) && Number.isFinite(andel)) vikter[i!] = Math.max(vikter[i!]!, Math.min(1, andel));
  }
}

export function ogonpar<T extends {name?: string}>(leder: readonly T[]): T[] {
  const l = leder.find(n => n.name === 'eye.L' || n.name === 'eyeL');
  const r = leder.find(n => n.name === 'eye.R' || n.name === 'eyeR');
  return l && r ? [l, r] : [];
}

export function blinkaMedFormer(index: Record<string, number>, vikter: number[], ogon: Record<string, {stangt_vid?: number}>) {
  for (const sida of ['Left', 'Right']) {
    const stangt = ogon[sida]?.stangt_vid, lock = index['eyeBlink' + sida], blink = vikter[lock!];
    if (typeof stangt !== 'number' || !(stangt > 0 && stangt <= 1) || !blink) continue;
    vikter[lock!] = blink * stangt;
    for (const namn of OGONFORMER) {
      const i = index[namn];
      if (namn.endsWith(sida) && i !== undefined) vikter[i]! *= 1 - blink;
    }
  }
}

export type Gltf = {accessors?: {min?: number[]; max?: number[]; count?: number; bufferView?: number; sparse?: {count: number}}[]; nodes?: {name?: string; mesh?: number; skin?: number}[]; skins?: {joints?: number[]; extras?: {avatarElbows?: {bands?: Record<string, unknown>}}}[];
  meshes?: {extras?: {targetNames?: string[]}; primitives?: {attributes?: Record<string, number>; targets?: {POSITION?: number}[]}[]}[]};
export function modellensFel(g: Gltf): string | null {
  const noder = g.nodes ?? [];
  const kroppar = noder.flatMap(n => {
    const skin = n.skin === undefined ? undefined : g.skins?.[n.skin], mesh = n.mesh === undefined ? undefined : g.meshes?.[n.mesh];
    if (!skin || !mesh) return [];
    const har = new Set((skin.joints ?? []).map(j => noder[j]?.name)), saknas = LEDER.filter(l => !har.has(l));
    if (!HALS.some(n => har.has(n))) saknas.push('Neck');
    const delar = mesh.primitives ?? [];
    return [{saknas, vikter: delar.length > 0 && delar.every(p => p.attributes?.JOINTS_0 !== undefined && p.attributes?.WEIGHTS_0 !== undefined)}];
  });
  if (!kroppar.length) return 'modellen har inget skelett som rör en kropp';
  if (kroppar.some(k => !k.saknas.length && k.vikter)) return null;
  const {saknas} = kroppar.reduce((a, b) => b.saknas.length < a.saknas.length ? b : a);
  return saknas.length ? `modellens skelett saknar ${saknas.length === 1 ? 'leden' : 'lederna'} ${saknas.slice(0, 8).join(', ')}${saknas.length > 8 ? ` och ${saknas.length - 8} till` : ''}`
    : 'modellens kropp har inga vikter mot skelettet (JOINTS_0 och WEIGHTS_0)';
}
