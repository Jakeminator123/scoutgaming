// Vart en tangent går i rutnätet. Ren kod, utan React.
import type { Rutnat } from './karta.ts';

export type Cell = readonly [rad: number, kolumn: number];

const STEGEN: Readonly<Record<string, Cell>> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

/**
 * Pilarna hoppar över tomma celler och stannar i kanten. Home och End går till radens första och sista ruta. Null betyder att
 * tangenten inte är rutnätets, och då ska webbläsaren få den.
 */
export function nastaCell(nat: Rutnat, fran: Cell, tangent: string): Cell | null {
  const [rad, kolumn] = fran;
  if (tangent === 'Home' || tangent === 'End') {
    const finns = (nat.rader[rad]?.rutor ?? []).flatMap((ruta, i) => (ruta ? [i] : []));
    return [rad, finns.at(tangent === 'Home' ? 0 : -1) ?? kolumn];
  }
  const steg = Object.hasOwn(STEGEN, tangent) ? STEGEN[tangent] : undefined;
  if (!steg) return null;
  for (let r = rad + steg[0], k = kolumn + steg[1]; ; r += steg[0], k += steg[1]) {
    const cell = nat.rader[r]?.rutor[k];
    if (cell === undefined) return fran;
    if (cell) return [r, k];
  }
}
