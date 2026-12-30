// Vad en hand kan göra: ledernas gränser, och vad som bryter mot dem.
// Speglad ur games (rorelser/rigg/dockan/kropp/hand-rule.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {CARD, add, cross, dot, length, mul, sub, unit, type Vec3} from './bordet.ts';
import {FINGERS, axesOf, local} from './hand-pose.ts';
import {avstandTillPappret, tumbojensDjup} from './korttumboj.ts';

const deg = (r: number) => r * 180 / Math.PI, rad = (d: number) => d * Math.PI / 180;
export const LIMITS = {mcp: {flex: [-30, 90], side: 30}, pip: {flex: [-5, 105], side: 15}, dip: {flex: [-10, 80], side: 15}} as const;
const JOINT = ['mcp', 'pip', 'dip'] as const;
export const TUMME = {mcp: [-15, 60], ip: [-20, 80]} as const;
export const thumbBends = (q: Vec3[]): [number, number] => { const c = FINGERS[0], b = [1, 2, 3].map(k => unit(sub(q[c![k]!]!, q[c![k - 1]!]!))); return [deg(Math.acos(Math.max(-1, Math.min(1, dot(b[0]!, b[1]!))))), deg(Math.acos(Math.max(-1, Math.min(1, dot(b[1]!, b[2]!)))))]; };
export const thumbFlex = (q: Vec3[]): [number, number] => { const c = FINGERS[0]; return thumbFlexOf([1, 2, 3].map(k => sub(q[c![k]!]!, q[c![k - 1]!]!)), outward(q)); };
export const thumbFlexOf = (ben: Vec3[], lill: number): [number, number] => { const b = ben.map(unit), inat = unit([0, 1, lill]);
  return [0, 1].map(j => { const v = sub(b[j + 1]!, mul(b[j]!, dot(b[j + 1]!, b[j]!))), g = deg(Math.acos(Math.max(-1, Math.min(1, dot(b[j]!, b[j + 1]!)))));
    return length(v) < 1e-9 ? 0 : g * dot(unit(v), inat); }) as [number, number]; };
export const HANDLED = {bojd: 80, strackt: 70, tumsidan: 25, lillfingret: 40, kon: 50} as const;
export const handledensBojning = (e: Vec3, w: Vec3, p: Vec3[], sign: number): {bojd: number; sida: number} => {
  const a = unit(sub(w, e)), ax = axesOf(p, sign);
  return {bojd: deg(Math.atan2(-dot(a, ax.palm), dot(a, ax.forward))), sida: deg(Math.asin(Math.max(-1, Math.min(1, -dot(a, ax.across))))) * sign}; };
export const handledensFel = (e: Vec3, w: Vec3, p: Vec3[], sign: number): {vad: string; grader: number}[] => { const b = handledensBojning(e, w, p, sign);
  return [{vad: `böjd mer än ${HANDLED.bojd}° mot handflatan`, grader: b.bojd, over: b.bojd - HANDLED.bojd}, {vad: `sträckt mer än ${HANDLED.strackt}° mot handryggen`, grader: -b.bojd, over: -b.bojd - HANDLED.strackt},
    {vad: `mer än ${HANDLED.lillfingret}° åt lillfingret`, grader: b.sida, over: b.sida - HANDLED.lillfingret}, {vad: `mer än ${HANDLED.tumsidan}° åt tumsidan`, grader: -b.sida, over: -b.sida - HANDLED.tumsidan}]
    .filter(x => x.over > 0.5).map(({vad, grader}) => ({vad, grader})); };
export const DRAWN = {finger: [0.0078, 0.0071, 0.0064], thumb: [0.0088, 0.0082, 0.0076]};
export const APART = 0.011, APART_STOR = APART;
export const FOLLOW = {more: [5, 10, 5], out: 3, slack: 15} as const;

export type Bends = {flex: [number, number, number]; side: [number, number, number]};
const Z: Vec3 = [0, 0, 1];
export const bendsOf = (q: Vec3[]): Bends[] => FINGERS.slice(1).map(c => { const chain = [q[0], ...c.map(k => q[k])], b = [1, 2, 3, 4].map(k => unit(sub(chain[k]!, chain[k - 1]!)));
  const flex = [0, 0, 0] as [number, number, number], side = [0, 0, 0] as [number, number, number];
  for (let j = 0; j < 3; j++) { const u = b[j], v = b[j + 1], h = unit(sub(Z, mul(u!, dot(Z, u!))));
    flex[j] = deg(Math.atan2(dot(cross(u!, v!), h), dot(u!, v!) || 1e-12)); side[j] = deg(Math.asin(Math.max(-1, Math.min(1, dot(v!, h))))); }
  return {flex, side}; });
export const fingerFrom = (q: Vec3[], f: number, b: Bends, lens: number[]): Vec3[] => {
  let u = unit(sub(q[FINGERS[f]![0]!]!, q[0]!)), at = q[FINGERS[f]![0]!]; const out: Vec3[] = [];
  for (let j = 0; j < 3; j++) { const h = unit(sub(Z, mul(u, dot(Z, u)))), w = cross(h, u), fl = rad(b.flex[j]!), s = rad(b.side[j]!);
    u = add(mul(add(mul(u, Math.cos(fl)), mul(w, Math.sin(fl))), Math.cos(s)), mul(h, Math.sin(s))); at = add(at!, mul(u, lens[j]!)); out.push(at); }
  return out; };

export type Fault = {kind: 'led' | 'ben' | 'i varandra' | 'ordning' | 'grannen' | 'kortet' | 'filten'; what: string; by: number; fingers: number[]};
type Card = {c: Vec3; l: Vec3; n: Vec3; tumfas?: number; b?: readonly number[]};
const NAMES = ['tummen', 'pekfingret', 'långfingret', 'ringfingret', 'lillfingret'];
const BONES_STOR: {finger: number; a: number; b: number; r: number}[] = FINGERS.flatMap((c, f) => [0, 1, 2].map(k => ({finger: f, a: c[k]!, b: c[k + 1]!, r: (f ? DRAWN.finger : DRAWN.thumb)[k]!})));
export const HANDENS_LANGD_STOR = 0.107;
export const HANDENS_SKALOR = [1, 0.94, 0.88];
export const handensSkala = (p: Vec3[]) => { const x = length(sub(p[9]!, p[0]!)) / HANDENS_LANGD_STOR;
  return HANDENS_SKALOR.reduce((a, b) => Math.abs(b - x) < Math.abs(a - x) ? b : a); };
const segmentGap = (p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3) => {
  const clamp = (x: number) => Math.max(0, Math.min(1, x)), d1 = sub(q1, p1), d2 = sub(q2, p2), r0 = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r0), c = dot(d1, r0), b = dot(d1, d2), den = a * e - b * b;
  let s = den > 1e-12 ? clamp((b * f - c * e) / den) : 0, t = (b * s + f) / e;
  if (t < 0) { t = 0; s = clamp(-c / a); } else if (t > 1) { t = 1; s = clamp((b - c) / a); }
  return length(sub(add(p1, mul(d1, s)), add(p2, mul(d2, t)))); };
const onCard = (card: Card, q: Vec3): Vec3 => { const d = sub(q, card.c), across = cross(card.n, card.l); return [dot(d, card.l), dot(d, across), dot(d, card.n)]; };
const throughCard = (card: Card, a: Vec3, b: Vec3, r: number) => { const A = onCard(card, a), B = onCard(card, b); if (A[2] * B[2] >= 0) return false;
  const k = A[2] / (A[2] - B[2]), u = A[0] + (B[0] - A[0]) * k, v = A[1] + (B[1] - A[1]) * k, e = Math.max(0, r - 0.002);
  return Math.abs(u) < CARD.height / 2 + e && Math.abs(v) < CARD.width / 2 + e; };
const inFelt = (a: Vec3, b: Vec3, r: number) => Math.max(0, -0.002 - (Math.min(a[1], b[1]) - r));
const iBojtKort = (card: Card, a: Vec3, b: Vec3, r: number) => {
  const A = onCard(card, a), B = onCard(card, b), d = sub(B, A), langd = length(d);
  const marginal = r - 0.002;
  const utanfor = (k: number, halvmatt: number) =>
    Math.min(A[k]!, B[k]!) > halvmatt + marginal || Math.max(A[k]!, B[k]!) < -halvmatt - marginal;
  if (utanfor(0, CARD.height / 2) || utanfor(1, CARD.width / 2) ||
      utanfor(2, CARD.thickness / 2 + tumbojensDjup(card.tumfas) + Math.abs(card.b?.[0] ?? 0) + Math.abs(card.b?.[1] ?? 0))) return 0;
  const avstand = (t: number) =>
    avstandTillPappret(A[1] + t * d[1], A[2] + t * d[2], A[0] + t * d[0], card.tumfas, card.b).avstand;
  let minst = Math.min(marginal, avstand(0), avstand(1));
  const mat = (t: number, halva: number) => {
    const av = avstand(t);
    minst = Math.min(minst, av);
    if (halva * langd < 0.00001 || av - halva * langd >= minst) return;
    mat(t - halva / 2, halva / 2);
    mat(t + halva / 2, halva / 2);
  };
  mat(0.5, 0.5);
  return minst === 0 ? 0.01 : marginal - minst;
};
const inCard = (card: Card, a: Vec3, b: Vec3, r: number) => { if (card.tumfas !== undefined || card.b?.some(Boolean)) return iBojtKort(card, a, b, r);
  if (throughCard(card, a, b, r)) return 0.01; let most = 0; const e = Math.max(0, r - 0.002);
  for (let k = 0; k <= 4; k++) { const x = onCard(card, add(a, mul(sub(b, a), k / 4))); if (Math.abs(x[0]) < CARD.height / 2 + e && Math.abs(x[1]) < CARD.width / 2 + e) most = Math.max(most, r - 0.002 - Math.abs(x[2])); }
  return most; };
const outward = (q: Vec3[]) => Math.sign(q[17]![2] - q[5]![2]) || 1;
const mostBend = (n: Bends) => n.flex[0] + n.flex[1] + n.flex[2] + FOLLOW.more[0] + FOLLOW.more[1] + FOLLOW.more[2] + FOLLOW.slack;
const FREE = [3, 4];

export function handFaults(p: Vec3[], sign: number, bones: number[] | null, card: Card | null, kortyta: 'byggbeslut' | 'ritad' = 'byggbeslut'): Fault[] {
  const kort = kortyta === 'byggbeslut' && card?.b ? {...card, b: undefined} : card;
  const out: Fault[] = [], mm = (m: number) => Math.round(m * 10000) / 10, q = local(p, axesOf(p, sign)), bends = bendsOf(q), o = outward(q);
  const s = handensSkala(p), APART = APART_STOR * s, BONES = BONES_STOR.map(B => ({...B, r: B.r * s}));
  bends.forEach((b, i) => JOINT.forEach((j, k) => { const L = LIMITS[j], f = b.flex[k], s = b.side[k];
    if (f! < L.flex[0] || f! > L.flex[1]) out.push({kind: 'led', what: `${NAMES[i + 1]} ${j} böjd ${Math.round(f!)}°`, by: Math.round(f! < L.flex[0] ? L.flex[0] - f! : f! - L.flex[1]), fingers: [i + 1]});
    if (Math.abs(s!) > L.side) out.push({kind: 'led', what: `${NAMES[i + 1]} ${j} i sidled ${Math.round(s!)}°`, by: Math.round(Math.abs(s!) - L.side), fingers: [i + 1]}); }));
  thumbBends(q).forEach((b, k) => { const most = k ? TUMME.ip[1] : TUMME.mcp[1]; if (b > most + 0.5) out.push({kind: 'led', what: `tummens ${k ? 'ytterled' : 'mellanled'} böjd ${Math.round(b)}°`, by: Math.round(b - most), fingers: [0]}); });
  thumbFlex(q).forEach((b, k) => { const least = k ? TUMME.ip[0] : TUMME.mcp[0]; if (b < least - 0.5) out.push({kind: 'led', what: `tummens ${k ? 'ytterled' : 'mellanled'} böjd ${Math.round(-b)}° bakåt`, by: Math.round(least - b), fingers: [0]}); });
  if (bones) boneLengths(p).forEach((l, k) => { if (Math.abs(l - bones[k]!) > 0.0005) out.push({kind: 'ben', what: `ben ${k} ${mm(l)} mm (ska vara ${mm(bones[k]!)})`, by: mm(Math.abs(l - bones[k]!)), fingers: k % 4 ? [Math.floor(k / 4)] : []}); });
  for (let x = 0; x < BONES.length; x++) for (let y = x + 1; y < BONES.length; y++) { const A = BONES[x], B = BONES[y]; if (A!.finger === B!.finger) continue;
    const g = segmentGap(p[A!.a]!, p[A!.b]!, p[B!.a]!, p[B!.b]!); if (g < APART) out.push({kind: 'i varandra', what: `${NAMES[A!.finger]} och ${NAMES[B!.finger]} ${mm(g)} mm`, by: mm(APART - g), fingers: [A!.finger, B!.finger]}); }
  for (let f = 2; f <= 4; f++) { const least = Math.min(...[1, 2, 3].map(k => o * (q[FINGERS[f]![k]!]![2] - q[FINGERS[f - 1]![k]!]![2])));
    if (least < APART) out.push({kind: 'ordning', what: `${NAMES[f]} bara ${mm(least)} mm bredvid ${NAMES[f - 1]}`, by: mm(APART - least), fingers: [f - 1, f]}); }
  for (const f of FREE) { const more = bends[f - 1]!.flex.reduce((s, x) => s + x, 0) - mostBend(bends[f - 2]!);
    if (more > 0) out.push({kind: 'grannen', what: `${NAMES[f]} böjd ${Math.round(more)}° mer än ${NAMES[f - 1]} tillåter`, by: Math.round(more), fingers: [f]}); }
  BONES.forEach(B => { const low = inFelt(p[B.a]!, p[B.b]!, B.r); if (low > 0) out.push({kind: 'filten', what: `${NAMES[B.finger]} ${mm(low + 0.002)} mm i filten`, by: mm(low), fingers: [B.finger]});
    const deep = kort ? inCard(kort, p[B.a]!, p[B.b]!, B.r) : 0;
    if (deep > 0) out.push({kind: 'kortet', what: deep >= 0.01 ? `${NAMES[B.finger]} genom kortet` : `${NAMES[B.finger]} ${mm(deep + 0.002)} mm i kortet`, by: mm(deep), fingers: [B.finger]}); });
  return out;
}
export const boneLengths = (p: Vec3[]): number[] => FINGERS.flatMap(c => [0, 1, 2, 3].map(n => length(sub(p[c[n]!]!, p[n ? c[n - 1]! : 0]!))));
