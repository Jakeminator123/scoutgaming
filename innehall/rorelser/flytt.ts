// Flyttar en hand i en ruta, med eller utan kortet. Intern: används av harled.ts och justera.ts, så att ett flyttat kort och
// en justerad hand rör armen likadant.
import type { Arm, Ruta } from './format.ts';

export type Tre = [x: number, y: number, z: number];
export type Sida = 'R' | 'L';

export const plus = (p: readonly number[], d: Tre, andel = 1): Tre => [p[0]! + d[0] * andel, p[1]! + d[1] * andel, p[2]! + d[2] * andel];
export const mellan = (a: readonly number[], b: readonly number[]): Tre => [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
export const avstand = (a: readonly number[], b: readonly number[]): number => Math.hypot(...mellan(a, b));

/**
 * Rutan med ena handen flyttad, och kortet om `medKort` är sant. Armbågen följer med halva vägen. Når armen längre än i
 * källan följer axeln med åt handledens håll och drar med sig den andra axeln, så att bredden mellan dem står kvar.
 */
export function flyttad(ruta: Ruta, d: Tre, sida: Sida = 'R', medKort = true): Ruta {
  const annan = sida === 'R' ? 'L' : 'R';
  const { [sida]: H, [annan]: A, card } = ruta;
  const w = plus(H.w, d);
  const arm: Arm = { ...H, w, p: H.p.map((p) => plus(p, d)), e: plus(H.e, d, 0.5) };
  const ny: Ruta = { ...ruta, [sida]: arm, ...(card && medKort ? { card: { ...card, c: plus(card.c, d) } } : {}) };
  const nar = avstand(H.s, w);
  const mer = nar - avstand(H.s, H.w);
  if (mer <= 1e-8) return ny;
  const steg = mellan(H.s, w).map((x) => (x / nar) * mer) as Tre;
  const s = plus(H.s, steg);
  const bredd = avstand(H.s, A.s);
  return {
    ...ny,
    [sida]: { ...arm, s, e: plus(arm.e, steg, 0.5) },
    [annan]: { ...A, s: plus(s, mellan(s, A.s), bredd / avstand(s, A.s)) },
  };
}
